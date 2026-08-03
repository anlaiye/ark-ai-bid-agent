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
import { buildResponseMatrix, buildScoreAssessments, DEFAULT_RISK_RULES, findForeignCompanyNames, generateModules, normalizeRiskRules, normalizedRiskLevel, parseTenderAnalysis, sanitizeScoringCriteria, sanitizeTenderRequirements } from "./generator.js";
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

function isLikelyTenderDocument(filename, text) {
  const name = String(filename);
  const sample = String(text).slice(0, 12000);
  const filenameSignal = /招标文件|采购文件|磋商文件|询价文件|采购项目.*(?:公开|竞争性)/.test(name);
  const contentSignals = [/投标人须知/, /招标公告|采购公告/, /投标文件格式/, /评标办法|评审办法/, /采购需求/]
    .filter((rule) => rule.test(sample)).length;
  return filenameSignal || contentSignals >= 3;
}

async function loadRiskRules() {
  const { rows } = await pool.query("SELECT risk_rules AS \"riskRules\" FROM organization_settings WHERE organization_id=$1", [config.organizationId]);
  return normalizeRiskRules(rows[0]?.riskRules || DEFAULT_RISK_RULES);
}

function expiryState(validUntil, warningDays) {
  if (!validUntil) return "none";
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const expiryUtc = Date.parse(`${String(validUntil).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(expiryUtc)) return "none";
  if (expiryUtc < todayUtc) return "expired";
  return expiryUtc <= todayUtc + warningDays * 86400000 ? "expiring_soon" : "valid";
}

async function reclassifyOrganizationMatrix(riskRules) {
  const { rows } = await pool.query(`SELECT m.id, m.response, m.conclusion, m.risk_level AS "riskLevel", r.is_mandatory AS mandatory
    FROM response_matrix m
    JOIN tender_requirements r ON r.id=m.requirement_id
    JOIN tender_projects p ON p.id=m.project_id
    WHERE p.organization_id=$1`, [config.organizationId]);
  for (const row of rows) {
    const nextLevel = normalizedRiskLevel(row.conclusion, row.mandatory, row.riskLevel, row.response, config.organizationName, riskRules);
    if (nextLevel !== row.riskLevel) await pool.query("UPDATE response_matrix SET risk_level=$2 WHERE id=$1", [row.id, nextLevel]);
  }
}

app.get("/health", async () => {
  const [{ rows }, ollama] = await Promise.all([pool.query("SELECT 1 AS ok"), ollamaStatus()]);
  return { status: rows[0]?.ok === 1 ? "ok" : "degraded", database: true, ollama, embeddingModel: config.embeddingModel, chatModel: config.chatModel };
});

app.get("/v1/knowledge", async () => {
  const [riskRules, result] = await Promise.all([loadRiskRules(), pool.query(`SELECT a.id, a.filename, a.category, a.industry, a.product_type AS "productType",
    a.valid_until AS "validUntil", a.source_type AS "sourceType", a.status, a.created_at AS "createdAt", COUNT(c.id)::int AS "chunkCount"
    FROM kb_articles a LEFT JOIN kb_chunks c ON c.article_id = a.id
    WHERE a.organization_id=$1 GROUP BY a.id ORDER BY a.created_at DESC LIMIT 100`, [config.organizationId])]);
  const documents = result.rows.map((document) => ({ ...document, expiryState: expiryState(document.validUntil, riskRules.expiryWarningDays) }));
  const summary = documents.reduce((result, document) => {
    result.total += 1;
    result.chunks += Number(document.chunkCount || 0);
    if (document.sourceType === "enterprise_evidence" && document.status === "ready" && document.expiryState !== "expired") result.available += 1;
    if (document.sourceType === "tender" || document.status === "quarantined") result.quarantined += 1;
    if (document.sourceType === "enterprise_evidence" && document.expiryState === "expired") result.expired += 1;
    if (document.sourceType === "enterprise_evidence" && document.expiryState === "expiring_soon") result.expiringSoon += 1;
    result.categories[document.category || "待分类"] = (result.categories[document.category || "待分类"] || 0) + 1;
    return result;
  }, { total: 0, available: 0, quarantined: 0, expired: 0, expiringSoon: 0, expiryWarningDays: riskRules.expiryWarningDays, chunks: 0, categories: {} });
  return { documents, summary };
});

app.get("/v1/settings/risk-rules", async () => ({ riskRules: await loadRiskRules() }));

app.put("/v1/settings/risk-rules", async (request) => {
  const riskRules = normalizeRiskRules(request.body || {});
  await pool.query(`INSERT INTO organization_settings(organization_id, risk_rules, updated_at) VALUES($1,$2::jsonb,now())
    ON CONFLICT(organization_id) DO UPDATE SET risk_rules=excluded.risk_rules, updated_at=now()`, [config.organizationId, JSON.stringify(riskRules)]);
  await reclassifyOrganizationMatrix(riskRules);
  return { riskRules };
});

app.get("/v1/knowledge/:id/chunks", async (request, reply) => {
  const page = Math.max(Number(request.query?.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(request.query?.pageSize || 12), 1), 100);
  const query = String(request.query?.q || "").trim();
  const { rows: articles } = await pool.query(`SELECT id, filename, category, industry, product_type AS "productType",
    valid_until AS "validUntil", source_type AS "sourceType", status, created_at AS "createdAt" FROM kb_articles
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
  const sourceType = isLikelyTenderDocument(payload.file.filename, text) ? "tender" : "enterprise_evidence";
  const documentStatus = sourceType === "tender" ? "quarantined" : "ready";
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
    await client.query(`INSERT INTO kb_articles(id, organization_id, filename, category, industry, product_type, valid_until, storage_path, content_hash, source_type, status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [articleId, config.organizationId, payload.file.filename, payload.category || "待分类", payload.industry || null, payload.productType || null, payload.validUntil || null, storagePath, sha256(payload.file.buffer), sourceType, documentStatus]);
    for (let index = 0; index < chunks.length; index += 1) {
      const metadata = { filename: payload.file.filename, category: payload.category || "待分类", industry: payload.industry || null, productType: payload.productType || null, validUntil: payload.validUntil || null, sourceType };
      await client.query(`INSERT INTO kb_chunks(id, article_id, organization_id, chunk_index, content, chunk_type, embedding, bigrams, metadata)
        VALUES($1,$2,$3,$4,$5,$6,$7::vector,$8::jsonb,$9::jsonb)`, [crypto.randomUUID(), articleId, config.organizationId, index, chunks[index].content, chunks[index].type, vectorLiteral(embeddings[index]), JSON.stringify(charBigrams(chunks[index].content)), JSON.stringify(metadata)]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
  return reply.code(201).send({ document: { id: articleId, filename: payload.file.filename, chunkCount: chunks.length, sourceType, status: documentStatus }, warning: sourceType === "tender" ? "检测到招标/采购文件，已自动隔离，不会参与企业证据检索" : null });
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
  const { requirements, projectInfo, scoringCriteria } = await parseTenderAnalysis(text);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO tender_projects(id, organization_id, name, industry, filename, source_text, project_info, status) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,'parsed')", [projectId, config.organizationId, payload.name || payload.file.filename, payload.industry || null, payload.file.filename, text, JSON.stringify(projectInfo)]);
    for (const requirement of requirements) await client.query("INSERT INTO tender_requirements(id, project_id, requirement_no, category, content, is_mandatory, source_location) VALUES($1,$2,$3,$4,$5,$6,$7)", [crypto.randomUUID(), projectId, requirement.requirementNo, requirement.category, requirement.content, requirement.mandatory, requirement.sourceLocation]);
    for (const criterion of scoringCriteria) await client.query("INSERT INTO scoring_criteria(id, project_id, criterion_no, category, content, max_score, evidence_requirements, source_location) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)", [crypto.randomUUID(), projectId, criterion.criterionNo, criterion.category, criterion.content, criterion.maxScore, JSON.stringify(criterion.evidenceRequirements), criterion.sourceLocation]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return reply.code(201).send({ project: { id: projectId, name: payload.name || payload.file.filename, industry: payload.industry || null, status: "parsed", requirementCount: requirements.length, projectInfo }, requirements, scoringCriteria });
});

app.get("/v1/projects", async () => {
  const { rows } = await pool.query(`SELECT p.id, p.name, p.industry, p.filename, p.status,
    p.created_at AS "createdAt", p.updated_at AS "updatedAt",
    COUNT(DISTINCT r.id)::int AS "requirementCount",
    COUNT(DISTINCT m.id)::int AS "matrixCount",
    COUNT(DISTINCT d.module)::int AS "moduleCount",
    COUNT(DISTINCT CASE WHEN m.risk_level='high' THEN m.id END)::int AS "riskHigh",
    COUNT(DISTINCT CASE WHEN m.risk_level='medium' THEN m.id END)::int AS "riskMedium",
    COUNT(DISTINCT CASE WHEN m.risk_level='low' THEN m.id END)::int AS "riskLow",
    (SELECT COUNT(*)::int FROM scoring_criteria sc WHERE sc.project_id=p.id) AS "scoringCount",
    (SELECT COALESCE(SUM(sc.max_score),0)::float8 FROM scoring_criteria sc WHERE sc.project_id=p.id) AS "maxScore",
    (SELECT COALESCE(SUM(sa.estimated_score),0)::float8 FROM scoring_assessments sa WHERE sa.project_id=p.id) AS "estimatedScore"
    FROM tender_projects p
    LEFT JOIN tender_requirements r ON r.project_id=p.id
    LEFT JOIN response_matrix m ON m.project_id=p.id
    LEFT JOIN generated_documents d ON d.project_id=p.id
    WHERE p.organization_id=$1 GROUP BY p.id ORDER BY p.updated_at DESC LIMIT 100`, [config.organizationId]);
  const { rows: requirementRows } = await pool.query(`SELECT r.project_id AS "projectId", r.id, r.requirement_no AS "requirementNo", r.category, r.content,
    r.is_mandatory AS mandatory, r.source_location AS "sourceLocation"
    FROM tender_requirements r JOIN tender_projects p ON p.id=r.project_id WHERE p.organization_id=$1`, [config.organizationId]);
  const requirementsByProject = Map.groupBy(requirementRows, (row) => row.projectId);
  return { projects: rows.map((project) => {
    const requirementCount = sanitizeTenderRequirements(requirementsByProject.get(project.id) || []).length;
    return { ...project, requirementCount, matrixCount: Math.min(Number(project.matrixCount || 0), requirementCount) };
  }) };
});

app.get("/v1/projects/:id", async (request, reply) => {
  const { id } = request.params;
  const riskRules = await loadRiskRules();
  const project = (await pool.query("SELECT id, name, industry, filename, status, project_info AS \"projectInfo\", created_at AS \"createdAt\" FROM tender_projects WHERE id=$1 AND organization_id=$2", [id, config.organizationId])).rows[0];
  if (!project) return reply.code(404).send({ error: "项目不存在" });
  const requirements = sanitizeTenderRequirements((await pool.query("SELECT id, requirement_no AS \"requirementNo\", category, content, is_mandatory AS mandatory, source_location AS \"sourceLocation\" FROM tender_requirements WHERE project_id=$1 ORDER BY requirement_no", [id])).rows);
  const requirementById = new Map(requirements.map((item) => [item.id, item]));
  const matrix = (await pool.query("SELECT requirement_id AS \"requirementId\", response, conclusion, risk_level AS \"riskLevel\", evidence FROM response_matrix WHERE project_id=$1", [id])).rows
    .filter((row) => requirementById.has(row.requirementId))
    .map((row) => {
      const requirement = requirementById.get(row.requirementId);
      const foreignNames = findForeignCompanyNames(row.response, config.organizationName);
      return {
        ...row,
        conclusion: foreignNames.length ? "证据主体不一致" : row.conclusion,
        riskLevel: normalizedRiskLevel(row.conclusion, requirement?.mandatory, row.riskLevel, row.response, config.organizationName, riskRules),
        identityConflicts: foreignNames,
      };
    });
  const versions = (await pool.query(`SELECT id, version_no AS "versionNo", risk_summary AS "riskSummary", score_summary AS "scoreSummary", created_at AS "createdAt"
    FROM generation_versions WHERE project_id=$1 ORDER BY version_no DESC`, [id])).rows;
  const moduleRows = versions[0]
    ? (await pool.query("SELECT module, content FROM generated_documents WHERE project_id=$1 AND version_id=$2 ORDER BY created_at", [id, versions[0].id])).rows
    : (await pool.query("SELECT module, content FROM generated_documents WHERE project_id=$1 AND version_id IS NULL ORDER BY created_at", [id])).rows;
  const scoringCriteria = sanitizeScoringCriteria((await pool.query(`SELECT c.id, c.criterion_no AS "criterionNo", c.category, c.content, c.max_score::float8 AS "maxScore",
    c.evidence_requirements AS "evidenceRequirements", c.source_location AS "sourceLocation",
    a.estimated_score::float8 AS "estimatedScore", a.conclusion, a.gap, a.evidence
    FROM scoring_criteria c LEFT JOIN scoring_assessments a ON a.criterion_id=c.id
    WHERE c.project_id=$1 ORDER BY c.criterion_no`, [id])).rows);
  const modules = Object.fromEntries(moduleRows.map((row) => [row.module, row.content]));
  const riskSummary = matrix.reduce((summary, row) => ({ ...summary, [row.riskLevel]: (summary[row.riskLevel] || 0) + 1 }), { high: 0, medium: 0, low: 0 });
  const scoreSummary = scoringCriteria.reduce((summary, row) => ({ maxScore: summary.maxScore + Number(row.maxScore || 0), estimatedScore: summary.estimatedScore + Number(row.estimatedScore || 0), assessedCount: summary.assessedCount + (row.conclusion ? 1 : 0) }), { maxScore: 0, estimatedScore: 0, assessedCount: 0 });
  scoreSummary.gapScore = Math.max(0, scoreSummary.maxScore - scoreSummary.estimatedScore);
  const latestVersionNo = versions[0]?.versionNo || null;
  const versionQuery = latestVersionNo ? `?version=${latestVersionNo}` : "";
  const downloads = moduleRows.length ? { excel: `/v1/projects/${id}/export.xlsx${versionQuery}`, docx: `/v1/projects/${id}/export.docx${versionQuery}` } : null;
  return { project: { ...project, requirementCount: requirements.length }, requirements, matrix, scoringCriteria, scoreSummary, modules, riskSummary, downloads, versionNo: latestVersionNo, versions };
});

app.get("/v1/projects/:id/versions/:versionNo", async (request, reply) => {
  const { id, versionNo } = request.params;
  const { rows } = await pool.query(`SELECT v.id, v.version_no AS "versionNo", v.risk_summary AS "riskSummary", v.score_summary AS "scoreSummary", v.created_at AS "createdAt"
    FROM generation_versions v JOIN tender_projects p ON p.id=v.project_id
    WHERE v.project_id=$1 AND v.version_no=$2 AND p.organization_id=$3`, [id, Number(versionNo), config.organizationId]);
  const version = rows[0];
  if (!version) return reply.code(404).send({ error: "标书版本不存在" });
  const moduleRows = (await pool.query("SELECT module, content FROM generated_documents WHERE project_id=$1 AND version_id=$2 ORDER BY created_at", [id, version.id])).rows;
  return {
    version,
    modules: Object.fromEntries(moduleRows.map((row) => [row.module, row.content])),
    riskSummary: version.riskSummary,
    scoreSummary: version.scoreSummary,
    downloads: { excel: `/v1/projects/${id}/export.xlsx?version=${version.versionNo}`, docx: `/v1/projects/${id}/export.docx?version=${version.versionNo}` },
  };
});

app.post("/v1/projects/:id/reanalyze", async (request, reply) => {
  const { id } = request.params;
  const project = (await pool.query("SELECT id, source_text FROM tender_projects WHERE id=$1 AND organization_id=$2", [id, config.organizationId])).rows[0];
  if (!project) return reply.code(404).send({ error: "项目不存在" });
  const { projectInfo, scoringCriteria } = await parseTenderAnalysis(project.source_text);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE tender_projects SET project_info=$2::jsonb, updated_at=now() WHERE id=$1", [id, JSON.stringify(projectInfo)]);
    await client.query("DELETE FROM scoring_assessments WHERE project_id=$1", [id]);
    await client.query("DELETE FROM scoring_criteria WHERE project_id=$1", [id]);
    for (const criterion of scoringCriteria) await client.query("INSERT INTO scoring_criteria(id, project_id, criterion_no, category, content, max_score, evidence_requirements, source_location) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)", [crypto.randomUUID(), id, criterion.criterionNo, criterion.category, criterion.content, criterion.maxScore, JSON.stringify(criterion.evidenceRequirements), criterion.sourceLocation]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return { projectId: id, projectInfo, scoringCriteria, scoringCount: scoringCriteria.length, maxScore: scoringCriteria.reduce((sum, item) => sum + Number(item.maxScore || 0), 0) };
});

app.post("/v1/projects/:id/generate", async (request, reply) => {
  const { id } = request.params;
  const project = (await pool.query("SELECT * FROM tender_projects WHERE id=$1 AND organization_id=$2", [id, config.organizationId])).rows[0];
  if (!project) return reply.code(404).send({ error: "项目不存在" });
  const requirements = sanitizeTenderRequirements((await pool.query("SELECT id, requirement_no AS \"requirementNo\", category, content, is_mandatory AS mandatory, source_location AS \"sourceLocation\" FROM tender_requirements WHERE project_id=$1 ORDER BY requirement_no", [id])).rows);
  const criteria = sanitizeScoringCriteria((await pool.query("SELECT id, criterion_no AS \"criterionNo\", category, content, max_score::float8 AS \"maxScore\", evidence_requirements AS \"evidenceRequirements\", source_location AS \"sourceLocation\" FROM scoring_criteria WHERE project_id=$1 ORDER BY criterion_no", [id])).rows);
  const riskRules = await loadRiskRules();
  await pool.query("UPDATE tender_projects SET status='generating', updated_at=now() WHERE id=$1", [id]);
  const matrix = await buildResponseMatrix({ organizationId: config.organizationId, organizationName: config.organizationName, requirements, industry: project.industry, riskRules });
  const scoreAssessments = await buildScoreAssessments({ organizationId: config.organizationId, organizationName: config.organizationName, criteria, industry: project.industry });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM response_matrix WHERE project_id=$1", [id]);
    await client.query("DELETE FROM scoring_assessments WHERE project_id=$1", [id]);
    for (const row of matrix) await client.query(`INSERT INTO response_matrix(id, project_id, requirement_id, response, conclusion, risk_level, evidence)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`, [crypto.randomUUID(), id, row.requirement.id, row.response, row.conclusion, row.riskLevel, JSON.stringify(row.evidence.map((item) => ({ chunkId: item.id, content: item.content, score: item.score, route: item.route, metadata: item.metadata })))]);
    for (const row of scoreAssessments) await client.query(`INSERT INTO scoring_assessments(id, project_id, criterion_id, estimated_score, conclusion, gap, evidence)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`, [crypto.randomUUID(), id, row.criterion.id, row.estimatedScore, row.conclusion, row.gap, JSON.stringify(row.evidence.map((item) => ({ chunkId: item.id, content: item.content, score: item.score, route: item.route, metadata: item.metadata })))]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  const modules = await generateModules(project, matrix, { organizationName: config.organizationName });
  const riskSummary = matrix.reduce((summary, row) => ({ ...summary, [row.riskLevel]: (summary[row.riskLevel] || 0) + 1 }), { high: 0, medium: 0, low: 0 });
  const scoreSummary = scoreAssessments.reduce((summary, row) => ({ maxScore: summary.maxScore + Number(row.criterion.maxScore || 0), estimatedScore: summary.estimatedScore + Number(row.estimatedScore || 0), assessedCount: summary.assessedCount + 1 }), { maxScore: 0, estimatedScore: 0, assessedCount: 0 });
  scoreSummary.gapScore = Math.max(0, scoreSummary.maxScore - scoreSummary.estimatedScore);
  const versionNo = Number((await pool.query("SELECT COALESCE(MAX(version_no),0)+1 AS next FROM generation_versions WHERE project_id=$1", [id])).rows[0].next);
  const versionId = crypto.randomUUID();
  const [excelPath, docxPath] = await Promise.all([exportMatrixExcel(project, matrix, versionNo), exportBidDocx(project, modules, matrix, versionNo)]);
  const versionClient = await pool.connect();
  try {
    await versionClient.query("BEGIN");
    await versionClient.query(`INSERT INTO generation_versions(id, project_id, version_no, risk_summary, score_summary, excel_path, docx_path)
      VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7)`, [versionId, id, versionNo, JSON.stringify(riskSummary), JSON.stringify(scoreSummary), excelPath, docxPath]);
    for (const [module, content] of Object.entries(modules)) await versionClient.query("INSERT INTO generated_documents(id, project_id, module, content, version_id) VALUES($1,$2,$3,$4,$5)", [crypto.randomUUID(), id, module, content, versionId]);
    await versionClient.query("UPDATE tender_projects SET status='review', updated_at=now() WHERE id=$1", [id]);
    await versionClient.query("COMMIT");
  } catch (error) { await versionClient.query("ROLLBACK"); throw error; } finally { versionClient.release(); }
  return { projectId: id, status: "review", versionNo, requirementCount: requirements.length, riskSummary, scoreSummary, modules, downloads: { excel: `/v1/projects/${id}/export.xlsx?version=${versionNo}`, docx: `/v1/projects/${id}/export.docx?version=${versionNo}` }, files: { excelPath, docxPath } };
});

app.get("/v1/projects/:id/export.xlsx", async (request, reply) => {
  const version = Number(request.query?.version || 0);
  const versionRow = version ? (await pool.query(`SELECT v.excel_path AS "filePath" FROM generation_versions v JOIN tender_projects p ON p.id=v.project_id
    WHERE v.project_id=$1 AND v.version_no=$2 AND p.organization_id=$3`, [request.params.id, version, config.organizationId])).rows[0] : null;
  const filePath = versionRow?.filePath || path.join(config.exportDir, `${request.params.id}-response-matrix.xlsx`);
  const buffer = await fs.readFile(filePath);
  return reply.header("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").header("content-disposition", `attachment; filename="response-matrix-${request.params.id}.xlsx"`).send(buffer);
});

app.get("/v1/projects/:id/export.docx", async (request, reply) => {
  const version = Number(request.query?.version || 0);
  const versionRow = version ? (await pool.query(`SELECT v.docx_path AS "filePath" FROM generation_versions v JOIN tender_projects p ON p.id=v.project_id
    WHERE v.project_id=$1 AND v.version_no=$2 AND p.organization_id=$3`, [request.params.id, version, config.organizationId])).rows[0] : null;
  const filePath = versionRow?.filePath || path.join(config.exportDir, `${request.params.id}-bid-draft.docx`);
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
