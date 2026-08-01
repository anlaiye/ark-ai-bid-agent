"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";

type View = "overview" | "knowledge" | "projects" | "parse" | "generate" | "risk";
type DocumentItem = { name: string; type: string; meta: string; status: string };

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

  const initials = useMemo(() => displayName.slice(0, 1).toUpperCase(), [displayName]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const additions = Array.from(files).map((file) => ({
      name: file.name,
      type: file.name.split(".").pop()?.toUpperCase().slice(0, 3) ?? "FILE",
      meta: `待分类 · ${(file.size / 1024 / 1024).toFixed(1)} MB`,
      status: "处理中",
    }));
    setDocuments((current) => [...additions, ...current]);
    showToast(`已接收 ${files.length} 个文件，正在解析与切片`);

    const first = files[0];
    const form = new FormData();
    form.append("file", first);
    form.append("category", "待分类");
    try { await fetch("/api/documents", { method: "POST", body: form }); } catch { /* optimistic demo */ }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: projectName, industry }),
      });
    } catch { /* optimistic demo */ }
    showToast("项目已创建，招标文件解析任务已进入队列");
    setView("parse");
  }

  function advanceGeneration() {
    if (generationStep < 4) {
      setGenerationStep((step) => step + 1);
      showToast(["正在进行双路检索与证据重排", "正在逐条生成标书内容", "已完成生成，进入风险检查"][generationStep - 1]);
    } else {
      setView("risk");
      showToast("标书初稿已生成，发现 3 项需要人工确认");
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
            <div className="user-chip"><div className="avatar">{initials}</div><span>{displayName}</span></div>
          </div>
        </header>

        <div className="app-content">
          {view === "overview" && <Overview onNavigate={setView} />}
          {view === "knowledge" && <Knowledge documents={documents} onFiles={handleFiles} />}
          {view === "projects" && (
            <Projects projectName={projectName} setProjectName={setProjectName} industry={industry} setIndustry={setIndustry} onCreate={createProject} onNavigate={setView} />
          )}
          {view === "parse" && <Parse onNavigate={setView} />}
          {view === "generate" && <Generate step={generationStep} onAdvance={advanceGeneration} />}
          {view === "risk" && <Risk onToast={showToast} />}
        </div>
      </section>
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

function Knowledge({ documents, onFiles }: { documents: DocumentItem[]; onFiles: (files: FileList | null) => void }) {
  return (
    <>
      <div className="page-heading"><div><h2>企业知识资产</h2><p>管理生成标书时可引用的真实企业资料。</p></div><span className="badge">向量库运行正常</span></div>
      <div className="workspace-grid">
        <section className="panel">
          <div className="panel-head"><h3>资料上传与入库</h3><span className="badge">286 份文档</span></div>
          <label className="dropzone">
            <div><strong>拖拽企业资料到这里，或点击选择文件</strong><p>支持 PDF、Word、Excel 和扫描图片；系统将自动 OCR、切片和打标签。</p><input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" onChange={(e) => onFiles(e.target.files)} /></div>
          </label>
          <div className="doc-list">
            {documents.map((doc, index) => <div className="doc-row" key={`${doc.name}-${index}`}><div className="doc-icon">{doc.type}</div><div><b>{doc.name}</b><small>{doc.meta}</small></div><span>{doc.status}</span><span>•••</span></div>)}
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

function Projects({ projectName, setProjectName, industry, setIndustry, onCreate, onNavigate }: { projectName: string; setProjectName: (value: string) => void; industry: string; setIndustry: (value: string) => void; onCreate: (event: FormEvent<HTMLFormElement>) => void; onNavigate: (view: View) => void }) {
  return (
    <>
      <div className="page-heading"><div><h2>投标项目管理</h2><p>创建项目后，系统将自动建立解析、检索、生成和风控任务。</p></div></div>
      <div className="workspace-grid">
        <section className="panel"><div className="panel-head"><h3>新建投标项目</h3><span className="badge">步骤 1 / 2</span></div><form className="form-card" onSubmit={onCreate}>
          <div className="form-field"><label htmlFor="project-name">项目名称</label><input id="project-name" value={projectName} onChange={(e) => setProjectName(e.target.value)} required /></div>
          <div className="form-field"><label htmlFor="industry">适用行业</label><select id="industry" value={industry} onChange={(e) => setIndustry(e.target.value)}><option>高校食堂</option><option>园区后勤</option><option>智慧食安</option><option>弱电集成</option></select></div>
          <div className="form-field"><label htmlFor="tender-file">招标文件</label><input id="tender-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" /></div>
          <button className="button button-primary" type="submit">创建并开始解析</button>
        </form></section>
        <aside className="panel"><div className="panel-head"><h3>系统会自动完成</h3></div><div className="risk-list">
          {["识别商务与技术硬性要求", "生成逐条响应矩阵", "从企业知识库匹配证据", "校验资质有效期与技术参数", "创建标书生成任务"].map((item, index) => <div className="risk-item" key={item}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{item}</b><small>自动化步骤 {index + 1}</small></div><span>✓</span></div>)}
        </div></aside>
      </div>
      <section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>项目列表</h3><button onClick={() => onNavigate("overview")}>返回总览</button></div><table className="activity-table"><tbody><tr><td>某大学智慧食堂综合管理平台</td><td>高校食堂</td><td>08月15日截止</td><td><span className="badge">生成中</span></td></tr><tr><td>产业园区明厨亮灶系统升级</td><td>园区后勤</td><td>08月21日截止</td><td><span className="badge amber">待补资料</span></td></tr></tbody></table></section>
    </>
  );
}

function Parse({ onNavigate }: { onNavigate: (view: View) => void }) {
  const rows = [
    ["商务门槛", "投标人具有有效的 ISO 22000 认证", "ISO 22000 食品安全管理体系.pdf", "满足"],
    ["技术要求", "留样柜温度范围 0℃～10℃，精度 ±1℃", "食品留样柜产品参数表.xlsx", "满足"],
    ["人员要求", "项目负责人具有高级信息系统项目管理师", "未检索到有效证据", "风险"],
    ["业绩要求", "近三年具有 3 个高校同类项目", "检索到 5 个验收案例", "满足"],
    ["响应规则", "技术参数必须逐条应答，不允许负偏离", "已建立 126 条响应项", "已解析"],
  ];
  return <><div className="page-heading"><div><h2>招标要求解析结果</h2><p>某大学智慧食堂综合管理平台采购项目 · 共识别 126 条要求</p></div><button className="button button-primary" onClick={() => onNavigate("generate")}>进入标书生成</button></div><section className="panel"><div className="panel-head"><h3>逐条响应矩阵</h3><span className="badge amber">1 项高风险</span></div><table className="activity-table"><thead><tr><th>分类</th><th>招标要求</th><th>企业证据</th><th>结论</th></tr></thead><tbody>{rows.map((row) => <tr key={row[1]}><td>{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td><td><span className={row[3] === "风险" ? "badge red" : "badge"}>{row[3]}</span></td></tr>)}</tbody></table></section><div className="dashboard-grid"><section className="panel"><div className="panel-head"><h3>双路 RAG 召回情况</h3></div><div className="generation-flow"><div className="generation-step done"><small>VECTOR</small><b>向量语义检索</b><span>召回 238 条候选证据</span></div><div className="generation-step done"><small>2-GRAM</small><b>关键词检索</b><span>召回 94 条精确证据</span></div><div className="generation-step active"><small>RERANK</small><b>交替合并去重</b><span>保留 167 条有效证据</span></div><div className="generation-step done"><small>CHECK</small><b>资格校验</b><span>发现 3 个待确认项</span></div></div></section><aside className="callout"><h4>证据覆盖率 94%</h4><p>所有生成内容都将携带来源文档与页码。没有有效证据的要求将保持为空并标记风险，不允许模型自行补充。</p></aside></div></>;
}

function Generate({ step, onAdvance }: { step: number; onAdvance: () => void }) {
  const steps = [["01", "解析约束", "126 条要求"], ["02", "检索证据", "167 条证据"], ["03", "生成内容", "四类标书"], ["04", "合规检测", "逐条扫描"]];
  return <><div className="page-heading"><div><h2>标书生成中心</h2><p>系统仅依据经过校验的企业证据生成内容。</p></div><button className="button button-primary" onClick={onAdvance}>{step < 4 ? "继续下一步" : "完成生成并检测风险"}</button></div><div className="generation-flow">{steps.map((item, index) => <div className={`generation-step ${index + 1 < step ? "done" : index + 1 === step ? "active" : ""}`} key={item[0]}><small>{item[0]}</small><b>{item[1]}</b><span>{item[2]}</span></div>)}</div><div className="workspace-grid"><section className="panel"><div className="panel-head"><h3>标书实时预览</h3><span className="badge">证据模式已开启</span></div><div className="document-preview"><article className="paper-sheet"><h3>第三章　技术方案</h3><h4>3.1 项目总体理解</h4><p>针对本项目高校食堂食品安全数字化管理需求，我司拟建设覆盖食材溯源、明厨亮灶、智能留样、日常巡检与风险预警的一体化管理平台。</p><span className="source-tag">来源：智慧食堂综合管理平台技术方案.docx · P12</span><h4>3.2 食品留样设备响应</h4><p>所投智能食品留样柜支持 0℃～10℃ 温度范围，温度控制精度为 ±1℃，满足招标文件第五章第 4.2.3 条要求，无偏离。</p><span className="source-tag">来源：食品留样柜产品参数表.xlsx · 参数表第 8 行</span></article></div></section><aside><div className="panel"><div className="panel-head"><h3>生成模块</h3></div><div className="risk-list">{["商务标 · 82%", "技术标 · 68%", "偏离表 · 100%", "报价清单 · 待确认"].map((item) => <div className="risk-item" key={item}><span className="risk-dot" style={{ background: "#1d63ed" }} /><div><b>{item}</b><small>自动保存版本</small></div><span>→</span></div>)}</div></div><div className="callout" style={{ marginTop: 14 }}><h4>事实边界保护</h4><p>没有被知识库证据支持的资质、业绩与参数不会进入标书，缺失内容将被显式标红。</p></div></aside></div></>;
}

function Risk({ onToast }: { onToast: (message: string) => void }) {
  return <><div className="page-heading"><div><h2>提交前风险报告</h2><p>扫描完成 · 发现 1 项高风险、2 项待确认。</p></div><button className="button button-primary" onClick={() => onToast("风险报告与标书文件包已加入导出队列")}>导出完整文件包</button></div><div className="risk-summary"><div className="metric-card"><small>高风险</small><div className="metric-value" style={{ color: "#d84444" }}>1</div><span className="warn">必须处理后才能定稿</span></div><div className="metric-card"><small>待确认</small><div className="metric-value" style={{ color: "#b8781e" }}>2</div><span className="warn">建议人工复核</span></div><div className="metric-card"><small>已通过检查</small><div className="metric-value">123</div><span>占全部条款 97.6%</span></div></div><section className="panel"><div className="panel-head"><h3>风险明细</h3><span className="badge red">终审闸门未通过</span></div><div className="risk-list"><div className="risk-item"><span className="risk-dot high" /><div><b>缺少项目负责人高级信息系统项目管理师证书</b><small>招标文件 P18 · 商务资格条件第 6 条 · 未检索到有效企业证据</small></div><span className="badge red">高风险</span></div><div className="risk-item"><span className="risk-dot" /><div><b>报价清单中“智能留样柜”价格需要人工确认</b><small>知识库最近一次报价距今 178 天，系统未自动沿用</small></div><span className="badge amber">待确认</span></div><div className="risk-item"><span className="risk-dot" /><div><b>ISO 9001 证书将在履约期内到期</b><small>当前证书有效期至 2026-10-13，建议补充续期承诺</small></div><span className="badge amber">待确认</span></div></div></section><section className="panel" style={{ marginTop: 16 }}><div className="panel-head"><h3>已通过的关键检查</h3></div><table className="activity-table"><tbody><tr><td>所有技术参数已按原条目顺序逐条响应</td><td>126 / 126</td><td><span className="badge">通过</span></td></tr><tr><td>公司名称、项目编号与日期保持一致</td><td>全文件扫描</td><td><span className="badge">通过</span></td></tr><tr><td>分项报价合计与总价一致</td><td>待报价确认后复算</td><td><span className="badge amber">条件通过</span></td></tr></tbody></table></section></>;
}
