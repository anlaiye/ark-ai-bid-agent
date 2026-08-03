import pg from "pg";
import { config } from "./config.js";

const { Pool } = pg;
export const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });

const schema = [
  "CREATE EXTENSION IF NOT EXISTS vector",
  `CREATE TABLE IF NOT EXISTS organizations (
    id text PRIMARY KEY,
    name text NOT NULL,
    industry text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS kb_articles (
    id uuid PRIMARY KEY,
    organization_id text NOT NULL REFERENCES organizations(id),
    filename text NOT NULL,
    category text NOT NULL,
    industry text,
    product_type text,
    valid_until date,
    storage_path text NOT NULL,
    content_hash text NOT NULL,
    source_type text NOT NULL DEFAULT 'enterprise_evidence',
    status text NOT NULL DEFAULT 'ready',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS kb_chunks (
    id uuid PRIMARY KEY,
    article_id uuid NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
    organization_id text NOT NULL REFERENCES organizations(id),
    chunk_index integer NOT NULL,
    content text NOT NULL,
    chunk_type text NOT NULL DEFAULT 'text',
    embedding vector(512) NOT NULL,
    bigrams jsonb NOT NULL DEFAULT '[]'::jsonb,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(article_id, chunk_index)
  )`,
  `CREATE TABLE IF NOT EXISTS tender_projects (
    id uuid PRIMARY KEY,
    organization_id text NOT NULL REFERENCES organizations(id),
    name text NOT NULL,
    industry text,
    filename text NOT NULL,
    source_text text NOT NULL,
    project_info jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'parsed',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS tender_requirements (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    requirement_no text,
    category text NOT NULL,
    content text NOT NULL,
    is_mandatory boolean NOT NULL DEFAULT false,
    source_location text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS response_matrix (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    requirement_id uuid NOT NULL REFERENCES tender_requirements(id) ON DELETE CASCADE,
    response text NOT NULL,
    conclusion text NOT NULL,
    risk_level text NOT NULL,
    evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(project_id, requirement_id)
  )`,
  `CREATE TABLE IF NOT EXISTS scoring_criteria (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    criterion_no text,
    category text NOT NULL,
    content text NOT NULL,
    max_score numeric(10,2) NOT NULL DEFAULT 0,
    evidence_requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_location text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS scoring_assessments (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    criterion_id uuid NOT NULL REFERENCES scoring_criteria(id) ON DELETE CASCADE,
    estimated_score numeric(10,2) NOT NULL DEFAULT 0,
    conclusion text NOT NULL,
    gap text,
    evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(project_id, criterion_id)
  )`,
  `CREATE TABLE IF NOT EXISTS generated_documents (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    module text NOT NULL,
    content text NOT NULL,
    file_path text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS organization_settings (
    organization_id text PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    risk_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS generation_versions (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    version_no integer NOT NULL,
    risk_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    score_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    excel_path text,
    docx_path text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(project_id, version_no)
  )`,
  "ALTER TABLE kb_articles ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'enterprise_evidence'",
  "ALTER TABLE tender_projects ADD COLUMN IF NOT EXISTS project_info jsonb NOT NULL DEFAULT '{}'::jsonb",
  "ALTER TABLE generated_documents ADD COLUMN IF NOT EXISTS version_id uuid",
  "CREATE INDEX IF NOT EXISTS kb_chunks_org_idx ON kb_chunks(organization_id)",
  "CREATE INDEX IF NOT EXISTS kb_articles_source_type_idx ON kb_articles(organization_id, source_type)",
  "CREATE INDEX IF NOT EXISTS kb_chunks_metadata_idx ON kb_chunks USING gin(metadata)",
  "CREATE INDEX IF NOT EXISTS kb_chunks_embedding_hnsw_idx ON kb_chunks USING hnsw (embedding vector_cosine_ops)",
  "CREATE INDEX IF NOT EXISTS tender_requirements_project_idx ON tender_requirements(project_id)",
  "CREATE INDEX IF NOT EXISTS response_matrix_project_idx ON response_matrix(project_id, risk_level)",
  "CREATE INDEX IF NOT EXISTS scoring_criteria_project_idx ON scoring_criteria(project_id)",
  "CREATE INDEX IF NOT EXISTS scoring_assessments_project_idx ON scoring_assessments(project_id)",
  "CREATE INDEX IF NOT EXISTS generated_documents_version_idx ON generated_documents(project_id, version_id)",
  "CREATE INDEX IF NOT EXISTS generation_versions_project_idx ON generation_versions(project_id, version_no DESC)",
];

export async function migrate() {
  const client = await pool.connect();
  try {
    for (const statement of schema) await client.query(statement);
    await client.query(
      "INSERT INTO organizations(id, name, industry) VALUES($1, $2, $3) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
      [config.organizationId, config.organizationName, "高校食堂"],
    );
    await client.query(`UPDATE kb_articles SET source_type='tender', status='quarantined'
      WHERE source_type='enterprise_evidence' AND (
        filename ILIKE '%招标文件%' OR filename ILIKE '%采购文件%' OR filename ILIKE '%磋商文件%'
        OR (filename ILIKE '%采购项目%' AND filename ILIKE '%公开%')
      )`);
  } finally {
    client.release();
  }
}

export function vectorLiteral(values) {
  return `[${values.map((value) => Number(value).toFixed(8)).join(",")}]`;
}
