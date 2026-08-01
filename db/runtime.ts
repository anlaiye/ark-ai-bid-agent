import { env } from "cloudflare:workers";

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    industry TEXT NOT NULL DEFAULT '高校食堂',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_documents (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '待分类',
    object_key TEXT,
    content_type TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'uploaded',
    chunk_count INTEGER NOT NULL DEFAULT 0,
    valid_until TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS bid_projects (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    name TEXT NOT NULL,
    industry TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'parsing',
    evidence_coverage INTEGER NOT NULL DEFAULT 0,
    deadline TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS compliance_checks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    category TEXT NOT NULL,
    requirement TEXT NOT NULL,
    evidence TEXT,
    result TEXT NOT NULL,
    risk_level TEXT NOT NULL DEFAULT 'low',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS generation_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    module TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    progress INTEGER NOT NULL DEFAULT 0,
    output_object_key TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS knowledge_documents_org_idx ON knowledge_documents (organization_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS bid_projects_org_idx ON bid_projects (organization_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS compliance_checks_project_idx ON compliance_checks (project_id, risk_level)`,
];

export async function getDatabase() {
  const database = env.DB as D1Database | undefined;
  if (!database) throw new Error("D1 database binding is unavailable");
  await database.batch(schemaStatements.map((statement) => database.prepare(statement)));
  return database;
}

export function getFileBucket() {
  const bucket = env.FILES as R2Bucket | undefined;
  if (!bucket) throw new Error("R2 file binding is unavailable");
  return bucket;
}

export const DEMO_ORGANIZATION_ID = "org-nuoya-demo";

export async function ensureDemoOrganization(database: D1Database) {
  await database.prepare(
    "INSERT OR IGNORE INTO organizations (id, name, industry) VALUES (?, ?, ?)",
  ).bind(DEMO_ORGANIZATION_ID, "挪亚智慧科技有限公司", "高校食堂").run();
}
