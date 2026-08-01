import { config } from "./config.js";

function hashEmbedding(text, dimensions = 512) {
  const vector = new Array(dimensions).fill(0);
  const chars = Array.from(String(text).normalize("NFKC").toLowerCase());
  for (let i = 0; i < chars.length; i += 1) {
    const gram = `${chars[i]}${chars[i + 1] || ""}`;
    let hash = 2166136261;
    for (const char of gram) {
      hash ^= char.codePointAt(0);
      hash = Math.imul(hash, 16777619);
    }
    vector[Math.abs(hash) % dimensions] += hash % 2 === 0 ? 1 : -1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

async function post(path, body, timeoutMs = 120000) {
  const response = await fetch(`${config.ollamaBaseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Ollama ${path} failed: ${response.status}`);
  return response.json();
}

export async function embedTexts(texts) {
  if (!texts.length) return [];
  try {
    const payload = await post("/api/embed", { model: config.embeddingModel, input: texts }, 180000);
    const embeddings = payload.embeddings || [];
    if (embeddings.length !== texts.length || embeddings.some((item) => item.length !== 512)) {
      throw new Error("Unexpected embedding dimensions");
    }
    return embeddings;
  } catch (error) {
    console.warn("Embedding service unavailable, using deterministic fallback:", error.message);
    return texts.map((text) => hashEmbedding(text));
  }
}

function extractJson(text) {
  const value = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(value); } catch { /* continue */ }
  const start = Math.min(...[value.indexOf("["), value.indexOf("{")].filter((index) => index >= 0));
  const end = Math.max(value.lastIndexOf("]"), value.lastIndexOf("}"));
  if (Number.isFinite(start) && end > start) {
    try { return JSON.parse(value.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

export async function chatJson(system, user) {
  try {
    const payload = await post("/api/chat", {
      model: config.chatModel,
      stream: false,
      format: "json",
      options: { temperature: 0.1 },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }, 240000);
    return extractJson(payload.message?.content);
  } catch (error) {
    console.warn("Chat model unavailable, using rule fallback:", error.message);
    return null;
  }
}

export async function ollamaStatus() {
  try {
    const response = await fetch(`${config.ollamaBaseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return { online: false, models: [] };
    const payload = await response.json();
    return { online: true, models: (payload.models || []).map((item) => item.name) };
  } catch {
    return { online: false, models: [] };
  }
}
