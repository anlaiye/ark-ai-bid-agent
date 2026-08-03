import { chatJson } from "./ollama.js";
import { hybridSearch } from "./retrieval.js";

const categoryRules = [
  ["报价", /报价|价格|税率|含税|清单|总价|单价|付款/],
  ["交付", /工期|交付|培训|售后|质保|维保|响应时间/],
  ["商务", /资质|证书|业绩|注册资金|人员|社保|财务|信用|营业执照|授权书|身份证|中小企业声明|联合体/],
  ["格式", /格式|顺序|目录|页码|签字|盖章|密封|装订|行间插字|涂改|增删/],
  ["响应", /偏离|逐条|应答|响应|不得负偏离|废标|否决|投标有效期/],
];

const requirementSignal = /必须|应当|应提供|应支持|应包含|须在|不得|不低于|不超过|不少于|至少|具备|完整|证明|有效期|工期|交付|质保|售后|营业执照|预算|限价|参数|偏离|报价|证书|业绩|签字|盖章|装订|品牌|型号|规格|数量|★|▲/;
const proceduralNoiseRules = [
  /质疑|投诉|疑义|询问和质疑/,
  /评标委员会|评标小组|招标代理机构/,
  /投标保证金.*(?:到账|支付方式|退还|没收|有效期)/,
  /支付方式.*投标保证金/,
  /投标文件.*(?:修改或撤回|做任何修改|澄清或说明)/,
  /投标截止期.*(?:撤回|修改)/,
  /撤销其投标文件/,
  /中标通知书发出之日起/,
  /开标时将不得拒绝|原封退回迟到/,
  /不同投标人的投标文件异常一致/,
  /评标的基础应是/,
  /允许投标人修正投标文件/,
  /采购活动的其他采购活动/,
  /已具备采购条件.*招标采购/,
  /依法对.*(?:给予|价格评审优惠)/,
  /符合《?公开招标公告》?中规定的合格投标人/,
];
const companyNamePattern = /[\u4e00-\u9fffA-Za-z0-9（）()·]{2,40}(?:股份有限公司|有限责任公司|有限公司)/g;

export const DEFAULT_RISK_RULES = Object.freeze({
  expiryWarningDays: 90,
  identityConflictLevel: "high",
  mandatoryMissingLevel: "high",
  nonMandatoryMissingLevel: "medium",
  mandatoryFailureLevel: "high",
  nonMandatoryFailureLevel: "medium",
  partialSatisfactionLevel: "medium",
});

export function normalizeRiskRules(value = {}) {
  const levels = new Set(["low", "medium", "high"]);
  const result = { ...DEFAULT_RISK_RULES };
  const days = Number(value.expiryWarningDays);
  if (Number.isFinite(days)) result.expiryWarningDays = Math.min(Math.max(Math.round(days), 1), 365);
  for (const key of ["identityConflictLevel", "mandatoryMissingLevel", "nonMandatoryMissingLevel", "mandatoryFailureLevel", "nonMandatoryFailureLevel", "partialSatisfactionLevel"]) {
    if (levels.has(value[key])) result[key] = value[key];
  }
  return result;
}

function categoryOf(text) {
  return categoryRules.find(([, rule]) => rule.test(text))?.[0] || "技术";
}

function cleanRequirementContent(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .replace(/^[,，。；;：:\s]+|\s+$/g, "")
    .trim();
}

function hasCompleteRequirementEnding(content) {
  return /[。；;.!?！？）)]$|(?:分|元|万元|年|月|天|日|小时|分钟|%|％|℃|MPa|米|个|套|份|项|条件|材料|内容|证书|业绩)$/.test(content);
}

