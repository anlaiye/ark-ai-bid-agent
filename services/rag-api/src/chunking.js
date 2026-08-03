export function charBigrams(text) {
  const normalized = String(text).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const chars = Array.from(normalized);
  const grams = new Set();
  for (let index = 0; index < chars.length - 1; index += 1) grams.add(`${chars[index]}${chars[index + 1]}`);
  return [...grams].slice(0, 1200);
}

function sliceWithOverlap(text, size, overlap) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    if (start > 0) {
      const startWindow = text.slice(start, Math.min(text.length, start + overlap));
      const boundary = startWindow.search(/[。！？；\n]/);
      if (boundary >= 0) start += boundary + 1;
    }
    const idealEnd = Math.min(text.length, start + size);
    let end = idealEnd;
    if (idealEnd < text.length) {
      const endWindowStart = Math.max(start + Math.floor(size * 0.65), idealEnd - 90);
      const endWindow = text.slice(endWindowStart, idealEnd);
      const matches = [...endWindow.matchAll(/[。！？；\n]/g)];
      if (matches.length) end = endWindowStart + matches.at(-1).index + 1;
    }
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks.filter(Boolean);
}

export function chunkDocument(text, { size = 450, overlap = 50 } = {}) {
  const blocks = String(text).split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
  const chunks = [];
  let buffer = "";

  const flush = () => {
    if (!buffer) return;
    for (const content of sliceWithOverlap(buffer, size, overlap)) chunks.push({ content, type: "text" });
    buffer = "";
  };

  for (const block of blocks) {
    const isTable = block.includes("\t") || /^【工作表：/.test(block);
    if (isTable) {
      flush();
      for (const content of sliceWithOverlap(block, 1000, 80)) chunks.push({ content, type: "table" });
      continue;
    }
    if ((buffer + "\n\n" + block).length > size * 1.25) flush();
    buffer = buffer ? `${buffer}\n\n${block}` : block;
  }
  flush();
  return chunks;
}
