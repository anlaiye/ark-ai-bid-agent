import { chatJson } from "./ollama.js";
import { hybridSearch } from "./retrieval.js";

const categoryRules = [
  ["报价", /报价|价格|税率|含税|清单|总价|单价|付款/],
  ["交付", /工期|交付|培训|售后|质保|维保|响应时间/],
  ["商务", /资质|证书|业绩|注册资金|人员|社保|财务|信用|投标人/],
  ["格式", /格式|顺序|目录|页码|签字|盖章|密封|装订/],
  ["响应", /偏离|逐条|应答|响应|不得负偏离|废标|否决/],
];

function categoryOf(text) {
  return categoryRules.find(([, rule]) => rule.test(text))?.[0] || "技术";
}

function fallbackRequirements(text) {
  const lines = String(text).split(/\n+/).map((line) => line.trim()).filter((line) => line.length >= 8 && line.length <= 500);
  const candidates = lines.filter((line) => /必须|应当|应提供|应支持|应包含|须在|不得|不低于|不少于|至少|具备|有效期|工期|质保|参数|偏离|报价|证书|业绩|废标|否决|★|▲/.test(line));
  const unique = [...new Set(candidates)].slice(0, 120);
  return unique.map((content, index) => ({
    requirementNo: `R-${String(index + 1).padStart(3, "0")}`,
    category: categoryOf(content),
    content,
    mandatory: /必须|不得|废标|否决|★|不允许负偏离/.test(content),
    sourceLocation: "招标文件正文",
  }));
}

function requirementSimilarity(left, right) {
  const normalize = (value) => Array.from(String(value).normalize("NFKC").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, ""));
  const grams = (value) => {
    const chars = normalize(value);
    return new Set(chars.slice(0, -1).map((char, index) => `${char}${chars[index + 1]}`));
  };
  const a = grams(left);
  const b = grams(right);
  let overlap = 0;
  for (const gram of a) if (b.has(gram)) overlap += 1;
  return overlap / Math.max(Math.min(a.size, b.size), 1);
}

export async function parseTenderRequirements(text) {
  const system = `你是招标文件结构化解析器。只输出 JSON 对象，不要解释。格式：{"requirements":[{"requirementNo":"R-001","category":"商务|技术|交付|报价|响应|格式","content":"完整要求","mandatory":true,"sourceLocation":"章节或表格位置"}]}。保留数字、单位、型号、证书名称和否决条件；合并重复项，最多120条。`;
  const prompt = `从以下招标文件中提取所有需要投标人响应的要求：\n\n${String(text).slice(0, 70000)}`;
  const result = await chatJson(system, prompt);
  const llmRequirements = Array.isArray(result?.requirements) ? result.requirements : [];
  if (!llmRequirements.length) return fallbackRequirements(text);
  const normalized = llmRequirements.slice(0, 120).map((item, index) => ({
    requirementNo: String(item.requirementNo || `R-${String(index + 1).padStart(3, "0")}`),
    category: ["商务", "技术", "交付", "报价", "响应", "格式"].includes(item.category) ? item.category : categoryOf(String(item.content)),
    content: String(item.content || "").trim(),
    mandatory: Boolean(item.mandatory),
    sourceLocation: String(item.sourceLocation || "招标文件正文"),
  })).filter((item) => item.content);
  const ruleRequirements = fallbackRequirements(text);
  for (const candidate of ruleRequirements) {
    const alreadyPresent = normalized.some((item) => requirementSimilarity(item.content, candidate.content) >= 0.62);
    if (!alreadyPresent) normalized.push(candidate);
  }
  return normalized.slice(0, 120).map((item, index) => ({ ...item, requirementNo: `R-${String(index + 1).padStart(3, "0")}` }));
}

function evidenceSummary(rows) {
  return rows.map((row, index) => `证据${index + 1}：${row.content}\n来源：${row.metadata?.filename || "企业知识库"}`).join("\n\n");
}

async function judgeRequirement(requirement, evidence) {
  if (!evidence.length) return {
    response: "本公司知识库中未检索到能够证明满足该要求的有效资料，请补充后再响应。",
    conclusion: "证据缺失",
    riskLevel: requirement.mandatory ? "high" : "medium",
  };
  const system = `你是严谨的投标合规审核员。只能依据给定企业证据判断，不允许猜测或编造。只输出JSON：{"response":"逐条应答内容","conclusion":"满足|部分满足|不满足|证据不足","riskLevel":"low|medium|high"}。数值、日期、有效期和型号必须严格比较；证据不能证明时必须写证据不足。`;
  const result = await chatJson(system, `招标要求：${requirement.content}\n是否硬性要求：${requirement.mandatory ? "是" : "否"}\n\n${evidenceSummary(evidence)}`);
  if (result?.response && result?.conclusion) return {
    response: String(result.response),
    conclusion: String(result.conclusion),
    riskLevel: ["low", "medium", "high"].includes(result.riskLevel) ? result.riskLevel : "medium",
  };
  return {
    response: `我司响应：依据企业知识库资料，可提供与本条要求相关的能力及证明材料。${evidence[0].content.slice(0, 180)}`,
    conclusion: "待人工确认",
    riskLevel: requirement.mandatory ? "medium" : "low",
  };
}

export async function buildResponseMatrix({ organizationId, requirements, industry, onProgress }) {
  const matrix = [];
  const batchSize = 4;
  for (let start = 0; start < requirements.length; start += batchSize) {
    const batch = requirements.slice(start, start + batchSize);
    const rows = await Promise.all(batch.map(async (requirement) => {
      const evidence = await hybridSearch({
        organizationId,
        query: requirement.content,
        filters: { industry, category: requirement.category === "技术" ? undefined : requirement.category },
        topK: 6,
      });
      const judgment = await judgeRequirement(requirement, evidence);
      return { requirement, evidence, ...judgment };
    }));
    matrix.push(...rows);
    onProgress?.({ completed: matrix.length, total: requirements.length });
  }
  return matrix;
}

export async function generateModules(project, matrix) {
  const groups = Object.groupBy(matrix, (row) => row.requirement.category);
  const modules = {};
  const moduleDefinitions = [
    ["商务标", ["商务", "交付"]],
    ["技术标", ["技术"]],
    ["偏离表", ["商务", "技术", "交付", "响应", "格式"]],
    ["报价清单", ["报价"]],
  ];

  for (const [moduleName, categories] of moduleDefinitions) {
    const rows = categories.flatMap((category) => groups[category] || []);
    if (!rows.length) { modules[moduleName] = "本项目未解析到对应要求。"; continue; }
    const compact = rows.slice(0, 80).map((row) => `${row.requirement.requirementNo}｜${row.requirement.content}\n响应：${row.response}\n结论：${row.conclusion}`).join("\n\n");
    if (moduleName === "偏离表" || moduleName === "报价清单") { modules[moduleName] = compact; continue; }
    const system = `你是企业投标文件编制专家。只使用输入的逐条响应内容，禁止添加不存在的资质、业绩、参数和承诺。输出正式中文标书正文，保留条款编号和风险提示。`;
    const generated = await chatJson(system, `项目：${project.name}\n生成模块：${moduleName}\n\n${compact}`);
    modules[moduleName] = typeof generated?.content === "string" ? generated.content : compact;
  }
  return modules;
}