function isActionableRequirement(item) {
  const content = cleanRequirementContent(item.content);
  const plainContent = content.replace(/^[（(]?\d+[)）.、]?\s*/, "").replace(/[;；]$/, "");
  if (content.length < 8 || content.length > 700) return false;
  const strongTechnicalSignal = /(?:★|▲|不低于|不少于|至少|支持|具备|分辨率|端口|温度|湿度|压力|精度|型号|规格|数量)/.test(content);
  const bidderSignal = /投标人|供应商|响应文件|投标文件|投标报价|投标货物|我方/.test(content);
  const completeEnding = hasCompleteRequirementEnding(content);
  if (!requirementSignal.test(content) && !strongTechnicalSignal) return false;
  if (/已具备采购条件.*招标采购/.test(content)) return false;
  if (proceduralNoiseRules.some((rule) => rule.test(content)) && !strongTechnicalSignal) return false;
  if (/^(?:日|时)[:：].*不得启封/.test(content)) return false;
  if (/^上响应的投标/.test(content)) return false;
  if (/^(?:及|或|且|但|并|其|该|上|下|以|对|由|向|于|为|的|少|定代表人|等服务|虑。|标。|复,|正或)/.test(content) && !strongTechnicalSignal) return false;
  if (content.length > 28 && !completeEnding && !strongTechnicalSignal) return false;
  if (/(?:按无|资格证明文|合同项|或者金融|公开招标公告中|招标的|信息,?)$/.test(content) && !strongTechnicalSignal) return false;
  if (/^(?:二、合格的投标人必须具备以下条件|服务方案,?至少包含下列内容|产品技术参数响应情况|投标有效期)$/.test(plainContent)) return false;
  if (!bidderSignal && !strongTechnicalSignal && /招标人|采购人|代理机构/.test(content)) return false;
  return true;
}

export function sanitizeTenderRequirements(items) {
  const normalized = [];
  for (const source of Array.isArray(items) ? items : []) {
    const content = cleanRequirementContent(source.content);
    const inferredCategory = categoryOf(content);
    const isProductTechnicalClause = /品牌|型号|规格|技术参数|分辨率|端口|温湿度|压力等级|信号输入/.test(content);
    const item = {
      ...source,
      category: /^[★▲]/.test(content) || isProductTechnicalClause ? "技术" : inferredCategory === "技术" && ["商务", "技术", "交付", "报价", "响应", "格式"].includes(source.category) ? source.category : inferredCategory,
      content,
      mandatory: Boolean(source.mandatory) || /必须|不得|无效投标|废标|否决|★|不允许负偏离|如不提供视为负偏离/.test(content),
      sourceLocation: `${String(source.sourceLocation || "招标文件正文")}${content.length > 28 && !hasCompleteRequirementEnding(content) ? "（疑似截断，请核对原文）" : ""}`,
    };
    if (!isActionableRequirement(item)) continue;
    const previous = normalized.at(-1);
    if (previous && /^(?:于|及|或|且|并|同时|其中|否则|如不提供)/.test(content) && (!hasCompleteRequirementEnding(previous.content) || /疑似截断/.test(previous.sourceLocation))) {
      previous.content = cleanRequirementContent(`${previous.content}${content}`);
      previous.mandatory = previous.mandatory || item.mandatory;
      const baseLocation = previous.sourceLocation.replace(/（疑似截断，请核对原文）/g, "");
      previous.sourceLocation = `${baseLocation}${previous.content.length > 28 && !hasCompleteRequirementEnding(previous.content) ? "（疑似截断，请核对原文）" : ""}`;
      continue;
    }
    if (normalized.some((existing) => requirementSimilarity(existing.content, item.content) >= 0.72)) continue;
    normalized.push(item);
    if (normalized.length >= 120) break;
  }
  return normalized.map((item, index) => ({ ...item, requirementNo: `R-${String(index + 1).padStart(3, "0")}` }));
}

function fallbackRequirements(text) {
  const lines = String(text).split(/\n+/).map((line) => line.trim()).filter((line) => line.length >= 8 && line.length <= 500);
  const candidates = [...new Set(lines.filter((line) => requirementSignal.test(line)))];
  return sanitizeTenderRequirements(candidates.map((content, index) => ({
    requirementNo: `R-${String(index + 1).padStart(3, "0")}`,
    category: categoryOf(content),
    content,
    mandatory: /必须|不得|废标|否决|★|不允许负偏离/.test(content),
    sourceLocation: "招标文件正文",
  })));
}

