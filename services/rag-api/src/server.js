import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { config } from "./config.js";
import { migrate, pool, vectorLiteral } from "./db.js";
import { extractText } from "./parsers.js";
import { charBigrams, chunkDocument } from "./chunking.js";
import { embedTexts, ollamaStatus } from "./ollama.js";
import { buildResponseMatrix, generateModules, parseTenderRequirements } from "./generator.js";
import { exportBidDocx, exportMatrixExcel } from "./exporters.js";
import { hybridSearch } from "./retrieval.js";

const app = Fastify({ logger: true, bodyLimit: 60 * 1024 * 1024, requestTimeout: 10 * 60 * 1000 });
await app.register(cors, {
  origin(origin, callback) {
    const isLocalFrontend = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || "");
    if (!origin || isLocalFrontend || config.allowedOrigins.includes(origin)) callback(null, true);
    else callback(null, false);
  },
});
await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

async function multipartPayload(request) {
  const fields = {};
  let file = null;
  for await (const part of request.parts()) {
    if (part.type === "file") file = { filename: part.filename, mimeType: part.mimetype, buffer: await part.toBuffer() };
    else fields[part.fieldname] = part.value;
  }
  if (!file) throw new Error("请选择文件");
  return { ...fields, file };
}

function sha256(buffer) { return crypto.createHash("sha256").update(buffer).digest("hex"); }

app.get("/health", async () => {
  const [{ rows }, ollama] = await Promise.all([pool.query("SELECT 1 AS ok"), ollamaStatus()]);
  return { status: rows[0]?.ok === 1 ? "ok" : "degraded", database: true, ollama, embeddingModel: config.embeddingModel, chatModel: config.chatModel };
});

app.get("/v1/knowledge", async () => {
  const { rows } = await pool.query(`SELECT a.id, a.filename, a.category, a.industry, a.product_type AS "productType",
    a.valid_until AS "validUntil", a.status, a.created_at AS "createdAt", COUNT(c.id)::int AS "chunkCount"
    FROM kb_articles a LEFT JOIN kb_chunks c ON c.article_id = a.id
    WHERE a.organization_id=$1 GROUP BY a.id ORDER BY a.created_at DESC LIMIT 100`, [config.organizationId]);
  return { documents: rows };
});

