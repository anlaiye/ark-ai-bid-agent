"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type View = "overview" | "knowledge" | "projects" | "settings" | "parse" | "score" | "generate" | "risk" | "help";
type ExpiryState = "none" | "valid" | "expiring_soon" | "expired";
type DocumentItem = { id?: string; name: string; type: string; meta: string; status: string; sourceType?: string; createdAt?: string; validUntil?: string | null; expiryState?: ExpiryState };
type KnowledgeDocument = { id: string; filename: string; category: string; industry?: string | null; productType?: string | null; validUntil?: string | null; expiryState?: ExpiryState; status: string; sourceType: string; chunkCount: number; createdAt?: string };
type KnowledgeSummary = { total: number; available: number; quarantined: number; expired: number; expiringSoon: number; expiryWarningDays: number; chunks: number; categories: Record<string, number> };
type ChunkItem = { id: string; chunkIndex: number; content: string; chunkType: string; metadata: Record<string, unknown> };
type ParsedRequirement = { id?: string; requirementNo: string; category: string; content: string; mandatory: boolean; sourceLocation: string };
type ProjectInfo = Record<string, string | null | undefined>;
type ParsedProject = { id: string; name: string; industry?: string | null; filename?: string; status: string; requirementCount: number; requirements: ParsedRequirement[]; projectInfo?: ProjectInfo };
type ProjectListItem = { id: string; name: string; industry?: string | null; filename: string; status: string; createdAt: string; updatedAt: string; requirementCount: number; matrixCount: number; moduleCount: number; riskHigh: number; riskMedium: number; riskLow: number; scoringCount?: number; maxScore?: number; estimatedScore?: number };
type EvidenceItem = { content: string; route?: string; score?: number; metadata?: { filename?: string } };
type MatrixRow = { requirementId: string; response: string; conclusion: string; riskLevel: "high" | "medium" | "low"; evidence: EvidenceItem[]; identityConflicts?: string[] };
type ScoringCriterion = { id?: string; criterionNo: string; category: string; content: string; maxScore: number; evidenceRequirements: string[]; sourceLocation: string; estimatedScore?: number | null; conclusion?: string | null; gap?: string | null; evidence?: EvidenceItem[] | null };
type ScoreSummary = { maxScore: number; estimatedScore: number; gapScore: number; assessedCount: number };
type GenerationResult = { versionNo?: number | null; riskSummary: { high: number; medium: number; low: number }; scoreSummary?: ScoreSummary; downloads: { excel: string; docx: string }; modules: Record<string, string> };
type GenerationVersion = { id: string; versionNo: number; riskSummary: GenerationResult["riskSummary"]; scoreSummary: ScoreSummary; createdAt: string };
type RiskLevel = "low" | "medium" | "high";
type RiskRules = { expiryWarningDays: number; identityConflictLevel: RiskLevel; mandatoryMissingLevel: RiskLevel; nonMandatoryMissingLevel: RiskLevel; mandatoryFailureLevel: RiskLevel; nonMandatoryFailureLevel: RiskLevel; partialSatisfactionLevel: RiskLevel };
type UploadMetadata = { category: string; industry: string; productType: string; validUntil: string };

const LOCAL_RAG_API = process.env.NEXT_PUBLIC_RAG_API_URL || "/api/rag";
const CURRENT_ORGANIZATION_NAME = process.env.NEXT_PUBLIC_ORGANIZATION_NAME || "示例企业有限公司";
const EMPTY_KNOWLEDGE_SUMMARY: KnowledgeSummary = { total: 0, available: 0, quarantined: 0, expired: 0, expiringSoon: 0, expiryWarningDays: 90, chunks: 0, categories: {} };
const DEFAULT_RISK_RULES: RiskRules = { expiryWarningDays: 90, identityConflictLevel: "high", mandatoryMissingLevel: "high", nonMandatoryMissingLevel: "medium", mandatoryFailureLevel: "high", nonMandatoryFailureLevel: "medium", partialSatisfactionLevel: "medium" };
const COMPANY_NAME_PATTERN = /[\u4e00-\u9fffA-Za-z0-9（）()·]{2,40}(?:股份有限公司|有限责任公司|有限公司)/g;

function foreignCompanyNames(value: string) {
  const source = value.split(CURRENT_ORGANIZATION_NAME).join("");
  return [...new Set(source.match(COMPANY_NAME_PATTERN) || [])];
}

function identityConflicts(result: GenerationResult | null, matrix: MatrixRow[]) {
  const values = [...matrix.map((row) => row.response), ...Object.values(result?.modules || {})];
  return [...new Set(values.flatMap(foreignCompanyNames))];
}

const navItems: { id: View; code: string; label: string }[] = [
  { id: "overview", code: "01", label: "工作台" },
  { id: "projects", code: "02", label: "投标项目" },
  { id: "knowledge", code: "03", label: "企业知识库" },
  { id: "settings", code: "04", label: "系统设置" },
];

const projectViews: View[] = ["parse", "score", "generate", "risk"];

const titleMap: Record<View, string> = {
  overview: "工作台总览",
  knowledge: "企业知识库",
  projects: "投标项目",
  settings: "系统设置",
  parse: "招标文件解析",
  score: "评标评分对标",
  generate: "标书生成中心",
  risk: "废标风险检测",
  help: "使用帮助",
};

function projectStatus(status: string) {
  return ({ parsed: "已解析", generating: "生成中", review: "待终审" } as Record<string, string>)[status] || status;
}

function shortDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function DashboardClient({ displayName }: { displayName: string }) {
  const [view, setView] = useState<View>("overview");
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [knowledgeSummary, setKnowledgeSummary] = useState<KnowledgeSummary>(EMPTY_KNOWLEDGE_SUMMARY);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [toast, setToast] = useState("");
  const [projectName, setProjectName] = useState("");
  const [industry, setIndustry] = useState("高校食堂");
  const [engineOnline, setEngineOnline] = useState(false);
  const [engineModels, setEngineModels] = useState<string[]>([]);
  const [tenderFile, setTenderFile] = useState<File | null>(null);
  const [parsedProject, setParsedProject] = useState<ParsedProject | null>(null);
  const [matrix, setMatrix] = useState<MatrixRow[]>([]);
  const [scoringCriteria, setScoringCriteria] = useState<ScoringCriterion[]>([]);
  const [scoreSummary, setScoreSummary] = useState<ScoreSummary>({ maxScore: 0, estimatedScore: 0, gapScore: 0, assessedCount: 0 });
  const [generationResult, setGenerationResult] = useState<GenerationResult | null>(null);
  const [generationPreview, setGenerationPreview] = useState<GenerationResult | null>(null);
  const [generationVersions, setGenerationVersions] = useState<GenerationVersion[]>([]);
  const [riskRules, setRiskRules] = useState<RiskRules>(DEFAULT_RISK_RULES);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [generationBusy, setGenerationBusy] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [selectedDocument, setSelectedDocument] = useState<DocumentItem | null>(null);
  const [chunks, setChunks] = useState<ChunkItem[]>([]);
  const [chunkTotal, setChunkTotal] = useState(0);
  const [chunkPage, setChunkPage] = useState(1);
  const [chunkQuery, setChunkQuery] = useState("");
  const [chunkLoading, setChunkLoading] = useState(false);

  const initials = useMemo(() => displayName.slice(0, 1).toUpperCase(), [displayName]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 3600);
  }

  const mapKnowledge = useCallback((document: KnowledgeDocument): DocumentItem => {
    const isolated = document.sourceType === "tender" || document.status === "quarantined";
    const expired = document.expiryState === "expired";
    const expiringSoon = document.expiryState === "expiring_soon";
    return {
      id: document.id,
      name: document.filename,
      type: document.filename.split(".").pop()?.toUpperCase().slice(0, 3) ?? "FILE",
      meta: `${isolated ? "招标资料（已隔离）" : document.category || "待分类"}${document.industry ? ` · ${document.industry}` : ""} · ${document.chunkCount} 个知识切片${document.validUntil ? ` · 有效期至 ${String(document.validUntil).slice(0, 10)}` : ""}${document.createdAt ? ` · 上传于 ${shortDate(document.createdAt)}` : ""}`,
      status: isolated ? "已隔离" : expired ? "已过期" : expiringSoon ? "即将到期" : document.status === "ready" ? "已入库" : document.status,
      sourceType: document.sourceType,
      createdAt: document.createdAt,
      validUntil: document.validUntil,
      expiryState: document.expiryState,
    };
  }, []);

  const loadKnowledge = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge`, { signal });
    if (!response.ok) throw new Error("知识库加载失败");
    const payload = await response.json();
    setDocuments((payload.documents || []).map(mapKnowledge));
    setKnowledgeSummary(payload.summary || EMPTY_KNOWLEDGE_SUMMARY);
  }, [mapKnowledge]);

  const loadProjects = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`${LOCAL_RAG_API}/v1/projects`, { signal });
    if (!response.ok) throw new Error("项目列表加载失败");
    const payload = await response.json();
    const rows = payload.projects || [];
    setProjects(rows);
    return rows as ProjectListItem[];
  }, []);

  const loadRiskRules = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`${LOCAL_RAG_API}/v1/settings/risk-rules`, { signal });
    if (!response.ok) throw new Error("风险规则加载失败");
    const payload = await response.json();
    setRiskRules({ ...DEFAULT_RISK_RULES, ...(payload.riskRules || {}) });
  }, []);

  const applyProjectDetail = useCallback((payload: { project: ParsedProject; requirements: ParsedRequirement[]; matrix?: MatrixRow[]; scoringCriteria?: ScoringCriterion[]; scoreSummary?: ScoreSummary; modules?: Record<string, string>; riskSummary?: GenerationResult["riskSummary"]; downloads?: GenerationResult["downloads"] | null; versionNo?: number | null; versions?: GenerationVersion[] }) => {
    setParsedProject({ ...payload.project, requirementCount: payload.requirements?.length || payload.project.requirementCount || 0, requirements: payload.requirements || [] });
    setMatrix(payload.matrix || []);
    setScoringCriteria(payload.scoringCriteria || []);
    setScoreSummary(payload.scoreSummary || { maxScore: 0, estimatedScore: 0, gapScore: 0, assessedCount: 0 });
    if (payload.downloads && payload.modules && Object.keys(payload.modules).length) {
      setGenerationResult({ versionNo: payload.versionNo, downloads: payload.downloads, modules: payload.modules, riskSummary: payload.riskSummary || { high: 0, medium: 0, low: 0 }, scoreSummary: payload.scoreSummary });
    } else {
      setGenerationResult(null);
    }
    setGenerationPreview(null);
    setGenerationVersions(payload.versions || []);
  }, []);

  async function loadProject(id: string, targetView?: View) {
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/projects/${id}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "项目加载失败");
      applyProjectDetail(payload);
      if (targetView) setView(targetView);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "项目加载失败");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const healthTask = (async () => {
        const healthResponse = await fetch(`${LOCAL_RAG_API}/health`, { signal: controller.signal });
        if (!healthResponse.ok) throw new Error("本地引擎不可用");
        const health = await healthResponse.json();
        return health;
      })();

      const [healthResult, , projectsResult] = await Promise.allSettled([
        healthTask,
        loadKnowledge(controller.signal),
        loadProjects(controller.signal),
        loadRiskRules(controller.signal),
      ]);

      if (controller.signal.aborted) return;
      if (healthResult.status === "fulfilled") {
        setEngineOnline(healthResult.value.status === "ok");
        setEngineModels(healthResult.value.ollama?.models || []);
      } else {
        setEngineOnline(false);
        setEngineModels([]);
      }

      if (projectsResult.status === "fulfilled") {
        const projectRows = projectsResult.value;
        if (projectRows[0]) {
          try {
            const detailResponse = await fetch(`${LOCAL_RAG_API}/v1/projects/${projectRows[0].id}`, { signal: controller.signal });
            if (detailResponse.ok) applyProjectDetail(await detailResponse.json());
          } catch (error) {
            if ((error as Error).name === "AbortError") return;
          }
        }
      }
    })();
    return () => controller.abort();
  }, [applyProjectDetail, loadKnowledge, loadProjects, loadRiskRules]);

  function navigate(nextView: View) {
    if (["parse", "score", "generate", "risk"].includes(nextView) && !parsedProject) {
      showToast("请先从项目列表选择一个项目");
      setView("projects");
      return;
    }
    if (nextView === "risk" && !generationResult) {
      showToast("当前项目尚未生成标书，请先开始编制");
      setView("generate");
      return;
    }
    setView(nextView);
  }

  async function handleFiles(files: FileList | null, metadata: UploadMetadata) {
    if (!files?.length || !engineOnline) {
      if (!engineOnline) showToast("请先启动 AI 服务");
      return;
    }
    const selectedFiles = Array.from(files);
    setDocuments((current) => [...selectedFiles.map((file) => ({ id: `pending-${file.name}-${file.lastModified}`, name: file.name, type: file.name.split(".").pop()?.toUpperCase().slice(0, 3) ?? "FILE", meta: `正在解析 · ${(file.size / 1024 / 1024).toFixed(1)} MB`, status: "处理中" })), ...current]);
    for (const file of selectedFiles) {
      const pendingId = `pending-${file.name}-${file.lastModified}`;
      const form = new FormData();
      form.append("category", metadata.category);
      form.append("industry", metadata.industry);
      if (metadata.productType.trim()) form.append("productType", metadata.productType.trim());
      if (metadata.validUntil) form.append("validUntil", metadata.validUntil);
      form.append("file", file);
      try {
        const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge/upload`, { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "上传失败");
        setDocuments((current) => current.map((document) => document.id === pendingId ? mapKnowledge({ ...payload.document, ...metadata }) : document));
        await loadKnowledge();
        showToast(payload.warning || `${file.name} 已完成解析并入库`);
      } catch (error) {
        setDocuments((current) => current.map((document) => document.id === pendingId ? { ...document, status: "处理失败" } : document));
        showToast(error instanceof Error ? error.message : "上传失败");
      }
    }
  }

  async function loadChunks(document: DocumentItem, page = 1, query = "") {
    if (!document.id || document.id.startsWith("pending-")) return showToast("该文件尚未完成入库");
    setSelectedDocument(document);
    setChunkLoading(true);
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge/${document.id}/chunks?page=${page}&pageSize=12&q=${encodeURIComponent(query)}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "读取切片失败");
      setChunks(payload.chunks || []);
      setChunkTotal(payload.total || 0);
      setChunkPage(payload.page || page);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "读取切片失败");
    } finally {
      setChunkLoading(false);
    }
  }

  async function removeKnowledgeDocument() {
    if (!selectedDocument?.id) return;
    if (!window.confirm(`确定将“${selectedDocument.name}”移出知识库吗？对应切片也会一并删除，此操作不可撤销。`)) return;
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge/${selectedDocument.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("删除失败");
      setSelectedDocument(null);
      setChunks([]);
      await loadKnowledge();
      showToast("文件及其知识切片已移出知识库");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "删除失败");
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!engineOnline) return showToast("AI 服务未启动");
    if (!tenderFile) return showToast("请选择招标文件后再创建项目");
    setProjectBusy(true);
    try {
      const form = new FormData();
      form.append("name", projectName);
      form.append("industry", industry);
      form.append("file", tenderFile);
      showToast("正在解析招标文件，完成后将自动进入解析结果");
      const response = await fetch(`${LOCAL_RAG_API}/v1/projects`, { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "解析失败");
      applyProjectDetail({ project: payload.project, requirements: payload.requirements || [], scoringCriteria: payload.scoringCriteria || [] });
      await loadProjects();
      setTenderFile(null);
      setProjectName("");
      setView("parse");
      showToast(`解析完成，共识别 ${payload.project.requirementCount} 条要求`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "项目创建失败");
    } finally {
      setProjectBusy(false);
    }
  }

  async function generateBid() {
    if (!parsedProject) return navigate("projects");
    setGenerationBusy(true);
    setProjects((current) => current.map((project) => project.id === parsedProject.id ? { ...project, status: "generating" } : project));
    showToast("本地模型正在逐条检索企业证据并生成标书，请耐心等待");
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/projects/${parsedProject.id}/generate`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "生成失败");
      await loadProject(parsedProject.id);
      await loadProjects();
      setView(scoringCriteria.length ? "score" : "risk");
      showToast(`生成完成：预计 ${payload.scoreSummary?.estimatedScore || 0}/${payload.scoreSummary?.maxScore || 0} 分，${payload.riskSummary.high} 项高风险`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "生成失败");
    } finally {
      setGenerationBusy(false);
    }
  }

  async function reanalyzeProject() {
    if (!parsedProject) return;
    setProjectBusy(true);
    showToast("正在重新抽取项目关键信息和评分表");
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/projects/${parsedProject.id}/reanalyze`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "重新分析失败");
      await loadProject(parsedProject.id, "parse");
      await loadProjects();
      showToast(`重新分析完成：识别 ${payload.scoringCount} 个评分项，评分表合计 ${payload.maxScore} 分`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "重新分析失败");
    } finally {
      setProjectBusy(false);
    }
  }

  async function saveRiskRules(nextRules: RiskRules) {
    setSettingsBusy(true);
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/settings/risk-rules`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextRules),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "保存失败");
      setRiskRules({ ...DEFAULT_RISK_RULES, ...payload.riskRules });
      await Promise.all([loadKnowledge(), loadProjects()]);
      if (parsedProject) await loadProject(parsedProject.id);
      showToast("风险规则已保存，现有项目风险等级已重新计算");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "风险规则保存失败");
    } finally {
      setSettingsBusy(false);
    }
  }

  async function loadGenerationVersion(versionNo: number) {
    if (!parsedProject) return;
    if (versionNo === generationResult?.versionNo) {
      setGenerationPreview(null);
      return;
    }
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/projects/${parsedProject.id}/versions/${versionNo}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "历史版本读取失败");
      setGenerationPreview({
        versionNo: payload.version?.versionNo || versionNo,
        modules: payload.modules || {},
        downloads: payload.downloads,
        riskSummary: payload.riskSummary || { high: 0, medium: 0, low: 0 },
        scoreSummary: payload.scoreSummary,
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : "历史版本读取失败");
    }
  }

  return <main className="app-shell">
    <aside className="app-sidebar">
      <Link className="brand" href="/"><span className="brand-mark">方</span><span>方舟 AI</span></Link>
      <div className="company-switcher"><small>当前企业</small><b>{CURRENT_ORGANIZATION_NAME}</b></div>
      <nav className="side-nav" aria-label="后台导航">{navItems.map((item) => <button key={item.id} className={view === item.id || (item.id === "projects" && projectViews.includes(view)) ? "active" : ""} onClick={() => navigate(item.id)}><span>{item.code}</span><span>{item.label}</span></button>)}</nav>
      <div className="sidebar-bottom"><button className={view === "help" ? "sidebar-help active" : "sidebar-help"} onClick={() => navigate("help")}><span>?</span><b>使用帮助</b></button><div className="private-status"><b>企业私有化环境</b><span>招标资料与企业证据已隔离</span></div></div>
    </aside>
    <section className="app-main">
      <header className="app-topbar"><h1>{projectViews.includes(view) ? "项目工作区" : titleMap[view]}</h1><div className="topbar-actions"><button className={view === "help" ? "topbar-help active" : "topbar-help"} type="button" onClick={() => navigate("help")}>? 使用帮助</button><button aria-label="暂无通知" disabled>●</button><span className={engineOnline ? "badge" : "badge amber"} title={engineModels.join("、")}>{engineOnline ? "AI 服务正常" : "AI 服务未启动"}</span><div className="user-chip"><div className="avatar">{initials}</div><span>{displayName}</span></div></div></header>
      <div className="app-content">
        {projectViews.includes(view) && parsedProject && <ProjectWorkspaceHeader project={parsedProject} view={view} matrix={matrix} scoreSummary={scoreSummary} generated={Boolean(generationResult)} onNavigate={navigate} />}
        {view === "overview" && <Overview projects={projects} knowledge={knowledgeSummary} engineOnline={engineOnline} onNavigate={navigate} onOpenProject={(id) => void loadProject(id, "parse")} />}
        {view === "knowledge" && <Knowledge documents={documents} summary={knowledgeSummary} onFiles={handleFiles} onOpenDocument={(document) => { setChunkQuery(""); void loadChunks(document); }} />}
        {view === "settings" && <Settings rules={riskRules} busy={settingsBusy} onChange={setRiskRules} onSave={() => void saveRiskRules(riskRules)} />}
        {view === "projects" && <Projects projects={projects} projectName={projectName} setProjectName={setProjectName} industry={industry} setIndustry={setIndustry} tenderFile={tenderFile} onTenderFile={(file) => { setTenderFile(file); if (file && !projectName.trim()) setProjectName(file.name.replace(/\.[^.]+$/, "").replace(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}-/i, "")); }} engineOnline={engineOnline} busy={projectBusy} onCreate={createProject} onOpen={(id) => void loadProject(id, "parse")} />}
        {view === "parse" && <Parse project={parsedProject} matrix={matrix} scoringCriteria={scoringCriteria} reanalyzing={projectBusy} onReanalyze={() => void reanalyzeProject()} onNavigate={navigate} />}
        {view === "score" && <Score project={parsedProject} criteria={scoringCriteria} summary={scoreSummary} generated={Boolean(generationResult)} onNavigate={navigate} />}
        {view === "generate" && <><GenerationVersionBar result={generationPreview || generationResult} versions={generationVersions} latestVersionNo={generationResult?.versionNo || null} onVersion={(versionNo) => void loadGenerationVersion(versionNo)} /><Generate project={parsedProject} result={generationPreview || generationResult} busy={generationBusy} onGenerate={() => void generateBid()} onNavigate={navigate} /></>}
        {view === "risk" && <Risk project={parsedProject} result={generationResult} matrix={matrix} onToast={showToast} onNavigate={navigate} />}
        {view === "help" && <Help engineOnline={engineOnline} onNavigate={navigate} />}
      </div>
    </section>
    {selectedDocument && <ChunkViewer document={selectedDocument} chunks={chunks} total={chunkTotal} page={chunkPage} query={chunkQuery} loading={chunkLoading} onQueryChange={setChunkQuery} onSearch={() => void loadChunks(selectedDocument, 1, chunkQuery)} onPage={(page) => void loadChunks(selectedDocument, page, chunkQuery)} onClose={() => setSelectedDocument(null)} onDelete={() => void removeKnowledgeDocument()} />}
    {toast && <div className="toast" role="status">{toast}</div>}
  </main>;
}

function ProjectWorkspaceHeader({ project, view, matrix, scoreSummary, generated, onNavigate }: { project: ParsedProject; view: View; matrix: MatrixRow[]; scoreSummary: ScoreSummary; generated: boolean; onNavigate: (view: View) => void }) {
  const steps: { id: View; label: string; hint: string; done: boolean }[] = [
    { id: "parse", label: "招标解析", hint: `${project.requirementCount} 条要求`, done: project.requirementCount > 0 },
    { id: "score", label: "评分对标", hint: scoreSummary.assessedCount ? `预计 ${scoreSummary.estimatedScore}/${scoreSummary.maxScore} 分` : "待证据估分", done: scoreSummary.assessedCount > 0 },
    { id: "generate", label: "标书编制", hint: generated ? "四类初稿已生成" : "等待生成", done: generated },
    { id: "risk", label: "人工终审", hint: generated ? `${matrix.filter((row) => row.riskLevel === "high").length} 项高风险` : "等待生成", done: generated && matrix.length > 0 && matrix.every((row) => row.riskLevel === "low" && row.conclusion === "满足") },
  ];
  const currentIndex = Math.max(steps.findIndex((step) => step.id === view), 0);
  const completedCount = steps.filter((step) => step.done).length;
  return <section className="project-workspace-header">
    <div className="project-workspace-top"><button className="project-back" onClick={() => onNavigate("projects")}>← 返回项目列表</button><div className="project-workspace-title"><div><span className="section-kicker">ACTIVE PROJECT</span><h2>{project.name}</h2><p>{project.filename} · {project.industry || "未分类"}</p></div><div className="project-facts"><span><small>投标截止</small><b>{project.projectInfo?.bidDeadline || "待确认"}</b></span><span><small>项目进度</small><b>已完成 {completedCount} / {steps.length} 步</b></span><span><small>当前查看</small><b>{steps[currentIndex].label}</b></span></div></div></div>
    <nav className="project-stepper" aria-label="项目处理流程">{steps.map((step, index) => <button key={step.id} className={`${view === step.id ? "active" : ""} ${step.done ? "done" : ""}`} onClick={() => onNavigate(step.id)}><span className="step-number">{step.done ? "✓" : index + 1}</span><span><b>{step.label}</b><small>{step.hint}</small></span></button>)}</nav>
  </section>;
}

function Overview({ projects, knowledge, engineOnline, onNavigate, onOpenProject }: { projects: ProjectListItem[]; knowledge: KnowledgeSummary; engineOnline: boolean; onNavigate: (view: View) => void; onOpenProject: (id: string) => void }) {
  const highRisks = projects.reduce((total, project) => total + Number(project.riskHigh || 0), 0);
  const generated = projects.filter((project) => project.moduleCount > 0);
  const setupItems = [
    { label: "启动企业 AI 服务", done: engineOnline, action: "查看帮助", view: "help" as View },
    { label: "上传企业资质和案例", done: knowledge.available > 0, action: "整理企业资料", view: "knowledge" as View },
    { label: "创建第一个投标项目", done: projects.length > 0, action: "创建投标项目", view: "projects" as View },
  ];
  const setupComplete = setupItems.every((item) => item.done);
  const todoProjects = projects.filter((project) => project.status === "parsed" || project.riskHigh > 0 || project.status === "review").slice(0, 5);
  return <>
    <div className="page-heading"><div><h2>投标工作台</h2><p>查看待办项目、风险事项和最近处理进度。</p></div><button className="button button-primary" onClick={() => onNavigate("projects")}>＋ 新建投标项目</button></div>
    {!setupComplete && <section className="onboarding-card"><div><span className="section-kicker">GETTING STARTED</span><h3>完成初始化，开始第一份智能标书</h3><p>只需要准备一次企业资料，后续项目可以持续复用。</p></div><div className="onboarding-steps">{setupItems.map((item, index) => <button key={item.label} className={item.done ? "done" : ""} onClick={() => !item.done && onNavigate(item.view)}><span>{item.done ? "✓" : index + 1}</span><div><b>{item.label}</b><small>{item.done ? "已完成" : item.action}</small></div></button>)}</div></section>}
    <div className="metric-grid">
      <div className="metric-card"><small>投标项目</small><div className="metric-value">{projects.length}</div><span>{projects.filter((project) => project.status === "parsed").length} 个等待编制</span></div>
      <div className="metric-card"><small>企业资料</small><div className="metric-value">{knowledge.available}</div><span>{knowledge.chunks} 个可检索片段</span></div>
      <div className="metric-card"><small>待人工终审</small><div className="metric-value">{generated.length}</div><span>标书初稿已生成</span></div>
      <div className="metric-card"><small>风险待办</small><div className="metric-value">{highRisks}</div><span className={highRisks ? "warn" : ""}>{highRisks ? "需要优先处理" : "当前无高风险"}</span></div>
    </div>
    {(knowledge.expired > 0 || knowledge.expiringSoon > 0) && <button className="expiry-banner expiry-banner-button" type="button" onClick={() => onNavigate("knowledge")}><div><b>企业资质需要维护</b><p>{knowledge.expired} 份已过期，{knowledge.expiringSoon} 份将在 {knowledge.expiryWarningDays} 天内到期。点击查看并更新资料。</p></div><span>去处理 →</span></button>}
    <div className="dashboard-grid">
      <section className="panel"><div className="panel-head"><h3>最近项目</h3><button onClick={() => onNavigate("projects")}>查看全部 →</button></div>{projects.length ? projects.slice(0, 3).map((project) => <div className="project-card compact" key={project.id}><div className="project-meta"><div><h4>{project.name}</h4><p>{project.filename} · 更新于 {shortDate(project.updatedAt)}</p></div><span className={project.riskHigh ? "badge red" : project.status === "parsed" ? "badge amber" : "badge"}>{projectStatus(project.status)}</span></div><div className="project-card-footer"><span>{project.requirementCount} 条要求 · {project.matrixCount} 条已校验</span><button className="doc-action" onClick={() => onOpenProject(project.id)}>继续处理</button></div></div>) : <div className="empty-state">还没有项目，请先上传招标文件。</div>}</section>
      <aside className="panel"><div className="panel-head"><h3>我的待办</h3><span className="badge amber">{todoProjects.length} 项</span></div><div className="risk-list">{todoProjects.length ? todoProjects.map((project) => <button className="todo-item" key={project.id} onClick={() => onOpenProject(project.id)}><span className={`risk-dot ${project.riskHigh ? "high" : ""}`} /><div><b>{project.name}</b><small>{project.riskHigh ? `${project.riskHigh} 项高风险需要处理` : project.status === "parsed" ? "等待生成标书初稿" : "等待人工终审"}</small></div><span>处理 →</span></button>) : <div className="empty-state">当前没有待办项目</div>}</div></aside>
    </div>
    <section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>项目进度</h3></div>{projects.length ? <table className="activity-table"><thead><tr><th>项目名称</th><th>要求</th><th>预计得分</th><th>风险</th><th>更新时间</th><th>状态</th></tr></thead><tbody>{projects.slice(0, 8).map((project) => <tr key={project.id}><td>{project.name}</td><td>{project.requirementCount}</td><td>{project.maxScore ? `${project.estimatedScore || 0}/${project.maxScore}` : "待分析"}</td><td>{project.riskHigh} 高 / {project.riskMedium} 中</td><td>{shortDate(project.updatedAt)}</td><td><span className={project.riskHigh ? "badge red" : "badge"}>{projectStatus(project.status)}</span></td></tr>)}</tbody></table> : <div className="empty-state">暂无项目记录</div>}</section>
  </>;
}

function Knowledge({ documents, summary, onFiles, onOpenDocument }: { documents: DocumentItem[]; summary: KnowledgeSummary; onFiles: (files: FileList | null, metadata: UploadMetadata) => void; onOpenDocument: (document: DocumentItem) => void }) {
  const [metadata, setMetadata] = useState<UploadMetadata>({ category: "资质", industry: "高校食堂", productType: "", validUntil: "" });
  const categories = Object.entries(summary.categories || {});
  const hasExpiryRisk = summary.expired > 0 || summary.expiringSoon > 0;
  return <>
    <div className="page-heading"><div><h2>企业知识资产</h2><p>只有已入库、未隔离且在有效期内的企业资料参与证据检索。</p></div><span className="badge">{summary.available} 份可用证据</span></div>
    {hasExpiryRisk && <div className="expiry-banner"><div><b>资质有效期提醒</b><p>{summary.expired} 份资料已过期，{summary.expiringSoon} 份将在 {summary.expiryWarningDays} 天内到期。已过期资料不会参与生成。</p></div><span className={summary.expired ? "badge red" : "badge amber"}>{summary.expired ? "存在失效资料" : "需要准备更新"}</span></div>}
    <div className="workspace-grid"><section className="panel"><div className="panel-head"><h3>资料上传与入库</h3><span className="badge">{summary.total} 份文档 · {summary.chunks} 个切片</span></div>
      <div className="knowledge-upload-meta">
        <div className="form-field"><label htmlFor="knowledge-category">资料类型</label><select id="knowledge-category" value={metadata.category} onChange={(event) => setMetadata((value) => ({ ...value, category: event.target.value }))}><option>资质</option><option>案例</option><option>技术</option><option>商务</option><option>综合</option></select></div>
        <div className="form-field"><label htmlFor="knowledge-industry">适用行业</label><select id="knowledge-industry" value={metadata.industry} onChange={(event) => setMetadata((value) => ({ ...value, industry: event.target.value }))}><option>高校食堂</option><option>园区后勤</option><option>智慧食安</option><option>弱电集成</option><option>通用</option></select></div>
        <div className="form-field"><label htmlFor="knowledge-product">产品/业务类型</label><input id="knowledge-product" value={metadata.productType} placeholder="例如：明厨亮灶" onChange={(event) => setMetadata((value) => ({ ...value, productType: event.target.value }))} /></div>
        <div className="form-field"><label htmlFor="knowledge-expiry">有效期（可选）</label><input id="knowledge-expiry" type="date" value={metadata.validUntil} onChange={(event) => setMetadata((value) => ({ ...value, validUntil: event.target.value }))} /><small className="form-help">合同、方案等长期资料可留空</small></div>
      </div>
      <label className="dropzone"><div><strong>拖拽企业资料到这里，或点击选择文件</strong><p>上传前先确认上方分类与有效期；疑似招标文件会自动隔离。</p><input type="file" multiple accept=".pdf,.docx,.xlsx,.csv,.txt" onChange={(event) => onFiles(event.target.files, metadata)} /></div></label>
      <div className="callout" style={{ marginTop: 12 }}><h4>证据隔离与有效期校验已启用</h4><p>招标文件不会参与企业能力判断；过期证书会自动停用并标红。</p></div>
      <div className="doc-list">{documents.length ? documents.map((document, index) => { const stateClass = document.status === "已过期" ? "badge red" : document.status === "已隔离" || document.status === "即将到期" ? "badge amber" : "badge"; return <div className="doc-row" key={document.id || `${document.name}-${index}`}><div className="doc-icon">{document.type}</div><div><b>{document.name}</b><small>{document.meta}</small></div><span className={stateClass}>{document.status}</span><button className="doc-action" type="button" onClick={() => onOpenDocument(document)}>查看切片</button></div>; }) : <div className="empty-state">尚未上传企业资料</div>}</div>
    </section><aside><div className="callout"><h4>知识库真实状态</h4><p>{summary.available} 份可用，{summary.expired} 份过期，{summary.expiringSoon} 份即将到期，{summary.quarantined} 份招标资料已隔离。</p></div><div className="panel" style={{ marginTop: 14 }}><div className="panel-head"><h3>资料分类</h3></div><div className="risk-list">{categories.length ? categories.map(([category, count]) => <div className="risk-item" key={category}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{category}</b><small>数据库真实分类</small></div><span>{count}</span></div>) : <div className="empty-state">暂无分类数据</div>}</div></div></aside></div>
  </>;
}

const riskLevelOptions: { value: RiskLevel; label: string }[] = [
  { value: "high", label: "高风险（必须处理）" },
  { value: "medium", label: "中风险（人工确认）" },
  { value: "low", label: "低风险（提示）" },
];

function RiskRuleRow({ label, description, value, onChange }: { label: string; description: string; value: RiskLevel; onChange: (value: RiskLevel) => void }) {
  return <div className="rule-row"><div><b>{label}</b><small>{description}</small></div><select value={value} onChange={(event) => onChange(event.target.value as RiskLevel)}>{riskLevelOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></div>;
}

function Settings({ rules, busy, onChange, onSave }: { rules: RiskRules; busy: boolean; onChange: (rules: RiskRules) => void; onSave: () => void }) {
  const updateLevel = (key: keyof RiskRules, value: RiskLevel) => onChange({ ...rules, [key]: value });
  return <>
    <div className="page-heading"><div><h2>系统设置</h2><p>统一管理资质预警时间和废标风险分级，规则对企业全部项目生效。</p></div><button className="button button-primary" disabled={busy} onClick={onSave}>{busy ? "正在保存…" : "保存并重新计算"}</button></div>
    <div className="settings-grid">
      <section className="panel rule-card"><div className="panel-head"><div><h3>资质有效期</h3><p className="panel-description">控制证书到期前多久进入提醒状态。</p></div><span className="badge">企业级规则</span></div><div className="form-field"><label htmlFor="expiry-warning-days">提前预警天数</label><div className="number-field"><input id="expiry-warning-days" type="number" min="1" max="365" value={rules.expiryWarningDays} onChange={(event) => onChange({ ...rules, expiryWarningDays: Math.max(1, Math.min(365, Number(event.target.value) || 1)) })} /><span>天</span></div><small className="form-help">已过期资料始终停止参与企业证据检索。</small></div></section>
      <section className="panel rule-card"><div className="panel-head"><div><h3>风险等级规则</h3><p className="panel-description">设置不同问题在终审页显示为高、中或低风险。</p></div><span className="badge amber">修改后重算</span></div>
        <RiskRuleRow label="主体名称冲突" description="生成内容出现其他企业名称。" value={rules.identityConflictLevel} onChange={(value) => updateLevel("identityConflictLevel", value)} />
        <RiskRuleRow label="硬性要求缺少材料" description="招标要求为必须项，但知识库没有有效证据。" value={rules.mandatoryMissingLevel} onChange={(value) => updateLevel("mandatoryMissingLevel", value)} />
        <RiskRuleRow label="非硬性要求缺少材料" description="一般要求暂时找不到企业证明材料。" value={rules.nonMandatoryMissingLevel} onChange={(value) => updateLevel("nonMandatoryMissingLevel", value)} />
        <RiskRuleRow label="硬性要求不满足" description="企业条件明确低于招标最低标准。" value={rules.mandatoryFailureLevel} onChange={(value) => updateLevel("mandatoryFailureLevel", value)} />
        <RiskRuleRow label="非硬性要求不满足" description="一般条款存在负偏离。" value={rules.nonMandatoryFailureLevel} onChange={(value) => updateLevel("nonMandatoryFailureLevel", value)} />
        <RiskRuleRow label="部分满足或证据不足" description="有相关材料，但不足以证明完全满足。" value={rules.partialSatisfactionLevel} onChange={(value) => updateLevel("partialSatisfactionLevel", value)} />
      </section>
    </div>
    <div className="callout" style={{ marginTop: 16 }}><h4>建议保留默认严格规则</h4><p>主体冲突、硬性资质缺失和硬性参数不满足默认列为高风险。降低等级只改变待办优先级，不代表招标要求已经满足。</p></div>
  </>;
}

function ChunkViewer({ document, chunks, total, page, query, loading, onQueryChange, onSearch, onPage, onClose, onDelete }: { document: DocumentItem; chunks: ChunkItem[]; total: number; page: number; query: string; loading: boolean; onQueryChange: (value: string) => void; onSearch: () => void; onPage: (page: number) => void; onClose: () => void; onDelete: () => void }) {
  const totalPages = Math.max(Math.ceil(total / 12), 1);
  return <div className="chunk-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="chunk-drawer" role="dialog" aria-modal="true" aria-labelledby="chunk-title"><header className="chunk-header"><div><span className="section-kicker">{document.sourceType === "tender" ? "QUARANTINED TENDER" : "ENTERPRISE EVIDENCE"}</span><h2 id="chunk-title">知识切片详情</h2><p title={document.name}>{document.name}</p></div><button className="chunk-close" type="button" aria-label="关闭切片详情" onClick={onClose}>×</button></header><form className="chunk-search" onSubmit={(event) => { event.preventDefault(); onSearch(); }}><input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="搜索切片正文，例如：摄像机、质保、证书编号" /><button className="button button-quiet" type="submit">搜索</button></form><div className="chunk-toolbar"><span>共 {total} 个匹配切片 · 第 {page}/{totalPages} 页</span><button type="button" onClick={onDelete}>移出知识库</button></div><div className="chunk-list">{loading ? <div className="empty-state">正在读取切片…</div> : chunks.length ? chunks.map((chunk) => <article className="chunk-card" key={chunk.id}><div><span>切片 #{chunk.chunkIndex + 1}</span><span>{chunk.chunkType === "table" ? "表格" : "正文"}</span></div><p>{chunk.content}</p><small>来源：{document.name}</small></article>) : <div className="empty-state">没有找到匹配的切片</div>}</div><footer className="chunk-pagination"><button type="button" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>上一页</button><span>{page} / {totalPages}</span><button type="button" disabled={page >= totalPages || loading} onClick={() => onPage(page + 1)}>下一页</button></footer></section></div>;
}

function Projects({ projects, projectName, setProjectName, industry, setIndustry, tenderFile, onTenderFile, engineOnline, busy, onCreate, onOpen }: { projects: ProjectListItem[]; projectName: string; setProjectName: (value: string) => void; industry: string; setIndustry: (value: string) => void; tenderFile: File | null; onTenderFile: (file: File | null) => void; engineOnline: boolean; busy: boolean; onCreate: (event: FormEvent<HTMLFormElement>) => void; onOpen: (id: string) => void }) {
  const canSubmit = engineOnline && Boolean(tenderFile) && Boolean(projectName.trim()) && !busy;
  return <><div className="page-heading"><div><h2>投标项目</h2><p>创建项目、查看进度，并从上次中断的位置继续处理。</p></div><span className={engineOnline ? "badge" : "badge amber"}>{engineOnline ? "AI 解析已就绪" : "AI 服务未启动"}</span></div><div className="workspace-grid"><section className="panel"><div className="panel-head"><h3>新建投标项目</h3><span className="badge">结构化解析</span></div><form className="form-card" onSubmit={onCreate}><div className="form-field"><label htmlFor="project-name">项目名称</label><input id="project-name" value={projectName} placeholder="选择文件后自动带入，也可以手动修改" onChange={(event) => setProjectName(event.target.value)} required /></div><div className="form-field"><label htmlFor="industry">适用行业</label><select id="industry" value={industry} onChange={(event) => setIndustry(event.target.value)}><option>高校食堂</option><option>园区后勤</option><option>智慧食安</option><option>弱电集成</option></select></div><div className="form-field"><label htmlFor="tender-file">招标文件</label><input id="tender-file" type="file" accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.json" aria-describedby="tender-file-help" onChange={(event) => onTenderFile(event.target.files?.[0] || null)} required /><small id="tender-file-help" className="form-help">{tenderFile ? `已选择：${tenderFile.name}` : "请选择 PDF、Word、Excel、CSV 或 TXT 文件"}</small></div><button className="button button-primary" type="submit" disabled={!canSubmit}>{busy ? "正在解析，请稍候…" : !engineOnline ? "AI 服务未启动" : !tenderFile ? "请先选择招标文件" : !projectName.trim() ? "请填写项目名称" : "创建项目并开始解析"}</button></form></section><aside className="panel"><div className="panel-head"><h3>创建后会发生什么</h3></div><div className="risk-list">{["提取项目编号、预算和截止时间", "拆解商务与技术硬性要求", "识别评分表和证明材料要求", "进入项目工作区继续处理"].map((item, index) => <div className="risk-item" key={item}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{item}</b><small>步骤 {index + 1}</small></div><span>✓</span></div>)}</div></aside></div><section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>项目列表</h3><span className="badge">{projects.length} 个项目</span></div>{projects.length ? <div className="table-scroll"><table className="activity-table"><thead><tr><th>项目</th><th>行业</th><th>要求/校验</th><th>预计得分</th><th>更新时间</th><th>状态</th><th>操作</th></tr></thead><tbody>{projects.map((project) => <tr key={project.id}><td><b>{project.name}</b><br /><small>{project.filename}</small></td><td>{project.industry || "未分类"}</td><td>{project.requirementCount} / {project.matrixCount}</td><td>{project.maxScore ? `${project.estimatedScore || 0}/${project.maxScore}` : "待分析"}</td><td>{shortDate(project.updatedAt)}</td><td><span className={project.riskHigh ? "badge red" : project.status === "parsed" ? "badge amber" : "badge"}>{projectStatus(project.status)}</span></td><td><button className="doc-action" onClick={() => onOpen(project.id)}>进入工作区</button></td></tr>)}</tbody></table></div> : <div className="empty-state">还没有项目，请上传第一份招标文件。</div>}</section></>;
}

const projectInfoLabels: [string, string][] = [
  ["projectNumber", "项目编号"], ["purchaser", "采购人"], ["agency", "代理机构"], ["budget", "采购预算"],
  ["maxPrice", "最高限价"], ["bidDeadline", "投标截止"], ["openingTime", "开标时间"], ["deposit", "投标保证金"],
  ["evaluationMethod", "评标办法"], ["deliveryPeriod", "交付工期"], ["deliveryLocation", "交付地点"], ["paymentTerms", "付款条件"],
  ["warranty", "质保要求"], ["jointBid", "联合体"], ["negativeDeviationRule", "负偏离规则"],
];

function Parse({ project, matrix, scoringCriteria, reanalyzing, onReanalyze, onNavigate }: { project: ParsedProject | null; matrix: MatrixRow[]; scoringCriteria: ScoringCriterion[]; reanalyzing: boolean; onReanalyze: () => void; onNavigate: (view: View) => void }) {
  if (!project) return <EmptyProject title="尚未选择项目" action="返回项目列表" onAction={() => onNavigate("projects")} />;
  const matrixByRequirement = new Map(matrix.map((row) => [row.requirementId, row]));
  const infoEntries = projectInfoLabels.filter(([key]) => project.projectInfo?.[key]);
  return <>
    <div className="page-heading"><div><h2>招标解析</h2><p>{project.requirementCount} 条有效响应要求 · {scoringCriteria.length} 个评分项</p></div><div className="button-row"><button className="button button-quiet" disabled={reanalyzing} onClick={onReanalyze}>{reanalyzing ? "重新分析中…" : "重新抽取"}</button><button className="button button-quiet" onClick={() => onNavigate("score")}>查看评分表</button><button className="button button-primary" onClick={() => onNavigate(matrix.length ? "generate" : scoringCriteria.length ? "score" : "generate")}>{matrix.length ? "查看编制结果" : scoringCriteria.length ? "继续：评分对标" : "继续：标书编制"}</button></div></div>
    <section className="panel"><div className="panel-head"><h3>项目关键信息</h3><span className="badge">结构化抽取</span></div>{infoEntries.length ? <div className="project-info-grid">{infoEntries.map(([key, label]) => <div className="project-info-item" key={key}><small>{label}</small><b>{project.projectInfo?.[key]}</b></div>)}</div> : <div className="empty-state">旧项目或文件中未识别到结构化项目字段；新上传的招标文件会自动抽取。</div>}</section>
    <section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>逐条要求与校验状态</h3><span className="badge">解析完成</span></div><div className="table-scroll"><table className="activity-table"><thead><tr><th>编号</th><th>分类</th><th>招标要求</th><th>来源</th><th>状态</th></tr></thead><tbody>{project.requirements.map((requirement) => { const row = requirement.id ? matrixByRequirement.get(requirement.id) : undefined; return <tr key={requirement.id || requirement.requirementNo}><td>{requirement.requirementNo}</td><td>{requirement.category}</td><td>{requirement.content}</td><td>{requirement.sourceLocation}</td><td><span className={row?.riskLevel === "high" || (!row && requirement.mandatory) ? "badge red" : row ? "badge" : "badge amber"}>{row ? row.conclusion : requirement.mandatory ? "硬性·待检索" : "待检索"}</span></td></tr>; })}</tbody></table></div></section>
    <div className="callout" style={{ marginTop: 16 }}><h4>证据边界已启用</h4><p>招标文件只用于提取要求与评分规则；生成阶段只检索已标记为企业证据且仍在有效期内的资料。</p></div>
  </>;
}

function scorePercent(summary: ScoreSummary) {
  return summary.maxScore > 0 ? Math.round((summary.estimatedScore / summary.maxScore) * 100) : 0;
}

function Score({ project, criteria, summary, generated, onNavigate }: { project: ParsedProject | null; criteria: ScoringCriterion[]; summary: ScoreSummary; generated: boolean; onNavigate: (view: View) => void }) {
  if (!project) return <EmptyProject title="尚未选择项目" action="返回项目列表" onAction={() => onNavigate("projects")} />;
  const missing = criteria.filter((criterion) => generated && Number(criterion.estimatedScore || 0) === 0);
  return <>
    <div className="page-heading"><div><h2>{project.name} · 评分对标</h2><p>评分模块判断“能拿多少分”；风险模块判断“会不会废标”，两者独立检查。</p></div><button className="button button-primary" onClick={() => onNavigate("generate")}>{generated ? "前往标书编制" : "继续：匹配证据并编制"}</button></div>
    <div className="score-summary-grid">
      <div className="metric-card score-main"><small>保守预计得分</small><div className="metric-value">{summary.estimatedScore.toFixed(1)} <em>/ {summary.maxScore.toFixed(1)}</em></div><div className="score-track"><span style={{ width: `${Math.min(scorePercent(summary), 100)}%` }} /></div><p>当前覆盖率 {scorePercent(summary)}%，最终得分以评标委员会为准。</p></div>
      <div className="metric-card"><small>已识别评分项</small><div className="metric-value">{criteria.length}</div><span>{summary.assessedCount} 项已完成证据估分</span></div>
      <div className="metric-card"><small>潜在失分</small><div className="metric-value" style={{ color: "#b8781e" }}>{summary.gapScore.toFixed(1)}</div><span className="warn">{missing.length} 项当前预计不得分</span></div>
    </div>
    <section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><div><h3>评分项逐条对标</h3><p className="panel-description">估分只使用企业知识库证据；语义相关但不能证明时按 0 分处理。</p></div><span className={generated ? "badge" : "badge amber"}>{generated ? "已完成保守估分" : "等待证据检索"}</span></div>{criteria.length ? <div className="table-scroll"><table className="activity-table score-table"><thead><tr><th>编号</th><th>类别</th><th>评分规则</th><th>满分</th><th>预计</th><th>证据/缺口</th><th>结论</th></tr></thead><tbody>{criteria.map((criterion) => { const evidenceText = generated ? criterion.gap || (criterion.evidence?.length ? `检索到 ${criterion.evidence.length} 条相关资料，请人工核对其证明力` : "缺少有效证明材料") : criterion.evidenceRequirements?.join("；") || "等待分析"; return <tr key={criterion.id || criterion.criterionNo}><td>{criterion.criterionNo}</td><td>{criterion.category}</td><td>{criterion.content.length > 360 ? <details className="score-rule-detail"><summary>{criterion.content.slice(0, 180)}…</summary><p>{criterion.content}</p></details> : <b>{criterion.content}</b>}<small>{criterion.sourceLocation}</small></td><td>{Number(criterion.maxScore || 0).toFixed(1)}</td><td><strong className={generated && Number(criterion.estimatedScore || 0) === 0 ? "score-zero" : "score-earned"}>{generated ? Number(criterion.estimatedScore || 0).toFixed(1) : "—"}</strong></td><td><span>{evidenceText}</span>{generated && criterion.evidence?.length ? <small>已检索 {criterion.evidence.length} 条企业资料</small> : null}</td><td><span className={!generated ? "badge amber" : Number(criterion.estimatedScore || 0) >= Number(criterion.maxScore || 0) && Number(criterion.maxScore || 0) > 0 ? "badge" : Number(criterion.estimatedScore || 0) === 0 ? "badge red" : "badge amber"}>{criterion.conclusion || "待估分"}</span></td></tr>; })}</tbody></table></div> : <div className="empty-state"><h3>未识别到评分表</h3><p>这可能是旧项目，或招标文件没有明确评分细则。仍可继续生成和风险检测。</p></div>}</section>
    <div className="callout" style={{ marginTop: 16 }}><h4>评分结果不是中标承诺</h4><p>这里展示的是基于现有企业证据的保守估分，适合发现材料短板。价格分、主观评审和竞争对手情况需要人工补充判断。</p></div>
  </>;
}

function GenerationVersionBar({ result, versions, latestVersionNo, onVersion }: { result: GenerationResult | null; versions: GenerationVersion[]; latestVersionNo: number | null; onVersion: (versionNo: number) => void }) {
  if (!versions.length || !result?.versionNo) return null;
  const isLatest = result.versionNo === latestVersionNo;
  return <section className="version-toolbar">
    <div><span className="section-kicker">VERSION SNAPSHOT</span><b>当前预览：第 {result.versionNo} 版</b><small>{isLatest ? "最新生成版本" : "历史快照（不会覆盖最新结果）"}</small></div>
    <div className="version-actions"><label htmlFor="generation-version">切换版本</label><select id="generation-version" value={result.versionNo} onChange={(event) => onVersion(Number(event.target.value))}>{versions.map((version) => <option value={version.versionNo} key={version.id}>第 {version.versionNo} 版 · {shortDate(version.createdAt)} · {version.riskSummary.high} 项高风险</option>)}</select><a className="button button-quiet" href={`${LOCAL_RAG_API}${result.downloads.excel}`} download>下载本版矩阵</a><a className="button button-quiet" href={`${LOCAL_RAG_API}${result.downloads.docx}`} download>下载本版 Word</a></div>
  </section>;
}

function Generate({ project, result, busy, onGenerate, onNavigate }: { project: ParsedProject | null; result: GenerationResult | null; busy: boolean; onGenerate: () => void; onNavigate: (view: View) => void }) {
  const [selectedModule, setSelectedModule] = useState("技术标");
  if (!project) return <EmptyProject title="尚未选择项目" action="返回项目列表" onAction={() => onNavigate("projects")} />;
  const moduleEntries = result ? Object.entries(result.modules) : [];
  const activeName = result?.modules[selectedModule] ? selectedModule : moduleEntries[0]?.[0] || "技术标";
  const activeContent = result?.modules[activeName];
  const conflicts = identityConflicts(result, []);
  return <><div className="page-heading"><div><h2>标书编制</h2><p>{project.requirementCount} 条有效招标要求 · 仅依据企业资料生成</p></div><button className="button button-primary" disabled={busy} onClick={onGenerate}>{busy ? "AI 正在编制，请勿关闭…" : result ? "重新编制并检测" : "开始智能编制"}</button></div>{conflicts.length ? <div className="callout danger-callout"><h4>主体名称校验未通过</h4><p>初稿中检测到其他企业名称：{conflicts.join("、")}。该版本不能导出定稿，请更新企业资料后重新编制。</p></div> : null}<div className="generation-flow"><div className="generation-step done"><small>01</small><b>招标解析</b><span>{project.requirementCount} 条要求</span></div><div className={`generation-step ${busy ? "active" : result ? "done" : ""}`}><small>02</small><b>企业资料匹配</b><span>{busy ? "正在匹配" : result ? "已完成" : "等待启动"}</span></div><div className={`generation-step ${busy ? "active" : result ? "done" : ""}`}><small>03</small><b>内容编制</b><span>{result ? `${moduleEntries.length} 个模块` : "等待启动"}</span></div><div className={`generation-step ${result ? "done" : ""}`}><small>04</small><b>合规检测</b><span>{result ? `${result.riskSummary.high} 高 / ${result.riskSummary.medium} 中` : "等待生成"}</span></div></div><div className="workspace-grid"><section className="panel"><div className="panel-head"><h3>标书初稿预览</h3><span className={result ? "badge" : "badge amber"}>{result ? "已生成" : "尚未生成"}</span></div><div className="document-preview"><article className="paper-sheet module-paper"><h3>{result ? `${activeName}初稿` : "等待生成"}</h3><p>{activeContent || "点击“开始智能编制”后，系统会逐条匹配企业资料、判断满足情况并生成四类标书内容。"}</p></article></div></section><aside><div className="panel"><div className="panel-head"><h3>标书模块</h3></div>{moduleEntries.length ? <div className="module-selector" role="tablist" aria-label="标书模块预览">{moduleEntries.map(([name, content]) => <button type="button" role="tab" aria-selected={activeName === name} className={activeName === name ? "module-select active" : "module-select"} key={name} onClick={() => setSelectedModule(name)}><span className="risk-dot" /><div><b>{name}</b><small>{content.length} 字 · 点击预览</small></div><span>✓</span></button>)}</div> : <div className="empty-state">编制完成后显示标书模块</div>}</div>{result && <button className="button button-quiet full-button" onClick={() => onNavigate("risk")}>继续：人工终审</button>}</aside></div></>;
}

function Risk({ project, result, matrix, onToast, onNavigate }: { project: ParsedProject | null; result: GenerationResult | null; matrix: MatrixRow[]; onToast: (message: string) => void; onNavigate: (view: View) => void }) {
  if (!project || !result) return <EmptyProject title="当前项目尚未生成标书" action="前往标书编制" onAction={() => onNavigate("generate")} />;
  const conflicts = identityConflicts(result, matrix);
  const risky = matrix.filter((row) => row.riskLevel !== "low" || row.conclusion !== "满足" || foreignCompanyNames(row.response).length > 0);
  const passed = matrix.filter((row) => row.riskLevel === "low" && row.conclusion === "满足" && foreignCompanyNames(row.response).length === 0);
  const highCount = matrix.filter((row) => row.riskLevel === "high").length + (conflicts.length ? 1 : 0);
  const mediumCount = risky.filter((row) => row.riskLevel !== "high").length;
  const canFinalize = highCount === 0 && mediumCount === 0 && matrix.length > 0;
  const download = (kind: "excel" | "docx") => {
    const url = result.downloads?.[kind];
    if (!url) return onToast("当前项目没有可下载的生成文件");
    if (conflicts.length) return onToast("检测到其他企业名称，当前版本已禁止导出，请重新编制");
    const anchor = document.createElement("a");
    anchor.href = `${LOCAL_RAG_API}${url}`;
    anchor.download = kind === "docx" ? `${project.name}-标书审核稿.docx` : `${project.name}-响应矩阵.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    onToast("文件已开始下载，请在浏览器下载列表中查看");
  };
  return <><div className="page-heading"><div><h2>人工终审与导出</h2><p>{highCount} 项高风险、{mediumCount} 项待确认，只有“满足且证据充分”的条目才计入已通过。</p></div><div className="button-row"><button className="button button-quiet" disabled={conflicts.length > 0} onClick={() => download("excel")}>下载响应矩阵</button><button className="button button-primary" disabled={conflicts.length > 0} onClick={() => download("docx")}>下载 Word 审核稿</button></div></div>{conflicts.length ? <div className="callout danger-callout"><h4>主体名称冲突，已阻止导出</h4><p>当前企业是“{CURRENT_ORGANIZATION_NAME}”，生成结果中检测到：{conflicts.join("、")}。请先移出错误样例资料、上传本企业真实材料并重新编制。</p></div> : null}<div className="risk-summary"><div className="metric-card"><small>高风险</small><div className="metric-value" style={{ color: "#d84444" }}>{highCount}</div><span className="warn">必须处理</span></div><div className="metric-card"><small>待确认</small><div className="metric-value" style={{ color: "#b8781e" }}>{mediumCount}</div><span className="warn">建议人工复核</span></div><div className="metric-card"><small>严格通过</small><div className="metric-value">{passed.length}</div><span>满足且证据充分</span></div></div><section className="panel"><div className="panel-head"><h3>风险与待确认事项</h3><span className={canFinalize ? "badge" : "badge red"}>{canFinalize ? "可以进入人工定稿" : "终审尚未通过"}</span></div>{risky.length ? <div className="risk-list">{risky.map((row) => <div className="risk-item" key={row.requirementId}><span className={`risk-dot ${row.riskLevel === "high" ? "high" : ""}`} /><div><b>{row.response}</b><small>{row.evidence?.length ? `检索到 ${row.evidence.length} 条企业资料，仍需核验证明力` : "未找到有效企业资料"}</small></div><span className={row.riskLevel === "high" ? "badge red" : "badge amber"}>{row.conclusion}</span></div>)}</div> : <div className="empty-state">没有发现高风险或待确认项</div>}</section><section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>严格通过检查</h3><span className="badge">{passed.length} 项</span></div>{passed.length ? <div className="table-scroll"><table className="activity-table"><tbody>{passed.map((row) => <tr key={row.requirementId}><td>{row.response}</td><td>{row.evidence?.[0]?.metadata?.filename || "企业知识库"}</td><td><span className="badge">{row.conclusion}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">暂无满足且证据充分的通过项</div>}</section></>;
}

function EmptyProject({ title, action, onAction }: { title: string; action: string; onAction: () => void }) {
  return <section className="panel empty-state"><h3>{title}</h3><p>系统不会再展示虚构的演示项目或演示风险数据。</p><button className="button button-primary" onClick={onAction}>{action}</button></section>;
}

const helpEntries = [
  { code: "01", title: "工作台", text: "查看我的待办、风险项目、待终审标书和最近处理进度。", action: "查看工作台", view: "overview" as View },
  { code: "02", title: "投标项目", text: "新建项目或打开历史项目，所有标书工作都从项目开始。", action: "进入项目中心", view: "projects" as View },
  { code: "03", title: "企业知识库", text: "维护资质、案例、产品参数和服务方案，供所有项目复用。", action: "整理企业资料", view: "knowledge" as View },
  { code: "04", title: "系统设置", text: "配置资质到期预警和风险等级规则，对全部项目统一生效。", action: "查看风控规则", view: "settings" as View },
];

const projectHelpSteps = [
  { code: "01", title: "招标解析", text: "核对项目编号、预算、截止时间、资格门槛和逐条技术要求。", mode: "人工确认" },
  { code: "02", title: "评分对标", text: "检查评分细则、满分、预计得分以及缺失的证明材料。", mode: "人工确认" },
  { code: "03", title: "标书编制", text: "匹配企业资料，生成商务标、技术标、偏离表和报价清单。", mode: "AI 辅助" },
  { code: "04", title: "人工终审", text: "处理高风险和待确认项，完成盖章、格式检查与文件导出。", mode: "人工确认" },
];

function Help({ engineOnline, onNavigate }: { engineOnline: boolean; onNavigate: (view: View) => void }) {
  return <>
    <div className="page-heading help-heading"><div><span className="section-kicker">QUICK START</span><h2>第一次使用？先理解这两层结构</h2><p>左侧是企业级业务入口；选择一个投标项目后，才会进入具体项目的处理流程。</p></div><span className={engineOnline ? "badge" : "badge amber"}>{engineOnline ? "AI 服务正常" : "请先启动 AI 服务"}</span></div>

    <section className="help-hero panel">
      <div><span className="help-label">最重要的使用原则</span><h3>先找到项目，再按照项目顶部的步骤往下做</h3><p>侧边栏负责切换业务模块；招标解析、评分对标、标书编制和人工终审都在具体项目内部，不需要来回寻找不同工具。</p></div>
      <div className="help-actions"><button className="button button-quiet" onClick={() => onNavigate("knowledge")}>首次使用：准备资料</button><button className="button button-primary" onClick={() => onNavigate("projects")}>日常使用：选择项目</button></div>
    </section>

    <section className="panel help-workflow-panel help-architecture">
      <div className="panel-head"><div><h3>第一层：企业后台四个入口</h3><p>这些入口长期存在，分别管理任务、项目、企业资产和风控规则。</p></div><span className="badge">全局导航</span></div>
      <div className="help-entry-grid">{helpEntries.map((entry) => <button className="help-entry-card" key={entry.code} onClick={() => onNavigate(entry.view)}><span>{entry.code}</span><div><b>{entry.title}</b><p>{entry.text}</p><em>{entry.action} →</em></div></button>)}</div>
      <div className="help-bridge"><span>选择一个投标项目</span><b>↓</b></div>
      <div className="panel-head help-project-heading"><div><h3>第二层：项目内部四步工作流</h3><p>顶部步骤条会显示当前阶段，处理完成后继续下一步。</p></div><span className="badge amber">项目工作区</span></div>
      <div className="help-flow help-project-flow" aria-label="投标项目内部四步工作流">{projectHelpSteps.map((step, index) => <div className={`help-step ${index === 2 ? "agent" : "human"}`} key={step.code}><span className="help-step-code">{step.code}</span><b>{step.title}</b><small>{step.text}</small><em>{step.mode}</em></div>)}</div>
    </section>

    <div className="help-phase-grid">
      <section className="panel help-phase"><div className="help-phase-title"><span>首次使用</span><div><h3>先准备企业知识资产</h3><p>资料只需准备一次，发生变更时再更新。</p></div></div><ol>
        <li><b>上传可信材料</b><span>营业执照、许可证、体系认证、合同案例、验收报告、产品参数、施工与售后方案。</span></li>
        <li><b>查看切片结果</b><span>确认文件已经完成解析；可搜索型号、证书编号和关键参数检查召回内容。</span></li>
        <li><b>处理隔离资料</b><span>如果文件显示“已隔离”，说明它像招标文件，不会参与企业能力证明。</span></li>
      </ol><button className="text-action" onClick={() => onNavigate("knowledge")}>进入企业知识库 →</button></section>

      <section className="panel help-phase"><div className="help-phase-title"><span>每次投标</span><div><h3>从项目中心开始工作</h3><p>一个招标对应一个项目，刷新或退出后仍可继续。</p></div></div><ol>
        <li><b>创建或打开项目</b><span>上传招标文件，或者从项目列表点击“进入工作区”继续历史项目。</span></li>
        <li><b>跟随顶部步骤条</b><span>依次完成解析、评分对标、标书编制和人工终审，不需要返回侧边栏找功能。</span></li>
        <li><b>处理风险后导出</b><span>确认高风险、报价、签章和格式要求，再下载 Word 初稿与 Excel 响应矩阵。</span></li>
      </ol><button className="text-action" onClick={() => onNavigate("projects")}>进入投标项目 →</button></section>
    </div>

    <section className="panel help-checklist"><div><span className="section-kicker">FINAL CHECK</span><h3>提交前必须人工确认</h3><p>系统负责提高效率和发现风险，但最终投标责任仍由企业审核人员承担。</p></div><div className="help-check-grid">{["公司名称、证书编号和有效期无误", "所有硬性要求均有逐条响应", "高风险项已解决或决定放弃投标", "设备型号、数量、单价与税率正确", "签字、盖章、装订和文件命名符合要求", "在截止时间前完成最终上传"].map((item) => <span key={item}>✓ {item}</span>)}</div></section>

    <section className="help-faq"><h3>新用户常见问题</h3><details><summary>为什么侧边栏里没有“招标解析”和“标书生成”？</summary><p>这些功能属于某一个投标项目。进入“投标项目”，打开具体项目后，页面顶部会显示解析、评分、编制和终审四个步骤。</p></details><details><summary>评分对标和人工终审有什么区别？</summary><p>评分对标关注“现有材料可能拿多少分”；人工终审关注“是否存在废标风险、待确认事项和格式问题”。两项都需要检查。</p></details><details><summary>为什么招标文件不能放进企业知识库？</summary><p>招标文件描述的是甲方需求，不代表企业已经拥有相应资质或能力。混入知识库会造成错误引用，因此系统会自动识别并隔离。</p></details><details><summary>生成结果可以直接投递吗？</summary><p>不建议直接投递。必须由标书人员检查风险项、报价、有效期、签章和招标模板格式后再定稿。</p></details><details><summary>退出后怎样继续上次的项目？</summary><p>进入“投标项目”，点击对应项目的“进入工作区”。系统会恢复解析、评分、生成和风险结果。</p></details></section>
  </>;
}