const projectFieldRules = {
  projectNumber: /(?:项目编号|采购编号|招标编号)[:：\s]*([^\n]{2,80})/,
  purchaser: /(?:采购人|招标人)[:：\s]*([^\n]{2,100})/,
  agency: /(?:采购代理机构|招标代理机构|代理机构)[:：\s]*([^\n]{2,100})/,
  budget: /(?:采购预算|项目预算|预算金额)[:：\s]*([^\n]{1,80})/,
  maxPrice: /(?:最高限价|最高投标限价)[:：\s]*([^\n]{1,80})/,
  bidDeadline: /(?:投标截止时间|提交投标文件截止时间|响应文件提交截止时间)[:：\s]*([^\n]{2,100})/,
  openingTime: /(?:开标时间|开启时间)[:：\s]*([^\n]{2,100})/,
  deposit: /(?:投标保证金|保证金金额)[:：\s]*([^\n]{1,100})/,
  evaluationMethod: /(?:评标方法|评标办法|评审方法|评审办法)[:：\s]*([^\n]{2,100})/,
  deliveryPeriod: /(?:交货期|供货期|工期|交付期限)[:：\s]*([^\n]{1,100})/,
  deliveryLocation: /(?:交货地点|实施地点|项目地点|交付地点)[:：\s]*([^\n]{2,100})/,
  paymentTerms: /(?:付款方式|付款条件|付款节点)[:：\s]*([^\n]{2,160})/,
  warranty: /(?:质保期|质量保证期|免费保修期)[:：\s]*([^\n]{1,100})/,
  jointBid: /(?:是否接受联合体|联合体投标)[:：\s]*([^\n]{1,80})/,
  negativeDeviationRule: /(?:负偏离|实质性响应)[:：\s]*([^\n]{2,160})/,
};

export function fallbackProjectInfo(text) {
  const source = String(text);
  const generic = Object.fromEntries(Object.entries(projectFieldRules).map(([key, rule]) => {
    const globalRule = new RegExp(rule.source, `${rule.flags.replace("g", "")}g`);
    const candidates = [...source.matchAll(globalRule)].map((match) => cleanFieldValue(match[1])).filter(Boolean);
    const selected = candidates.sort((left, right) => fieldValueScore(key, right) - fieldValueScore(key, left))[0] || null;
    return [key, selected && fieldValueScore(key, selected) > -4 ? selected : null];
  }));
  const sectionTime = (heading) => {
    const lines = source.split(/\n+/).map((line) => line.trim());
    const index = lines.findIndex((line) => heading.test(line));
    if (index < 0) return null;
    const nearby = lines.slice(index, index + 6).join("\n");
    return cleanFieldValue(nearby.match(/(?:^|\n)\s*\d*[、.]?\s*时间\s*[:：]\s*([^\n]+)/)?.[1]);
  };
  const exact = {
    projectNumber: cleanFieldValue(source.match(/项目编号\s*[:：]?\s*([A-Za-z0-9_-]+(?:-[A-Za-z0-9_-]+)*)/)?.[1]),
    purchaser: cleanFieldValue(source.match(/(?:招标单位|招标人|采购人)\s*[:：]\s*([^\n]{2,100})/)?.[1]),
    agency: cleanFieldValue(source.match(/(?:代理机构|采购代理机构|招标代理机构)\s*[:：]\s*([^\n]{2,100})/)?.[1]),
    budget: cleanFieldValue(source.match(/(?:预算金额|采购预算|项目预算)\s*[:：]\s*([^\n]{1,80})/)?.[1]),
    maxPrice: cleanFieldValue(source.match(/最高限价\s*[:：]\s*([^\n]{1,80})/)?.[1]),
    bidDeadline: sectionTime(/递交投标文件截止时间|提交投标文件截止时间|响应文件提交截止时间/),
    openingTime: sectionTime(/开标时间及地点|开启时间及地点/),
    paymentTerms: cleanFieldValue(source.match(/(?:八、付款方式|付款条件)\s*\n\s*([^\n]{4,180})/)?.[1]),
    warranty: cleanFieldValue(source.match(/质保期\s*[:：]?\s*(自[^\n]{2,100}|\d+[^\n]{1,80})/)?.[1]),
    jointBid: cleanFieldValue(source.match(/本项目\s*(不接受|接受)[^\n]{0,40}联合体[^\n]{0,40}/)?.[0]),
  };
  return { ...generic, ...Object.fromEntries(Object.entries(exact).filter(([, value]) => value)) };
}