app.get("/v1/knowledge/:id/chunks", async (request, reply) => {
  const page = Math.max(Number(request.query?.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(request.query?.pageSize || 12), 1), 100);
  const query = String(request.query?.q || "").trim();
  const { rows: articles } = await pool.query(`SELECT id, filename, category, industry, product_type AS "productType",
    valid_until AS "validUntil", status, created_at AS "createdAt" FROM kb_articles
    WHERE id=$1 AND organization_id=$2`, [request.params.id, config.organizationId]);
  if (!articles[0]) return reply.code(404).send({ error: "知识库文件不存在" });

  const where = `article_id=$1 AND organization_id=$2 AND ($3='' OR content ILIKE '%' || $3 || '%')`;
  const [{ rows: totals }, { rows: chunks }] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total FROM kb_chunks WHERE ${where}`, [request.params.id, config.organizationId, query]),
    pool.query(`SELECT id, chunk_index AS "chunkIndex", content, chunk_type AS "chunkType", metadata, created_at AS "createdAt"
      FROM kb_chunks WHERE ${where} ORDER BY chunk_index LIMIT $4 OFFSET $5`,
    [request.params.id, config.organizationId, query, pageSize, (page - 1) * pageSize]),
  ]);
  return { document: articles[0], chunks, total: totals[0].total, page, pageSize, query };
});

app.delete("/v1/knowledge/:id", async (request, reply) => {
  const { rows } = await pool.query("DELETE FROM kb_articles WHERE id=$1 AND organization_id=$2 RETURNING storage_path AS \"storagePath\"", [request.params.id, config.organizationId]);
  if (!rows[0]) return reply.code(404).send({ error: "知识库文件不存在" });
  await fs.unlink(rows[0].storagePath).catch((error) => {
    if (error.code !== "ENOENT") request.log.warn(error, "删除原始文件失败");
  });
  return reply.code(204).send();
});

app.post("/v1/knowledge/upload", async (request, reply) => {
  const payload = await multipartPayload(request);
  const articleId = crypto.randomUUID();
  const text = await extractText(payload.file.buffer, payload.file.filename, payload.file.mimeType);
  const chunks = chunkDocument(text);
  if (!chunks.length) return reply.code(422).send({ error: "没有可入库的文本内容" });
  await fs.mkdir(config.uploadDir, { recursive: true });
  const storagePath = path.join(config.uploadDir, `${articleId}-${path.basename(payload.file.filename)}`);
  await fs.writeFile(storagePath, payload.file.buffer);
  const embeddings = [];
  for (let start = 0; start < chunks.length; start += 24) embeddings.push(...await embedTexts(chunks.slice(start, start + 24).map((chunk) => chunk.content)));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO kb_articles(id, organization_id, filename, category, industry, product_type, valid_until, storage_path, content_hash)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [articleId, config.organizationId, payload.file.filename, payload.category || "待分类", payload.industry || null, payload.productType || null, payload.validUntil || null, storagePath, sha256(payload.file.buffer)]);
    for (let index = 0; index < chunks.length; index += 1) {
      const metadata = { filename: payload.file.filename, category: payload.category || "待分类", industry: payload.industry || null, productType: payload.productType || null, validUntil: payload.validUntil || null };
      await client.query(`INSERT INTO kb_chunks(id, article_id, organization_id, chunk_index, content, chunk_type, embedding, bigrams, metadata)
        VALUES($1,$2,$3,$4,$5,$6,$7::vector,$8::jsonb,$9::jsonb)`, [crypto.randomUUID(), articleId, config.organizationId, index, chunks[index].content, chunks[index].type, vectorLiteral(embeddings[index]), JSON.stringify(charBigrams(chunks[index].content)), JSON.stringify(metadata)]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
  return reply.code(201).send({ document: { id: articleId, filename: payload.file.filename, chunkCount: chunks.length, status: "ready" } });
});

app.post("/v1/search", async (request) => {
  const body = request.body || {};
  if (!body.query) throw new Error("query is required");
  const results = await hybridSearch({ organizationId: config.organizationId, query: String(body.query), filters: body.filters || {}, topK: Math.min(Number(body.topK || 8), 20) });
  return { results };
});

app.post("/v1/projects", async (request, reply) => {
  const payload = await multipartPayload(request);
  const projectId = crypto.randomUUID();
  const text = await extractText(payload.file.buffer, payload.file.filename, payload.file.mimeType);
  const requirements = await parseTenderRequirements(text);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO tender_projects(id, organization_id, name, industry, filename, source_text, status) VALUES($1,$2,$3,$4,$5,$6,'parsed')", [projectId, config.organizationId, payload.name || payload.file.filename, payload.industry || null, payload.file.filename, text]);
    for (const requirement of requirements) await client.query("INSERT INTO tender_requirements(id, project_id, requirement_no, category, content, is_mandatory, source_location) VALUES($1,$2,$3,$4,$5,$6,$7)", [crypto.randomUUID(), projectId, requirement.requirementNo, requirement.category, requirement.content, requirement.mandatory, requirement.sourceLocation]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return reply.code(201).send({ project: { id: projectId, name: payload.name || payload.file.filename, industry: payload.industry || null, status: "parsed", requirementCount: requirements.length }, requirements });
});

app.get("/v1/projects/:id", async (request, reply) => {
  const { id } = request.params;
  const project = (await pool.query("SELECT id, name, industry, filename, status, created_at AS \"createdAt\" FROM tender_projects WHERE id=$1 AND organization_id=$2", [id, config.organizationId])).rows[0];
  if (!project) return reply.code(404).send({ error: "项目不存在" });
  const requirements = (await pool.query("SELECT id, requirement_no AS \"requirementNo\", category, content, is_mandatory AS mandatory, source_location AS \"sourceLocation\" FROM tender_requirements WHERE project_id=$1 ORDER BY requirement_no", [id])).rows;
  const matrix = (await pool.query("SELECT requirement_id AS \"requirementId\", response, conclusion, risk_level AS \"riskLevel\", evidence FROM response_matrix WHERE project_id=$1", [id])).rows;
  return { project, requirements, matrix };
});

app.post("/v1/projects/:id/generate", async (request, reply) => {
  const { id } = request.params;
  const project = (await pool.query("SELECT * FROM tender_projects WHERE id=$1 AND organization_id=$2", [id, config.organizationId])).rows[0];
  if (!project) return reply.code(404).send({ error: "项目不存在" });
  const requirements = (await pool.query("SELECT id, requirement_no AS \"requirementNo\", category, content, is_mandatory AS mandatory, source_location AS \"sourceLocation\" FROM tender_requirements WHERE project_id=$1 ORDER BY requirement_no", [id])).rows;
  await pool.query("UPDATE tender_projects SET status='generating', updated_at=now() WHERE id=$1", [id]);
  const matrix = await buildResponseMatrix({ organizationId: config.organizationId, requirements, industry: project.industry });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM response_matrix WHERE project_id=$1", [id]);
    for (const row of matrix) await client.query(`INSERT INTO response_matrix(id, project_id, requirement_id, response, conclusion, risk_level, evidence)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`, [crypto.randomUUID(), id, row.requirement.id, row.response, row.conclusion, row.riskLevel, JSON.stringify(row.evidence.map((item) => ({ chunkId: item.id, content: item.content, score: item.score, route: item.route, metadata: item.metadata })))]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  const modules = await generateModules(project, matrix);
  await pool.query("DELETE FROM generated_documents WHERE project_id=$1", [id]);
  for (const [module, content] of Object.entries(modules)) await pool.query("INSERT INTO generated_documents(id, project_id, module, content) VALUES($1,$2,$3,$4)", [crypto.randomUUID(), id, module, content]);
  const [excelPath, docxPath] = await Promise.all([exportMatrixExcel(project, matrix), exportBidDocx(project, modules, matrix)]);
  await pool.query("UPDATE tender_projects SET status='review', updated_at=now() WHERE id=$1", [id]);
  const riskSummary = matrix.reduce((summary, row) => ({ ...summary, [row.riskLevel]: (summary[row.riskLevel] || 0) + 1 }), { high: 0, medium: 0, low: 0 });
  return { projectId: id, status: "review", requirementCount: requirements.length, riskSummary, modules, downloads: { excel: `/v1/projects/${id}/export.xlsx`, docx: `/v1/projects/${id}/export.docx` }, files: { excelPath, docxPath } };
});

app.get("/v1/projects/:id/export.xlsx", async (request, reply) => {
  const filePath = path.join(config.exportDir, `${request.params.id}-response-matrix.xlsx`);
  const buffer = await fs.readFile(filePath);
  return reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").header("content-disposition", `attachment; filename="response-matrix-${request.params.id}.xlsx"`).send(buffer);
});

app.get("/v1/projects/:id/export.docx", async (request, reply) => {
  const filePath = path.join(config.exportDir, `${request.params.id}-bid-draft.docx`);
  const buffer = await fs.readFile(filePath);
  return reply.header("content-type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document").header("content-disposition", `attachment; filename="bid-draft-${request.params.id}.docx"`).send(buffer);
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  reply.code(error.statusCode || 500).send({ error: error.message || "服务处理失败" });
});

await fs.mkdir(config.uploadDir, { recursive: true });
await fs.mkdir(config.exportDir, { recursive: true });
await migrate();
await app.listen({ port: config.port, host: "127.0.0.1" });
