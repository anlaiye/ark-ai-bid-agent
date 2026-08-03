import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import { config } from "./config.js";

function conclusionLabel(row) {
  return row.conclusion || (row.riskLevel === "high" ? "不满足" : "待确认");
}

export async function exportMatrixExcel(project, matrix, versionNo) {
  await fs.mkdir(config.exportDir, { recursive: true });
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "挪亚 AI 招标助手";
  const sheet = workbook.addWorksheet("逐条响应与偏离表", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "序号", key: "index", width: 8 },
    { header: "分类", key: "category", width: 12 },
    { header: "招标要求", key: "requirement", width: 55 },
    { header: "企业响应", key: "response", width: 62 },
    { header: "结论", key: "conclusion", width: 14 },
    { header: "风险", key: "risk", width: 12 },
    { header: "证据来源", key: "evidence", width: 48 },
  ];
  matrix.forEach((row, index) => sheet.addRow({
    index: index + 1,
    category: row.requirement.category,
    requirement: row.requirement.content,
    response: row.response,
    conclusion: conclusionLabel(row),
    risk: row.riskLevel,
    evidence: row.evidence.map((item) => `${item.metadata?.filename || "企业知识库"}：${item.content.slice(0, 120)}`).join("\n"),
  }));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF173B70" } };
  sheet.eachRow((row, rowIndex) => {
    row.alignment = { vertical: "top", wrapText: true };
    if (rowIndex > 1) row.height = 70;
  });
  const versionSuffix = versionNo ? `-v${versionNo}` : "";
  const filePath = path.join(config.exportDir, `${project.id}${versionSuffix}-response-matrix.xlsx`);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
}

export async function exportBidDocx(project, modules, matrix, versionNo) {
  await fs.mkdir(config.exportDir, { recursive: true });
  const children = [
    new Paragraph({ text: project.name, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({ text: "投标文件（AI 初稿·人工终审前）", alignment: AlignmentType.CENTER }),
  ];
  for (const [moduleName, content] of Object.entries(modules)) {
    children.push(new Paragraph({ text: moduleName, heading: HeadingLevel.HEADING_1 }));
    for (const block of String(content).split(/\n{2,}/).filter(Boolean)) children.push(new Paragraph({ children: [new TextRun(block)] }));
  }
  children.push(new Paragraph({ text: "逐条响应矩阵", heading: HeadingLevel.HEADING_1 }));
  children.push(new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: ["序号", "招标要求", "企业响应", "结论"].map((text) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold: true })] })] })) }),
      ...matrix.slice(0, 120).map((row, index) => new TableRow({ children: [String(index + 1), row.requirement.content, row.response, conclusionLabel(row)].map((text) => new TableCell({ children: [new Paragraph(String(text))] })) })),
    ],
  }));
  const document = new Document({ sections: [{ children }] });
  const versionSuffix = versionNo ? `-v${versionNo}` : "";
  const filePath = path.join(config.exportDir, `${project.id}${versionSuffix}-bid-draft.docx`);
  await fs.writeFile(filePath, await Packer.toBuffer(document));
  return filePath;
}