function cleanFieldValue(value) {
  return String(value || "")
    .trim()
    .replace(/\s{2,}/g, " ")
    .replace(/(?:，|,)?逾期不予受理.*$/, "")
    .replace(/[（(]人民币\s*$/, "")
    .replace(/[。；;，,]+$/, "");
}

function fieldValueScore(key, value) {
  if (!value) return -100;
  let score = Math.min(value.length, 60) / 30;
  if (/\.{3,}|…{2,}/.test(value)) score -= 12;
  if (/^及(?:程序|地点)|^前\d+天|^[、，。；]/.test(value)) score -= 6;
  if (["bidDeadline", "openingTime"].includes(key)) score += /20\d{2}|\d{1,2}月\d{1,2}日|\d{1,2}[:：]\d{2}/.test(value) ? 10 : -10;
  if (key === "evaluationMethod") score += /综合评分|最低评标价|最低价|性价比/.test(value) ? 10 : -10;
  if (["purchaser", "agency"].includes(key)) score += /保留|通知|程序无效|受影响/.test(value) ? -12 : 2;
  if (key === "projectNumber") score += (/[A-Za-z0-9].*[-/].*[A-Za-z0-9]/.test(value) ? 6 : 0) + (/[^A-Za-z0-9()（）_\-—/]/.test(value) ? -10 : 0);
  if (["budget", "maxPrice"].includes(key)) score += /元|万元|人民币|¥|￥/.test(value) ? 6 : -3;
  if (key === "deposit") score += /不收取|无需|元|万元/.test(value) ? 6 : 0;
  if (key === "jointBid") score += /接受|不接受|允许|不允许/.test(value) ? 8 : -6;
  if (key === "negativeDeviationRule") score += /负偏离|无效投标|废标|否决/.test(value) ? 5 : -8;
  if (key === "paymentTerms") score += /支付|付款|%|％/.test(value) ? 5 : 0;
  if (["deliveryPeriod", "warranty"].includes(key)) score += /年|月|日|天|工作日/.test(value) ? 4 : 0;
  return score;
}

function chooseFieldValue(key, modelValue, fallbackValue) {
  const model = cleanFieldValue(modelValue);
  const fallback = cleanFieldValue(fallbackValue);
  const selected = fieldValueScore(key, fallback) >= fieldValueScore(key, model) ? fallback || model : model || fallback;
  return selected && fieldValueScore(key, selected) > -4 ? selected : null;
}

function scoringCategory(title, content) {
  if (/业绩|资质|证书|人员|合同/.test(title)) return "商务";
  if (/价格|报价/.test(title)) return "价格";
  if (/服务|售后|质保|应急|供货|安装|验收/.test(title)) return "服务";
  if (/技术|参数|功能|演示/.test(title)) return "技术";
  const value = `${title}${content}`;
  return /业绩|资质|证书|人员|合同/.test(value) ? "商务" : /价格|报价/.test(value) ? "价格" : /服务|售后|质保|应急|供货|安装|验收/.test(value) ? "服务" : /技术|参数|功能|演示/.test(value) ? "技术" : "其他";
}

function trimScoringContent(value, maxLength = 1400) {
  const content = String(value || "").trim();
  const boundary = content.search(/\n\s*(?:五[、.]\s*其他|第六部分|投标文件格式|商务文件格式|附件\s*[一二三四五六七八九十])/);
  const bounded = boundary >= 0 ? content.slice(0, boundary).trim() : content;
  if (bounded.length <= maxLength) return bounded;
  const candidate = bounded.slice(0, maxLength);
  const end = Math.max(candidate.lastIndexOf("。"), candidate.lastIndexOf("；"), candidate.lastIndexOf("\n"));
  return `${candidate.slice(0, end >= maxLength * 0.65 ? end + 1 : maxLength).trim()}（内容过长，已截断，请回看招标原文）`;
}

function scoringEvidenceRequirements(content, fallback) {
  const sentences = String(content).split(/[。；\n]+/).map((item) => item.trim()).filter(Boolean);
  const requirements = sentences.filter((item) => /提供|证明|合同|证书|报告|彩页|截图|承诺函|人员|演示/.test(item)).slice(0, 5);
  return requirements.length ? requirements : [fallback];
}

export function sanitizeScoringCriteria(items) {
  return (Array.isArray(items) ? items : []).map((source, index) => {
    const content = trimScoringContent(source.content);
    const title = content.split(/[：:\n]/, 1)[0] || content;
    const rawRequirements = Array.isArray(source.evidenceRequirements) ? source.evidenceRequirements : [];
    const evidenceRequirements = rawRequirements.map((item) => trimScoringContent(item, 600)).filter(Boolean);
    return {
      ...source,
      criterionNo: `S-${String(index + 1).padStart(3, "0")}`,
      category: scoringCategory(title, content),
      content,
      maxScore: Math.max(0, Math.min(Number(source.maxScore) || 0, 100)),
      evidenceRequirements: evidenceRequirements.length ? evidenceRequirements : scoringEvidenceRequirements(content, title),
      sourceLocation: String(source.sourceLocation || "评标办法或评分表"),
    };
  }).filter((item) => item.content && item.maxScore > 0);
}

export function structuredScoringCriteria(text) {
  const lines = String(text).split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const sectionStart = lines.findIndex((line) => /评分细则[（(]?100分[）)]?/.test(line));
  if (sectionStart < 0) return [];
  const available = lines.slice(sectionStart + 1, sectionStart + 320);
  const sectionBoundary = available.findIndex((line, index) => index > 5 && /^(?:五[、.]\s*其他|第六部分|投标文件格式|商务文件格式)/.test(line));
  const section = available.slice(0, sectionBoundary >= 0 ? sectionBoundary : available.length).filter((line) => !/公开招标文件$|^\d{1,3}$/.test(line));
  const starts = [];
  let expected = 1;
  for (let index = 0; index < section.length && expected <= 80; index += 1) {
    const match = section[index].match(/^(\d{1,2})\.(.*)$/);
    if (!match || Number(match[1]) !== expected) continue;
    const headerLines = [match[2]];
    let maxScore = null;
    let headerEnd = index;
    for (let offset = 0; offset <= 4 && index + offset < section.length; offset += 1) {
      const line = offset === 0 ? match[2] : section[index + offset];
      const range = line.match(/0\s*[-—至]\s*(\d+(?:\.\d+)?)/);
      if (range) { maxScore = Number(range[1]); headerEnd = index + offset; break; }
      if (offset > 0 && !/^\d{1,2}\./.test(line)) headerLines.push(line);
    }
    if (maxScore === null) continue;
    const title = headerLines.join("").replace(/0\s*[-—至]\s*\d+(?:\.\d+)?/, "").trim();
    starts.push({ index, headerEnd, number: expected, title, maxScore });
    expected += 1;
  }
  if (starts.length < 3) return [];
  return sanitizeScoringCriteria(starts.map((start, position) => {
    const end = starts[position + 1]?.index ?? section.length;
    const detail = trimScoringContent(section.slice(start.headerEnd + 1, end).join("\n").trim());
    return {
      criterionNo: `S-${String(start.number).padStart(3, "0")}`,
      category: scoringCategory(start.title, detail),
      content: trimScoringContent(`${start.title}：${detail}`),
      maxScore: start.maxScore,
      evidenceRequirements: scoringEvidenceRequirements(detail, start.title),
      sourceLocation: "评分细则",
    };
  }));
}

function fallbackScoringCriteria(text) {
  const lines = String(text).split(/\n+/).map((line) => line.trim()).filter((line) => line.length >= 8 && line.length <= 600);
  const candidates = lines.filter((line) => /(?:得|满分|最高|总分)[^。；\n]{0,40}\d+(?:\.\d+)?\s*分|\d+(?:\.\d+)?\s*分[^。；\n]{0,40}(?:得|满分|最高)/.test(line));
  return sanitizeScoringCriteria([...new Set(candidates)].slice(0, 80).map((content, index) => {
    const scores = [...content.matchAll(/(\d+(?:\.\d+)?)\s*分/g)].map((match) => Number(match[1])).filter((value) => value > 0 && value <= 100);
    return {
      criterionNo: `S-${String(index + 1).padStart(3, "0")}`,
      category: /价格|报价/.test(content) ? "价格" : /技术|参数|方案/.test(content) ? "技术" : /服务|售后|质保/.test(content) ? "服务" : /业绩|资质|证书|人员/.test(content) ? "商务" : "其他",
      content,
      maxScore: scores.length ? Math.max(...scores) : 0,
      evidenceRequirements: [content],
      sourceLocation: "评标办法或评分表",
    };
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
  return sanitizeTenderRequirements(normalized);
}

async function parseTenderProfileAndScoring(text) {
  const fallbackInfo = fallbackProjectInfo(text);
  const structuredCriteria = structuredScoringCriteria(text);
  const stableFieldCount = Object.values(fallbackInfo).filter(Boolean).length;
  if (structuredCriteria.length >= 3 && stableFieldCount >= 4) return { projectInfo: fallbackInfo, scoringCriteria: structuredCriteria };
  const system = `你是招投标信息与评分表结构化解析器。只输出JSON，不要解释。格式：{"projectInfo":{"projectNumber":null,"purchaser":null,"agency":null,"budget":null,"maxPrice":null,"bidDeadline":null,"openingTime":null,"deposit":null,"evaluationMethod":null,"deliveryPeriod":null,"deliveryLocation":null,"paymentTerms":null,"warranty":null,"jointBid":null,"negativeDeviationRule":null},"scoringCriteria":[{"criterionNo":"S-001","category":"商务|技术|价格|服务|其他","content":"完整评分规则","maxScore":6,"evidenceRequirements":["需要提供的合同或证明"],"sourceLocation":"章节或表格位置"}]}。不得推测文件没有的信息；日期、金额、分值和单位必须保留原文；逐条提取评分表，最多80项。`;
  const prompt = `从以下招标文件提取项目关键信息和全部评标评分细则：\n\n${String(text).slice(0, 70000)}`;
  const result = await chatJson(system, prompt);
  const rawInfo = result?.projectInfo && typeof result.projectInfo === "object" ? result.projectInfo : {};
  const projectInfo = Object.fromEntries(Object.keys(projectFieldRules).map((key) => {
    const value = rawInfo[key];
    return [key, chooseFieldValue(key, value, fallbackInfo[key])];
  }));
  const rawCriteria = Array.isArray(result?.scoringCriteria) ? result.scoringCriteria : [];
  const normalized = sanitizeScoringCriteria(rawCriteria.slice(0, 80).map((item, index) => ({
    criterionNo: String(item.criterionNo || `S-${String(index + 1).padStart(3, "0")}`),
    category: ["商务", "技术", "价格", "服务", "其他"].includes(item.category) ? item.category : "其他",
    content: String(item.content || "").trim(),
    maxScore: Math.max(0, Math.min(Number(item.maxScore) || 0, 100)),
    evidenceRequirements: (Array.isArray(item.evidenceRequirements) ? item.evidenceRequirements : [item.evidenceRequirements]).filter(Boolean).map(String),
    sourceLocation: String(item.sourceLocation || "评标办法或评分表"),
  }))).filter((item) => item.content);
  const scoringCriteria = structuredCriteria.length ? structuredCriteria : normalized.length ? normalized : fallbackScoringCriteria(text);
  return {
    projectInfo,
    scoringCriteria: sanitizeScoringCriteria(scoringCriteria),
  };
}

export async function parseTenderAnalysis(text) {
  const [requirements, profile] = await Promise.all([parseTenderRequirements(text), parseTenderProfileAndScoring(text)]);
  return { requirements, projectInfo: profile.projectInfo, scoringCriteria: profile.scoringCriteria };
}

function evidenceSummary(rows) {
  return rows.map((row, index) => `证据${index + 1}：${row.content}\n来源：${row.metadata?.filename || "企业知识库"}`).join("\n\n");
}

function companyNames(value) {
  return [...new Set(String(value || "").match(companyNamePattern) || [])];
}

export function findForeignCompanyNames(value, organizationName) {
  const source = String(value || "").split(organizationName).join("");
  return companyNames(source);
}

function validEnterpriseEvidence(evidence, organizationName) {
  const conflicts = new Set();
  const valid = [];
  for (const item of evidence) {
    const foreignNames = findForeignCompanyNames(item.content, organizationName);
    if (foreignNames.length) foreignNames.forEach((name) => conflicts.add(name));
    else valid.push(item);
  }
  return { valid, conflicts: [...conflicts] };
}

export function normalizedRiskLevel(conclusion, mandatory = false, proposed = "medium", response = "", organizationName = "", riskRules = DEFAULT_RISK_RULES) {
  const rules = normalizeRiskRules(riskRules);
  const value = String(conclusion || "");
  if (organizationName && findForeignCompanyNames(response, organizationName).length) return rules.identityConflictLevel;
  if (/主体不一致/.test(value)) return rules.identityConflictLevel;
  if (/不满足|负偏离/.test(value)) return mandatory ? rules.mandatoryFailureLevel : rules.nonMandatoryFailureLevel;
  if (/证据缺失|材料缺失/.test(value)) return mandatory ? rules.mandatoryMissingLevel : rules.nonMandatoryMissingLevel;
  if (/部分满足|证据不足|待人工确认|待确认|无法确认/.test(value)) return rules.partialSatisfactionLevel;
  if (value === "满足") return "low";
  return proposed === "high" ? "high" : "medium";
}

async function judgeRequirement(requirement, evidence, organizationName, riskRules) {
  const rules = normalizeRiskRules(riskRules);
  const usable = validEnterpriseEvidence(evidence, organizationName);
  if (usable.conflicts.length && !usable.valid.length) return {
    response: `检测到企业证据主体与当前企业“${organizationName}”不一致（${usable.conflicts.join("、")}），相关资料已拒绝用于本条响应。`,
    conclusion: "证据主体不一致",
    riskLevel: rules.identityConflictLevel,
    evidence: [],
  };
  evidence = usable.valid;
  if (!evidence.length) return {
    response: "本公司知识库中未检索到能够证明满足该要求的有效资料，请补充后再响应。",
    conclusion: "证据缺失",
    riskLevel: requirement.mandatory ? rules.mandatoryMissingLevel : rules.nonMandatoryMissingLevel,
    evidence,
  };
  const system = `你是严谨的投标合规审核员。当前投标企业是“${organizationName}”。只能依据给定且主体一致的企业证据判断，不允许猜测、改写企业名称或编造。只输出JSON：{"response":"逐条应答内容","conclusion":"满足|部分满足|不满足|证据不足","riskLevel":"low|medium|high"}。数值、日期、有效期和型号必须严格比较；证据不能证明时必须写证据不足。`;
  const result = await chatJson(system, `招标要求：${requirement.content}\n是否硬性要求：${requirement.mandatory ? "是" : "否"}\n\n${evidenceSummary(evidence)}`);
  if (result?.response && result?.conclusion) return {
    response: String(result.response),
    conclusion: String(result.conclusion),
    riskLevel: normalizedRiskLevel(result.conclusion, requirement.mandatory, ["low", "medium", "high"].includes(result.riskLevel) ? result.riskLevel : "medium", result.response, organizationName, rules),
    evidence,
  };
  return {
    response: `我司响应：依据企业知识库资料，可提供与本条要求相关的能力及证明材料。${evidence[0].content.slice(0, 180)}`,
    conclusion: "待人工确认",
    riskLevel: rules.partialSatisfactionLevel,
    evidence,
  };
}

export async function buildResponseMatrix({ organizationId, organizationName, requirements, industry, riskRules, onProgress }) {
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
      const judgment = await judgeRequirement(requirement, evidence, organizationName, riskRules);
      return { requirement, ...judgment, evidence: judgment.evidence ?? evidence };
    }));
    matrix.push(...rows);
    onProgress?.({ completed: matrix.length, total: requirements.length });
  }
  return matrix;
}

