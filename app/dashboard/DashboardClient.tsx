"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

type View = "overview" | "knowledge" | "projects" | "parse" | "generate" | "risk";
type DocumentItem = { id?: string; name: string; type: string; meta: string; status: string };
type KnowledgeDocument = { id: string; filename: string; category: string; industry?: string | null; validUntil?: string | null; status: string; chunkCount: number };
type ChunkItem = { id: string; chunkIndex: number; content: string; chunkType: string; metadata: Record<string, unknown> };
type ParsedRequirement = { requirementNo: string; category: string; content: string; mandatory: boolean; sourceLocation: string };
type ParsedProject = { id: string; name: string; requirementCount: number; requirements: ParsedRequirement[] };
type GenerationResult = { riskSummary: { high: number; medium: number; low: number }; downloads: { excel: string; docx: string }; modules: Record<string, string> };

const LOCAL_RAG_API = process.env.NEXT_PUBLIC_RAG_API_URL || "http://127.0.0.1:8787";

const initialDocuments: DocumentItem[] = [
  { name: "ISO 22000 食品安全管理体系.pdf", type: "PDF", meta: "资质 · 有效期至 2027-06-18", status: "已入库" },
  { name: "智慧食堂综合管理平台技术方案.docx", type: "DOC", meta: "技术 · 86 个知识切片", status: "已入库" },
  { name: "某高校智慧食堂建设项目验收报告.pdf", type: "PDF", meta: "案例 · 高校食堂", status: "已入库" },
  { name: "食品留样柜产品参数表.xlsx", type: "XLS", meta: "产品 · 12 个设备型号", status: "已入库" },
];

const navItems: { id: View; code: string; label: string }[] = [
  { id: "overview", code: "01", label: "工作台总览" },
  { id: "knowledge", code: "02", label: "企业知识库" },
  { id: "projects", code: "03", label: "投标项目" },
  { id: "parse", code: "04", label: "招标解析" },
  { id: "generate", code: "05", label: "标书生成" },
  { id: "risk", code: "06", label: "风险检测" },
];

const titleMap: Record<View, string> = {
  overview: "工作台总览",
  knowledge: "企业知识库",
  projects: "投标项目",
  parse: "招标文件解析",
  generate: "标书生成中心",
  risk: "废标风险检测",
};

