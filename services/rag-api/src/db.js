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
  `CREATE TABLE IF NOT EXISTS generated_documents (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES tender_projects(id) ON DELETE CASCADE,
    module text NOT NULL,
    content text NOT NULL,
    file_path text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  "CREATE INDEX IF NOT EXISTS kb_chunks_org_idx ON kb_chunks(organization_id)",
  "CREATE INDEX IF NOT EXISTS kb_chunks_metadata_idx ON kb_chunks USING gin(metadata)",
  "CREATE INDEX IF NOT EXISTS kb_chunks_embedding_hnsw_idx ON kb_chunks USING hnsw (embedding vector_cosine_ops)",
  "CREATE INDEX IF NOT EXISTS tender_requirements_project_idx ON tender_requirements(project_id)",
  "CREATE INDEX IF NOT EXISTS response_matrix_project_idx ON response_matrix(project_id, risk_level)",
];

export async function migrate() {
  const client = await pool.connect();
  try {
    for (const statement of schema) await client.query(statement);
    await client.query(
      "INSERT INTO organizations(id, name, industry) VALUES($1, $2, $3) ON CONFLICT(id) DO NOTHING",
      [config.organizationId, "挪亚智慧科技有限公司", "高校食堂"],
    );
  } finally {
    client.release();
  }
}

export function vectorLiteral(values) {
  return `[${values.map((value) => Number(value).toFixed(8)).join(",")}]`;
}