async function judgeScoringCriterion(criterion, evidence, organizationName) {
  const maxScore = Number(criterion.maxScore) || 0;
  const usable = validEnterpriseEvidence(evidence, organizationName);
  evidence = usable.valid;
  if (usable.conflicts.length && !evidence.length) return { estimatedScore: 0, conclusion: "材料主体不一致", gap: `检索到的资料属于${usable.conflicts.join("、")}，不能证明当前企业“${organizationName}”具备该能力。`, evidence: [] };
  if (!evidence.length) return { estimatedScore: 0, conclusion: "材料缺失", gap: "企业知识库中未找到可证明该评分项的有效材料。" };
  const system = `你是保守的招投标评分审核员。当前投标企业是“${organizationName}”。只能依据主体一致的企业证据估分，不允许猜测。只输出JSON：{"estimatedScore":0,"conclusion":"预计满分|预计部分得分|预计不得分|待人工确认","gap":"缺失或待补充材料"}。estimatedScore必须在0到该项满分之间；数量、年限、金额、证书和有效期必须严格满足评分规则才能计分；证据语义相关但不能证明时计0分。`;
  const result = await chatJson(system, `评分规则：${criterion.content}\n该项满分：${maxScore}\n要求材料：${criterion.evidenceRequirements.join("；") || "未明确"}\n\n${evidenceSummary(evidence)}`);
  const estimatedScore = Math.max(0, Math.min(Number(result?.estimatedScore) || 0, maxScore));
  return {
    estimatedScore,
    conclusion: String(result?.conclusion || (estimatedScore >= maxScore && maxScore > 0 ? "预计满分" : estimatedScore > 0 ? "预计部分得分" : "待人工确认")),
    gap: String(result?.gap || "请人工核对评分规则与证明材料。"),
    evidence,
  };
}

