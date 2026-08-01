import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  industry: text("industry").notNull().default("高校食堂"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const knowledgeDocuments = sqliteTable("knowledge_documents", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  filename: text("filename").notNull(),
  category: text("category").notNull().default("待分类"),
  objectKey: text("object_key"),
  contentType: text("content_type"),
  size: integer("size").notNull().default(0),
  status: text("status").notNull().default("uploaded"),
  chunkCount: integer("chunk_count").notNull().default(0),
  validUntil: text("valid_until"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const bidProjects = sqliteTable("bid_projects", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  name: text("name").notNull(),
  industry: text("industry").notNull(),
  status: text("status").notNull().default("parsing"),
  evidenceCoverage: integer("evidence_coverage").notNull().default(0),
  deadline: text("deadline"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const complianceChecks = sqliteTable("compliance_checks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  category: text("category").notNull(),
  requirement: text("requirement").notNull(),
  evidence: text("evidence"),
  result: text("result").notNull(),
  riskLevel: text("risk_level").notNull().default("low"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const generationJobs = sqliteTable("generation_jobs", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  module: text("module").notNull(),
  status: text("status").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  outputObjectKey: text("output_object_key"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
