import { DEMO_ORGANIZATION_ID, ensureDemoOrganization, getDatabase } from "../../../db/runtime";

export async function GET() {
  try {
    const database = await getDatabase();
    await ensureDemoOrganization(database);
    const result = await database.prepare(
      "SELECT id, name, industry, status, evidence_coverage AS evidenceCoverage, deadline, created_at AS createdAt FROM bid_projects WHERE organization_id = ? ORDER BY created_at DESC LIMIT 50",
    ).bind(DEMO_ORGANIZATION_ID).all();
    return Response.json({ projects: result.results });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to list projects" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const payload = await request.json() as { name?: string; industry?: string; deadline?: string };
    const name = payload.name?.trim();
    if (!name) return Response.json({ error: "项目名称不能为空" }, { status: 400 });

    const database = await getDatabase();
    await ensureDemoOrganization(database);
    const id = crypto.randomUUID();
    await database.prepare(
      "INSERT INTO bid_projects (id, organization_id, name, industry, status, deadline) VALUES (?, ?, ?, ?, 'parsing', ?)",
    ).bind(id, DEMO_ORGANIZATION_ID, name, payload.industry?.trim() || "高校食堂", payload.deadline || null).run();

    return Response.json({ project: { id, name, industry: payload.industry || "高校食堂", status: "parsing" } }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to create project" }, { status: 500 });
  }
}
