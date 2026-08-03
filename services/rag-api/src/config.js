import path from "node:path";
import { fileURLToPath } from "node:url";

const serviceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  port: Number(process.env.RAG_API_PORT || 8787),
  databaseUrl: process.env.DATABASE_URL || "postgresql://nuoya:ark_local_demo_password@127.0.0.1:54329/nuoya_rag",
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
  embeddingModel: process.env.OLLAMA_EMBED_MODEL || "bge-small-zh",
  chatModel: process.env.OLLAMA_CHAT_MODEL || "qwen2.5",
  uploadDir: process.env.UPLOAD_DIR || path.join(serviceDir, "data", "uploads"),
  exportDir: process.env.EXPORT_DIR || path.join(serviceDir, "data", "exports"),
  organizationId: process.env.DEFAULT_ORGANIZATION_ID || "org-nuoya-demo",
  organizationName: process.env.ORGANIZATION_NAME || "示例企业有限公司",
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3001")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};
