import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { charBigrams, chunkDocument } from "../src/chunking.js";
import { fallbackProjectInfo, normalizeRiskRules, normalizedRiskLevel, sanitizeTenderRequirements, structuredScoringCriteria } from "../src/generator.js";
import { extractText } from "../src/parsers.js";

test("creates Chinese character bigrams", () => {
  assert.deepEqual(charBigrams("智慧食堂"), ["智慧", "慧食", "食堂"]);
});

test("keeps table blocks separately", () => {
  const chunks = chunkDocument(`技术方案正文。${"内容".repeat(220)}\n\n型号\t温度\nNY-01\t0-10℃`);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.at(-1).type, "table");
});

test("starts overlapping text chunks on a complete sentence boundary", () => {
  const chunks = chunkDocument("产品支持完整功能。售后服务提供三年质保。".repeat(40), { size: 120, overlap: 24 });
  assert.ok(chunks.length > 2);
  assert.ok(chunks.slice(1).every((chunk) => !/^(?:能|务|保)[。；]/.test(chunk.content)));
});

test("extracts stable tender project fields without the model", () => {
  const info = fallbackProjectInfo(`项目编号：LC-2026-001
采购人：某大学
采购预算：人民币120万元
投标截止时间：2026年8月20日 09:30
评标办法：综合评分法
质保期：验收后3年`);
  assert.equal(info.projectNumber, "LC-2026-001");
  assert.equal(info.purchaser, "某大学");
  assert.equal(info.budget, "人民币120万元");
  assert.equal(info.evaluationMethod, "综合评分法");
  assert.equal(info.warranty, "验收后3年");
});

test("rebuilds a split scoring table into top-level criteria", () => {
  const criteria = structuredScoringCriteria(`四、评分细则
评分细则（100分）
序号 评审内容 分值 评分细则
1.报价得分0-30
最低报价为基准价，价格分满分30分。
2.
产品技术参数响应情况
0-15
完全满足得15分，负偏离扣分。
3.项目供货方案0-10
方案完整得7-10分，未提供得0分。`);
  assert.equal(criteria.length, 3);
  assert.deepEqual(criteria.map((item) => item.maxScore), [30, 15, 10]);
  assert.match(criteria[1].content, /产品技术参数响应情况/);
});

test("stops scoring extraction before later tender chapters", () => {
  const criteria = structuredScoringCriteria(`评分细则（100分）
1.报价得分0-90
最低报价为基准价。
2.技术方案0-7
方案完整得7分。
3.近三年类似项目业绩0-3
每提供一个有效合同得1分。
五、其他
投标人不得干扰评标活动。
第六部分 投标文件格式
投标函及授权书模板。`);
  assert.equal(criteria.length, 3);
  assert.equal(criteria[2].category, "商务");
  assert.doesNotMatch(criteria[2].content, /投标文件格式|授权书模板/);
});

test("filters procedural fragments from actionable tender requirements", () => {
  const requirements = sanitizeTenderRequirements([
    { content: "质疑函应当在七个工作日内提出", category: "商务", mandatory: false },
    { content: "最高分辨率不低于2688×1520", category: "技术", mandatory: false },
    { content: "虑。投标人一旦中标，不得以不了解现场情况为由", category: "商务", mandatory: true },
  ]);
  assert.deepEqual(requirements.map((item) => item.content), ["最高分辨率不低于2688×1520"]);
});

test("merges split parameter lines and keeps marked product clauses technical", () => {
  const requirements = sanitizeTenderRequirements([
    { content: "▲支持贴墙存放红外报警功能，长度不小", category: "商务", mandatory: false },
    { content: "于80cm，检测距离不低于5米。", category: "技术", mandatory: false },
    { content: "依法对本国产品给予价格评审优惠", category: "报价", mandatory: false },
    { content: "日：时（北京时间）之前不得启封的字样；", category: "技术", mandatory: true },
    { content: "投标人应对产品品牌、型号和规格作出说明。", category: "商务", mandatory: false },
  ]);
  assert.equal(requirements.length, 2);
  assert.equal(requirements[0].category, "技术");
  assert.match(requirements[0].content, /长度不小于80cm/);
  assert.equal(requirements[1].category, "技术");
});

test("never treats insufficient evidence as passed", () => {
  assert.equal(normalizedRiskLevel("证据不足", true, "low"), "medium");
  assert.equal(normalizedRiskLevel("部分满足", false, "low"), "medium");
  assert.equal(normalizedRiskLevel("满足", false, "medium"), "low");
});

test("normalizes configurable enterprise risk rules safely", () => {
  const rules = normalizeRiskRules({ expiryWarningDays: 999, mandatoryMissingLevel: "medium", identityConflictLevel: "invalid" });
  assert.equal(rules.expiryWarningDays, 365);
  assert.equal(rules.mandatoryMissingLevel, "medium");
  assert.equal(rules.identityConflictLevel, "high");
  assert.equal(normalizedRiskLevel("材料缺失", true, "low", "", "", rules), "medium");
});

test("extracts XLSX content with the safe ExcelJS parser", async () => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("设备清单");
  worksheet.addRow(["设备型号", "数量"]);
  worksheet.addRow(["ARK-01", 2]);
  const buffer = await workbook.xlsx.writeBuffer();
  const text = await extractText(Buffer.from(buffer), "设备清单.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.match(text, /【工作表：设备清单】/);
  assert.match(text, /ARK-01\t2/);
});

test("rejects legacy XLS files instead of using a vulnerable parser", async () => {
  await assert.rejects(() => extractText(Buffer.from("legacy"), "设备清单.xls"), /另存为 XLSX/);
});
