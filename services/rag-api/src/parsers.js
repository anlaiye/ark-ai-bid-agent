import path from "node:path";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";

function normalize(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function worksheetText(worksheet) {
  const rows = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const cells = [];
    for (let index = 1; index <= row.cellCount; index += 1) cells.push(String(row.getCell(index).text || "").trim());
    if (cells.some(Boolean)) rows.push(cells.join("\t"));
  });
  return `【工作表：${worksheet.name}】\n${rows.join("\n")}`;
}

async function parseWorkbook(buffer, extension) {
  const workbook = new ExcelJS.Workbook();
  if (extension === ".csv") {
    const worksheet = await workbook.csv.read(Readable.from(buffer));
    return worksheetText(worksheet);
  }
  await workbook.xlsx.load(buffer);
  return workbook.worksheets.map(worksheetText).join("\n\n");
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
  if ([".xlsx", ".csv"].includes(extension) || mimeType.includes("spreadsheetml")) {
    return normalize(await parseWorkbook(buffer, extension));
  }
  if (extension === ".xls") {
    throw new Error("为保证文件解析安全，暂不支持旧版 XLS；请另存为 XLSX 后重试");
  }
  if ([".txt", ".md", ".json"].includes(extension) || mimeType.startsWith("text/")) {
    return normalize(buffer.toString("utf8"));
  }
  throw new Error(`暂不支持 ${extension || mimeType} 文件；当前支持 PDF、DOCX、XLSX、CSV、TXT`);
}