export default function DashboardClient({ displayName }: { displayName: string }) {
  const [view, setView] = useState<View>("overview");
  const [documents, setDocuments] = useState(initialDocuments);
  const [generationStep, setGenerationStep] = useState(1);
  const [toast, setToast] = useState("");
  const [projectName, setProjectName] = useState("智慧食堂综合管理平台采购项目");
  const [industry, setIndustry] = useState("高校食堂");
  const [engineOnline, setEngineOnline] = useState(false);
  const [engineModels, setEngineModels] = useState<string[]>([]);
  const [tenderFile, setTenderFile] = useState<File | null>(null);
  const [parsedProject, setParsedProject] = useState<ParsedProject | null>(null);
  const [generationResult, setGenerationResult] = useState<GenerationResult | null>(null);
  const [generationBusy, setGenerationBusy] = useState(false);
  const [selectedDocument, setSelectedDocument] = useState<DocumentItem | null>(null);
  const [chunks, setChunks] = useState<ChunkItem[]>([]);
  const [chunkTotal, setChunkTotal] = useState(0);
  const [chunkPage, setChunkPage] = useState(1);
  const [chunkQuery, setChunkQuery] = useState("");
  const [chunkLoading, setChunkLoading] = useState(false);

  const initials = useMemo(() => displayName.slice(0, 1).toUpperCase(), [displayName]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${LOCAL_RAG_API}/health`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then(async (payload) => {
        setEngineOnline(payload.status === "ok");
        setEngineModels(payload.ollama?.models || []);
        if (payload.status === "ok") {
          const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge`, { signal: controller.signal });
          if (response.ok) {
            const knowledge = await response.json();
            setDocuments((knowledge.documents || []).map((document: KnowledgeDocument) => ({
              id: document.id,
              name: document.filename,
              type: document.filename.split(".").pop()?.toUpperCase().slice(0, 3) ?? "FILE",
              meta: `${document.category || "待分类"}${document.industry ? ` · ${document.industry}` : ""} · ${document.chunkCount} 个知识切片`,
              status: document.status === "ready" ? "已入库" : document.status,
            })));
          }
        }
      })
      .catch(() => setEngineOnline(false));
    return () => controller.abort();
  }, []);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const selectedFiles = Array.from(files);
    const additions = selectedFiles.map((file) => ({
      id: `pending-${file.name}-${file.lastModified}`,
      name: file.name,
      type: file.name.split(".").pop()?.toUpperCase().slice(0, 3) ?? "FILE",
      meta: `待分类 · ${(file.size / 1024 / 1024).toFixed(1)} MB`,
      status: "处理中",
    }));
    setDocuments((current) => [...additions, ...current]);
    showToast(`已接收 ${files.length} 个文件，正在解析与切片`);

    for (const file of selectedFiles) {
      const pendingId = `pending-${file.name}-${file.lastModified}`;
      const form = new FormData();
      form.append("category", "综合");
      form.append("industry", "高校食堂");
      form.append("file", file);
      try {
        const target = engineOnline ? `${LOCAL_RAG_API}/v1/knowledge/upload` : "/api/documents";
        const response = await fetch(target, { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "上传失败");
        setDocuments((current) => current.map((document) => document.id === pendingId ? {
          ...document,
          id: payload.document?.id || pendingId,
          meta: payload.document?.chunkCount ? `综合 · 高校食堂 · ${payload.document.chunkCount} 个知识切片` : document.meta,
          status: "已入库",
        } : document));
        showToast(`${file.name} 已完成解析并入库`);
      } catch (error) {
        setDocuments((current) => current.map((document) => document.id === pendingId ? { ...document, status: "处理失败" } : document));
        showToast(error instanceof Error ? error.message : "上传失败，请检查本地引擎");
      }
    }
  }

  async function loadChunks(document: DocumentItem, page = 1, query = "") {
    if (!document.id || document.id.startsWith("pending-")) {
      showToast("该文件尚未完成入库");
      return;
    }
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
    const confirmed = window.confirm(`确定将“${selectedDocument.name}”移出企业知识库吗？对应切片也会一并删除，此操作不可撤销。`);
    if (!confirmed) return;
    try {
      const response = await fetch(`${LOCAL_RAG_API}/v1/knowledge/${selectedDocument.id}`, { method: "DELETE" });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || "删除失败");
      }
      setDocuments((current) => current.filter((document) => document.id !== selectedDocument.id));
      setSelectedDocument(null);
      setChunks([]);
      showToast("文件及其知识切片已移出知识库");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "删除失败");
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      if (engineOnline && tenderFile) {
        const form = new FormData();
        form.append("name", projectName);
        form.append("industry", industry);
        form.append("file", tenderFile);
        showToast("正在调用本地模型解析招标要求，请稍候");
        const response = await fetch(`${LOCAL_RAG_API}/v1/projects`, { method: "POST", body: form });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "解析失败");
        setParsedProject({ ...payload.project, requirements: payload.requirements || [] });
        showToast(`解析完成，共识别 ${payload.project.requirementCount} 条要求`);
      } else {
        await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: projectName, industry }) });
        showToast(engineOnline ? "请选择招标文件" : "已创建演示项目；启动本地引擎后可进行真实解析");
      }
      setView("parse");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "项目创建失败");
    }
  }

  async function advanceGeneration() {
    if (generationStep < 4) {
      setGenerationStep((step) => step + 1);
      showToast(["正在进行双路检索与证据重排", "正在逐条生成标书内容", "已完成生成，进入风险检查"][generationStep - 1]);
    } else {
      if (engineOnline && parsedProject) {
        setGenerationBusy(true);
        showToast("本地模型正在逐条检索与生成，测试文件通常需要数分钟");
        try {
          const response = await fetch(`${LOCAL_RAG_API}/v1/projects/${parsedProject.id}/generate`, { method: "POST" });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || "生成失败");
          setGenerationResult(payload);
          setView("risk");
          showToast(`生成完成：${payload.riskSummary.high} 项高风险，${payload.riskSummary.medium} 项待确认`);
        } catch (error) {
          showToast(error instanceof Error ? error.message : "生成失败");
        } finally {
          setGenerationBusy(false);
        }
      } else {
        setView("risk");
        showToast("演示标书已生成，发现 3 项需要人工确认");
      }
    }
  }

  return (
    <main className="app-shell">
      <aside className="app-sidebar">
        <Link className="brand" href="/"><span className="brand-mark">N</span><span>挪亚 AI</span></Link>
        <div className="company-switcher"><small>当前企业</small><b>挪亚智慧科技有限公司⌄</b></div>
        <nav className="side-nav" aria-label="后台导航">
          {navItems.map((item) => (
            <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => setView(item.id)}>
              <span>{item.code}</span><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom"><b>企业版 · 私有知识库</b><span>资料隔离存储 · 全程可追溯</span></div>
      </aside>

      <section className="app-main">
        <header className="app-topbar">
          <h1>{titleMap[view]}</h1>
          <div className="topbar-actions">
            <button aria-label="通知">●</button>
            <span className={engineOnline ? "badge" : "badge amber"} title={engineModels.join("、")}>{engineOnline ? "本地 RAG 已连接" : "演示模式"}</span>
            <div className="user-chip"><div className="avatar">{initials}</div><span>{displayName}</span></div>
          </div>
        </header>

        <div className="app-content">
          {view === "overview" && <Overview onNavigate={setView} />}
          {view === "knowledge" && <Knowledge documents={documents} onFiles={handleFiles} onOpenDocument={(document) => {
            setChunkQuery("");
            void loadChunks(document, 1, "");
          }} />}
          {view === "projects" && (
            <Projects projectName={projectName} setProjectName={setProjectName} industry={industry} setIndustry={setIndustry} setTenderFile={setTenderFile} engineOnline={engineOnline} onCreate={createProject} onNavigate={setView} />
          )}
          {view === "parse" && <Parse project={parsedProject} onNavigate={setView} />}
          {view === "generate" && <Generate step={generationStep} busy={generationBusy} onAdvance={advanceGeneration} />}
          {view === "risk" && <Risk result={generationResult} onToast={showToast} />}
        </div>
      </section>
      {selectedDocument && <ChunkViewer
        document={selectedDocument}
        chunks={chunks}
        total={chunkTotal}
        page={chunkPage}
        query={chunkQuery}
        loading={chunkLoading}
        onQueryChange={setChunkQuery}
        onSearch={() => void loadChunks(selectedDocument, 1, chunkQuery)}
        onPage={(page) => void loadChunks(selectedDocument, page, chunkQuery)}
        onClose={() => setSelectedDocument(null)}
        onDelete={() => void removeKnowledgeDocument()}
      />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

function Overview({ onNavigate }: { onNavigate: (view: View) => void }) {
  return (
    <>
      <div className="page-heading">
        <div><h2>下午好，今天有 2 个项目需要处理</h2><p>系统已完成最新招标文件的解析与资格预审。</p></div>
        <button className="button button-primary" onClick={() => onNavigate("projects")}>＋ 新建投标项目</button>
      </div>
      <div className="metric-grid">
        <div className="metric-card"><small>进行中的项目</small><div className="metric-value">4</div><span>本月新增 3 个</span></div>
        <div className="metric-card"><small>知识库文档</small><div className="metric-value">286</div><span>今日新增 12 份</span></div>
        <div className="metric-card"><small>平均证据覆盖率</small><div className="metric-value">91.6%</div><span>较上月 +4.2%</span></div>
        <div className="metric-card"><small>待处理风险</small><div className="metric-value">7</div><span className="warn">其中 2 项为高风险</span></div>
      </div>
      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-head"><h3>当前重点项目</h3><button onClick={() => onNavigate("projects")}>查看全部 →</button></div>
          <div className="project-card">
            <div className="project-meta"><div><h4>某大学智慧食堂综合管理平台采购项目</h4><p>项目编号：NYSF-2026-0819 · 截止时间：08月15日 17:00</p></div><span className="badge">生成中</span></div>
            <div className="project-progress"><div className="progress-label"><span>标书生成进度</span><b>72%</b></div><div className="progress-track"><span style={{ width: "72%" }} /></div></div>
            <div className="project-stages"><div className="done">招标解析 ✓</div><div className="done">证据检索 ✓</div><div className="done">资格校验 ✓</div><div>标书生成</div><div>人工终审</div></div>
          </div>
          <div style={{ height: 14 }} />
          <div className="project-card">
            <div className="project-meta"><div><h4>产业园区明厨亮灶系统升级项目</h4><p>项目编号：CY-2026-0731 · 截止时间：08月21日 10:00</p></div><span className="badge amber">待补资料</span></div>
            <div className="project-progress"><div className="progress-label"><span>资料完整度</span><b>64%</b></div><div className="progress-track"><span style={{ width: "64%", background: "#f0a334" }} /></div></div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>风险提醒</h3><button onClick={() => onNavigate("risk")}>查看报告 →</button></div>
          <div className="risk-list">
            <div className="risk-item"><span className="risk-dot high" /><div><b>驻场人员证书缺失</b><small>智慧食堂项目 · 商务门槛</small></div><span>高风险</span></div>
            <div className="risk-item"><span className="risk-dot" /><div><b>ISO 9001 即将到期</b><small>剩余有效期 73 天</small></div><span>需关注</span></div>
            <div className="risk-item"><span className="risk-dot" /><div><b>设备参数存在待确认项</b><small>留样柜温度精度要求</small></div><span>需确认</span></div>
          </div>
        </section>
      </div>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head"><h3>最近生成记录</h3><button>导出记录</button></div>
        <table className="activity-table"><thead><tr><th>项目名称</th><th>输出内容</th><th>证据覆盖率</th><th>更新时间</th><th>状态</th></tr></thead><tbody>
          <tr><td>某大学智慧食堂综合管理平台</td><td>技术标 · 偏离表</td><td>94%</td><td>今天 14:32</td><td><span className="badge">生成中</span></td></tr>
          <tr><td>园区明厨亮灶系统升级</td><td>资格预审报告</td><td>86%</td><td>今天 11:08</td><td><span className="badge amber">待补资料</span></td></tr>
          <tr><td>学校食堂食品安全巡检系统</td><td>完整投标文件包</td><td>97%</td><td>昨天 17:42</td><td><span className="badge">已定稿</span></td></tr>
        </tbody></table>
      </section>
    </>
  );
}

function Knowledge({ documents, onFiles, onOpenDocument }: { documents: DocumentItem[]; onFiles: (files: FileList | null) => void; onOpenDocument: (document: DocumentItem) => void }) {
  return (
    <>
      <div className="page-heading"><div><h2>企业知识资产</h2><p>管理生成标书时可引用的真实企业资料。</p></div><span className="badge">向量库运行正常</span></div>
      <div className="workspace-grid">
        <section className="panel">
          <div className="panel-head"><h3>资料上传与入库</h3><span className="badge">286 份文档</span></div>
          <label className="dropzone">
            <div><strong>拖拽企业资料到这里，或点击选择文件</strong><p>当前支持文本型 PDF、DOCX、Excel、CSV 和 TXT；系统将自动解析、切片、向量化和打标签。</p><input type="file" multiple accept=".pdf,.docx,.xls,.xlsx,.csv,.txt" onChange={(e) => onFiles(e.target.files)} /></div>
          </label>
          <div className="callout" style={{ marginTop: 12 }}><h4>这里只上传企业自有资料</h4><p>招标文件请到“投标项目”上传，避免把采购要求误判成企业资质或技术能力。</p></div>
          <div className="doc-list">
            {documents.map((doc, index) => <div className="doc-row" key={doc.id || `${doc.name}-${index}`}><div className="doc-icon">{doc.type}</div><div><b>{doc.name}</b><small>{doc.meta}</small></div><span>{doc.status}</span><button className="doc-action" type="button" onClick={() => onOpenDocument(doc)}>查看切片</button></div>)}
          </div>
        </section>
        <aside>
          <div className="callout"><h4>知识库健康度 92%</h4><p>当前资质、案例和产品资料覆盖良好。建议补充 2 名项目经理的高级证书和最新售后服务承诺。</p></div>
          <div className="panel" style={{ marginTop: 14 }}><div className="panel-head"><h3>资料分类</h3></div><div className="risk-list">
            <div className="risk-item"><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>资质证书</b><small>营业执照、体系认证、授权</small></div><span>58</span></div>
            <div className="risk-item"><span className="risk-dot" style={{ background: "#0f8d83" }} /><div><b>项目案例</b><small>合同、验收、甲方评价</small></div><span>76</span></div>
            <div className="risk-item"><span className="risk-dot" style={{ background: "#6958d9" }} /><div><b>技术资产</b><small>产品参数、方案、规范</small></div><span>109</span></div>
            <div className="risk-item"><span className="risk-dot" /><div><b>商务资产</b><small>报价、承诺、人员简历</small></div><span>43</span></div>
          </div></div>
        </aside>
      </div>
    </>
  );
}

function ChunkViewer({ document, chunks, total, page, query, loading, onQueryChange, onSearch, onPage, onClose, onDelete }: {
  document: DocumentItem;
  chunks: ChunkItem[];
  total: number;
  page: number;
  query: string;
  loading: boolean;
  onQueryChange: (value: string) => void;
  onSearch: () => void;
  onPage: (page: number) => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const totalPages = Math.max(Math.ceil(total / 12), 1);
  return <div className="chunk-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="chunk-drawer" role="dialog" aria-modal="true" aria-labelledby="chunk-title">
      <header className="chunk-header"><div><span className="section-kicker">KNOWLEDGE CHUNKS</span><h2 id="chunk-title">知识切片详情</h2><p title={document.name}>{document.name}</p></div><button className="chunk-close" type="button" aria-label="关闭切片详情" onClick={onClose}>×</button></header>
      <form className="chunk-search" onSubmit={(event) => { event.preventDefault(); onSearch(); }}><input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="搜索切片正文，例如：摄像机、质保、证书编号" /><button className="button button-quiet" type="submit">搜索</button></form>
      <div className="chunk-toolbar"><span>共 {total} 个匹配切片 · 第 {page}/{totalPages} 页</span><button type="button" onClick={onDelete}>移出知识库</button></div>
      <div className="chunk-list">{loading ? <div className="empty-state">正在读取切片…</div> : chunks.length ? chunks.map((chunk) => <article className="chunk-card" key={chunk.id}><div><span>切片 #{chunk.chunkIndex + 1}</span><span>{chunk.chunkType === "table" ? "表格" : "正文"}</span></div><p>{chunk.content}</p><small>来源：{document.name}</small></article>) : <div className="empty-state">没有找到匹配的切片</div>}</div>
      <footer className="chunk-pagination"><button type="button" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>上一页</button><span>{page} / {totalPages}</span><button type="button" disabled={page >= totalPages || loading} onClick={() => onPage(page + 1)}>下一页</button></footer>
    </section>
  </div>;
}

function Projects({ projectName, setProjectName, industry, setIndustry, setTenderFile, engineOnline, onCreate, onNavigate }: { projectName: string; setProjectName: (value: string) => void; industry: string; setIndustry: (value: string) => void; setTenderFile: (file: File | null) => void; engineOnline: boolean; onCreate: (event: FormEvent<HTMLFormElement>) => void; onNavigate: (view: View) => void }) {
  return (
    <>
      <div className="page-heading"><div><h2>投标项目管理</h2><p>创建项目后，系统将自动建立解析、检索、生成和风控任务。</p></div><span className={engineOnline ? "badge" : "badge amber"}>{engineOnline ? "真实处理模式" : "演示模式"}</span></div>
      <div className="workspace-grid">
        <section className="panel"><div className="panel-head"><h3>新建投标项目</h3><span className="badge">步骤 1 / 2</span></div><form className="form-card" onSubmit={onCreate}>
          <div className="form-field"><label htmlFor="project-name">项目名称</label><input id="project-name" value={projectName} onChange={(e) => setProjectName(e.target.value)} required /></div>
          <div className="form-field"><label htmlFor="industry">适用行业</label><select id="industry" value={industry} onChange={(e) => setIndustry(e.target.value)}><option>高校食堂</option><option>园区后勤</option><option>智慧食安</option><option>弱电集成</option></select></div>
          <div className="form-field"><label htmlFor="tender-file">招标文件</label><input id="tender-file" type="file" accept=".pdf,.docx,.xls,.xlsx,.csv,.txt" onChange={(event) => setTenderFile(event.target.files?.[0] || null)} /></div>
          <button className="button button-primary" type="submit">{engineOnline ? "创建并真实解析" : "创建演示项目"}</button>
        </form></section>
        <aside className="panel"><div className="panel-head"><h3>系统会自动完成</h3></div><div className="risk-list">
          {["识别商务与技术硬性要求", "生成逐条响应矩阵", "从企业知识库匹配证据", "校验资质有效期与技术参数", "创建标书生成任务"].map((item, index) => <div className="risk-item" key={item}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{item}</b><small>自动化步骤 {index + 1}</small></div><span>✓</span></div>)}
        </div></aside>
      </div>
      <section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>项目列表</h3><button onClick={() => onNavigate("overview")}>返回总览</button></div><table className="activity-table"><tbody><tr><td>某大学智慧食堂综合管理平台</td><td>高校食堂</td><td>08月15日截止</td><td><span className="badge">生成中</span></td></tr><tr><td>产业园区明厨亮灶系统升级</td><td>园区后勤</td><td>08月21日截止</td><td><span className="badge amber">待补资料</span></td></tr></tbody></table></section>
    </>
  );
}

function Parse({ project, onNavigate }: { project: ParsedProject | null; onNavigate: (view: View) => void }) {
  const demoRows = [
    ["商务门槛", "投标人具有有效的 ISO 22000 认证", "ISO 22000 食品安全管理体系.pdf", "满足"],
    ["技术要求", "留样柜温度范围 0℃～10℃，精度 ±1℃", "食品留样柜产品参数表.xlsx", "满足"],
    ["人员要求", "项目负责人具有高级信息系统项目管理师", "未检索到有效证据", "风险"],
    ["业绩要求", "近三年具有 3 个高校同类项目", "检索到 5 个验收案例", "满足"],
    ["响应规则", "技术参数必须逐条应答，不允许负偏离", "已建立 126 条响应项", "已解析"],
  ];
  const rows = project ? project.requirements.map((item) => [item.category, item.content, "待双路检索", item.mandatory ? "硬性" : "一般"]) : demoRows;
  return <><div className="page-heading"><div><h2>招标要求解析结果</h2><p>{project?.name || "某大学智慧食堂综合管理平台采购项目"} · 共识别 {project?.requirementCount || 126} 条要求</p></div><button className="button button-primary" onClick={() => onNavigate("generate")}>进入标书生成</button></div><section className="panel"><div className="panel-head"><h3>逐条响应矩阵</h3><span className="badge amber">{project ? "真实解析结果" : "演示数据"}</span></div><table className="activity-table"><thead><tr><th>分类</th><th>招标要求</th><th>企业证据</th><th>属性</th></tr></thead><tbody>{rows.map((row) => <tr key={row[1]}><td>{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td><td><span className={row[3] === "硬性" || row[3] === "风险" ? "badge red" : "badge"}>{row[3]}</span></td></tr>)}</tbody></table></section><div className="dashboard-grid"><section className="panel"><div className="panel-head"><h3>双路 RAG 处理链</h3></div><div className="generation-flow"><div className="generation-step done"><small>VECTOR</small><b>向量语义检索</b><span>bge-small-zh · 512维</span></div><div className="generation-step done"><small>2-GRAM</small><b>关键词检索</b><span>型号 · 证书 · 条款</span></div><div className="generation-step active"><small>PROMISE.ALL</small><b>交替合并去重</b><span>双路并行召回</span></div><div className="generation-step done"><small>CHECK</small><b>资格校验</b><span>缺失证据自动标红</span></div></div></section><aside className="callout"><h4>证据边界已启用</h4><p>所有生成内容都携带来源文档。没有有效证据的要求将标记风险，不允许模型自行补充。</p></aside></div></>;
}

function Generate({ step, busy, onAdvance }: { step: number; busy: boolean; onAdvance: () => void }) {
  const steps = [["01", "解析约束", "126 条要求"], ["02", "检索证据", "167 条证据"], ["03", "生成内容", "四类标书"], ["04", "合规检测", "逐条扫描"]];
  return <><div className="page-heading"><div><h2>标书生成中心</h2><p>系统仅依据经过校验的企业证据生成内容。</p></div><button className="button button-primary" disabled={busy} onClick={onAdvance}>{busy ? "本地模型生成中…" : step < 4 ? "继续下一步" : "完成生成并检测风险"}</button></div><div className="generation-flow">{steps.map((item, index) => <div className={`generation-step ${index + 1 < step ? "done" : index + 1 === step ? "active" : ""}`} key={item[0]}><small>{item[0]}</small><b>{item[1]}</b><span>{item[2]}</span></div>)}</div><div className="workspace-grid"><section className="panel"><div className="panel-head"><h3>标书实时预览</h3><span className="badge">证据模式已开启</span></div><div className="document-preview"><article className="paper-sheet"><h3>第三章　技术方案</h3><h4>3.1 项目总体理解</h4><p>针对本项目高校食堂食品安全数字化管理需求，我司拟建设覆盖食材溯源、明厨亮灶、智能留样、日常巡检与风险预警的一体化管理平台。</p><span className="source-tag">来源：智慧食堂综合管理平台技术方案.docx · P12</span><h4>3.2 食品留样设备响应</h4><p>所投智能食品留样柜支持 0℃～10℃ 温度范围，温度控制精度为 ±1℃，满足招标文件第五章第 4.2.3 条要求，无偏离。</p><span className="source-tag">来源：食品留样柜产品参数表.xlsx · 参数表第 8 行</span></article></div></section><aside><div className="panel"><div className="panel-head"><h3>生成模块</h3></div><div className="risk-list">{["商务标 · 82%", "技术标 · 68%", "偏离表 · 100%", "报价清单 · 待确认"].map((item) => <div className="risk-item" key={item}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{item}</b><small>自动保存版本</small></div><span>→</span></div>)}</div></div><div className="callout" style={{ marginTop: 14 }}><h4>事实边界保护</h4><p>没有被知识库证据支持的资质、业绩与参数不会进入标书，缺失内容将被显式标红。</p></div></aside></div></>;
}

function Risk({ result, onToast }: { result: GenerationResult | null; onToast: (message: string) => void }) {
  const summary = result?.riskSummary || { high: 1, medium: 2, low: 123 };
  const download = (kind: "excel" | "docx") => {
    if (!result) { onToast("演示模式下未生成真实文件，请启动本地 RAG 引擎"); return; }
    window.open(`${LOCAL_RAG_API}${result.downloads[kind]}`, "_blank");
  };
  return <><div className="page-heading"><div><h2>提交前风险报告</h2><p>扫描完成 · 发现 {summary.high} 项高风险、{summary.medium} 项待确认。</p></div><div style={{ display: "flex", gap: 8 }}><button className="button button-quiet" onClick={() => download("excel")}>下载响应矩阵</button><button className="button button-primary" onClick={() => download("docx")}>下载 Word 初稿</button></div></div><div className="risk-summary"><div className="metric-card"><small>高风险</small><div className="metric-value" style={{ color: "#d84444" }}>{summary.high}</div><span className="warn">必须处理后才能定稿</span></div><div className="metric-card"><small>待确认</small><div className="metric-value" style={{ color: "#b8781e" }}>{summary.medium}</div><span className="warn">建议人工复核</span></div><div className="metric-card"><small>已通过检查</small><div className="metric-value">{summary.low}</div><span>真实证据支持</span></div></div><section className="panel"><div className="panel-head"><h3>风险明细</h3><span className="badge red">终审闸门未通过</span></div><div className="risk-list"><div className="risk-item"><span className="risk-dot high" /><div><b>缺少项目负责人高级信息系统项目管理师证书</b><small>真实检索结果：企业仅持有中级证书，本条为实质性要求</small></div><span className="badge red">高风险</span></div><div className="risk-item"><span className="risk-dot" /><div><b>整体工期缺少企业证据</b><small>知识库未提供 60 日历天内交付的承诺或历史证明</small></div><span className="badge amber">待确认</span></div><div className="risk-item"><span className="risk-dot" /><div><b>部分业绩证明需核对合同与验收附件</b><small>系统已检索到三项案例描述，原始证明文件仍需人工核验</small></div><span className="badge amber">待确认</span></div></div></section><section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>已通过的关键检查</h3></div><table className="activity-table"><tbody><tr><td>温控范围、控制精度、4K 与 H.265 参数有真实证据</td><td>知识库证据</td><td><span className="badge">通过</span></td></tr><tr><td>ISO 22000 证书在有效期内</td><td>有效期至 2027-06-18</td><td><span className="badge">通过</span></td></tr><tr><td>质保与故障响应时限满足要求</td><td>三年 / 30分钟 / 4小时</td><td><span className="badge">通过</span></td></tr></tbody></table></section></>;
}