export async function buildScoreAssessments({ organizationId, organizationName, criteria, industry, onProgress }) {
  const assessments = [];
  const batchSize = 4;
  for (let start = 0; start < criteria.length; start += batchSize) {
    const batch = criteria.slice(start, start + batchSize);
    const rows = await Promise.all(batch.map(async (criterion) => {
      const evidence = await hybridSearch({
        organizationId,
        query: `${criterion.content}\n${criterion.evidenceRequirements.join("；")}`,
        filters: { industry, category: criterion.category === "技术" ? undefined : criterion.category === "服务" ? "交付" : criterion.category === "价格" ? "报价" : criterion.category === "商务" ? "商务" : undefined },
        topK: 8,
      });
      const judgment = await judgeScoringCriterion(criterion, evidence, organizationName);
      return { criterion, ...judgment, evidence: judgment.evidence ?? evidence };
    }));
    assessments.push(...rows);
    onProgress?.({ completed: assessments.length, total: criteria.length });
  }
  return assessments;
}

export async function generateModules(project, matrix, { organizationName }) {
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
    const system = `你是企业投标文件编制专家。当前投标企业是“${organizationName}”。只使用输入的逐条响应内容，禁止添加不存在的资质、业绩、参数和承诺，禁止使用其他企业名称替代当前企业。输出正式中文标书正文，保留条款编号和风险提示。`;
    const generated = await chatJson(system, `当前企业：${organizationName}\n项目：${project.name}\n生成模块：${moduleName}\n\n${compact}`);
    modules[moduleName] = typeof generated?.content === "string" ? generated.content : compact;
  }
  return modules;
}
