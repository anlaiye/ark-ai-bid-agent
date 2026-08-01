import { DEMO_ORGANIZATION_ID, ensureDemoOrganization, getDatabase, getFileBucket } from "../../../db/runtime";

export async function GET() {
  try {
    const database = await getDatabase();
    await ensureDemoOrganization(database);
    const result = await database.prepare(
      "SELECT id, filename, category, content_type AS contentType, size, status, chunk_count AS chunkCount, valid_until AS validUntil, created_at AS createdAt FROM knowledge_documents WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100",
    ).bind(DEMO_ORGANIZATION_ID).all();
    return Response.json({ documents: result.results });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to list documents" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "请选择上传文件" }, { status: 400 });
    if (file.size > 30 * 1024 * 1024) return Response.json({ error: "单个文件不能超过 30MB" }, { status: 400 });

    const database = await getDatabase();
    const bucket = getFileBucket();
    await ensureDemoOrganization(database);
    const id = crypto.randomUUID();
    const objectKey = `${DEMO_ORGANIZATION_ID}/knowledge/${id}/${file.name}`;
    await bucket.put(objectKey, file.stream(), { httpMetadata: { contentType: file.type || "application/octet-stream" } });
    await database.prepare(
      "INSERT INTO knowledge_documents (id, organization_id, filename, category, object_key, content_type, size, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'uploaded')",
    ).bind(id, DEMO_ORGANIZATION_ID, file.name, String(form.get("category") || "待分类"), objectKey, file.type || null, file.size).run();

    return Response.json({ document: { id, filename: file.name, category: form.get("category") || "待分类", status: "uploaded" } }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to upload document" }, { status: 500 });
  }
}
