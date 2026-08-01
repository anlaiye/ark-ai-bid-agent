import path from "node:path";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import * as XLSX from "xlsx";

function normalize(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function parseWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  return workbook.SheetNames.map((sheetName) => {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: false, defval: "" });
    const table = rows.map((row) => row.map((cell) => String(cell).trim()).join("\t")).filter(Boolean).join("\n");
    return `【工作表：${sheetName}】\n${table}`;
  }).join("\n\n");
}

export async function extractText(buffer, filename, mimeType = "") {
  const extension = path.extname(filename).toLowerCase();
  if (extension === ".pdf" || mimeType === "application/pdf") {
    const result = await pdfParse(buffer);
    const text = normalize(result.text);
    if (text.length < 40) throw new Error("PDF 未提取到有效文本，可能是扫描件；请先执行 OCR 后重试");
    return text;
  }
  if (extension === ".docx" || mimeType.includes("wordprocessingml")) {
    const result = await mammoth.extractRawText({ buffer });
    return normalize(result.value);
  }
  if ([".xlsx", ".xls", ".csv"].includes(extension) || mimeType.includes("spreadsheet")) {
    return normalize(parseWorkbook(buffer));
  }
  if ([".txt", ".md", ".json"].includes(extension) || mimeType.startsWith("text/")) {
    return normalize(buffer.toString("utf8"));
  }
  throw new Error(`暂不支持 ${extension || mimeType} 文件；当前支持 PDF、DOCX、XLSX、XLS、CSV、TXT`);
}
