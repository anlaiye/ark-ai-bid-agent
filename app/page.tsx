import Link from "next/link";

const capabilities = [
  {
    index: "01",
    title: "企业知识资产化",
    description: "将资质、案例、产品参数和历史标书自动解析、切片、标注并沉淀为企业私有知识库。",
  },
  {
    index: "02",
    title: "招标要求结构化",
    description: "识别商务门槛、技术参数、交付要求、报价规则及否决条款，建立逐条响应矩阵。",
  },
  {
    index: "03",
    title: "双路 RAG 证据匹配",
    description: "向量语义检索与 2-gram 关键词检索并行，精准召回资质编号、型号与同类案例。",
  },
  {
    index: "04",
    title: "合规标书自动生成",
    description: "严格依据企业证据生成商务标、技术标、偏离表与报价清单，缺失内容绝不编造。",
  },
  {
    index: "05",
    title: "废标风险提前发现",
    description: "扫描资质有效期、参数负偏离、漏项、金额矛盾与格式错误，输出可执行风险报告。",
  },
  {
    index: "06",
    title: "历史经验持续复用",
    description: "人工修改与中标标书回充知识库，沉淀企业模板和业务 Skill，越用越懂企业。",
  },
];

const proofPoints = [
  ["90%", "重复内容可自动复用"],
  ["逐条", "招标要求均有证据出处"],
  ["私有", "企业敏感资料隔离存储"],
  ["可审计", "生成与修改全程留痕"],
];

export default function Home() {
  return (
    <main className="landing-shell">
      <nav className="landing-nav" aria-label="主导航">
        <Link className="brand" href="/">
          <span className="brand-mark">方</span>
          <span>方舟 AI</span>
        </Link>
        <div className="nav-links">
          <a href="#product">产品能力</a>
          <a href="#workflow">工作流程</a>
          <a href="#security">安全部署</a>
        </div>
        <Link className="button button-quiet" href="/dashboard">
          进入工作台
        </Link>
      </nav>

      <section className="hero-section">
        <div className="hero-copy">
          <div className="eyebrow"><span />企业级投标知识与合规自动化平台</div>
          <h1>把企业投标经验，<br /><em>变成可复用的 AI 生产力</em></h1>
          <p className="hero-lead">
            上传招标文件，自动匹配企业资质、项目案例和产品参数，生成有证据、可追溯、低风险的完整标书。
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" href="/dashboard">体验标书生成</Link>
            <a className="text-link" href="#workflow">查看工作流程 <span>→</span></a>
          </div>
          <div className="trust-row">
            <span>私有知识库</span><i />
            <span>证据级溯源</span><i />
            <span>人工终审闸门</span>
          </div>
        </div>

        <div className="hero-product" aria-label="方舟 AI 标书生成工作台预览">
          <div className="product-topbar">
            <div className="mini-brand"><span className="brand-mark small">方</span>方舟 AI</div>
            <div className="window-dots"><span /><span /><span /></div>
          </div>
          <div className="product-body">
            <aside className="mini-sidebar">
              <b>项目工作台</b>
              <span className="active">项目总览</span>
              <span>招标解析</span>
              <span>证据检索</span>
              <span>标书生成</span>
              <span>风险检测</span>
            </aside>
            <div className="mini-main">
              <div className="mini-heading">
                <div><small>当前项目</small><strong>智慧食堂综合管理平台</strong></div>
                <span className="status-badge">生成中 · 72%</span>
              </div>
              <div className="pipeline">
                {["文档解析", "混合检索", "资格校验", "结构生成"].map((item, i) => (
                  <div className={i < 3 ? "pipeline-step done" : "pipeline-step"} key={item}>
                    <span>{i < 3 ? "✓" : "4"}</span><small>{item}</small>
                  </div>
                ))}
              </div>
              <div className="evidence-card">
                <div className="evidence-head"><span>技术参数响应</span><b>证据覆盖率 94%</b></div>
                <div className="evidence-row"><span>食品留样柜温控范围</span><em>无偏离</em><b>3 条证据</b></div>
                <div className="evidence-row"><span>系统等保三级要求</span><em>无偏离</em><b>2 条证据</b></div>
                <div className="evidence-row risk"><span>驻场人员高级证书</span><em>待补充</em><b>缺少证据</b></div>
              </div>
              <div className="mini-footer"><span>商务标</span><span>技术标</span><span>偏离表</span><span>报价清单</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="proof-strip" aria-label="产品价值">
        {proofPoints.map(([value, label]) => (
          <div key={label}><strong>{value}</strong><span>{label}</span></div>
        ))}
      </section>

      <section className="content-section" id="product">
        <div className="section-heading">
          <span className="section-kicker">CORE CAPABILITIES</span>
          <h2>不是帮你“写文字”，而是帮你完成投标</h2>
          <p>从企业知识入库到标书定稿，全流程围绕真实证据和合规要求运行。</p>
        </div>
        <div className="capability-grid">
          {capabilities.map((item) => (
            <article className="capability-card" key={item.index}>
              <span className="capability-index">{item.index}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="workflow-section" id="workflow">
        <div className="workflow-copy">
          <span className="section-kicker light">YOUR RAG, PRODUCTIZED</span>
          <h2>把手搓 RAG，变成企业真正能用的工作流</h2>
          <p>保留你原有的双路检索优势，再补上招标约束解析、事实校验、模板装配与风险检测。</p>
          <Link className="button button-light" href="/dashboard">打开产品演示</Link>
        </div>
        <div className="rag-flow">
          <div className="flow-node source"><small>INPUT</small><b>招标要求</b><span>行业标签预过滤</span></div>
          <div className="flow-split">
            <div><small>01</small><b>向量语义检索</b><span>案例 · 方案 · 模糊需求</span></div>
            <div><small>02</small><b>2-gram 关键词检索</b><span>型号 · 证书 · 法规条款</span></div>
          </div>
          <div className="flow-node merge"><small>PROMISE.ALL</small><b>交替合并去重</b><span>证据重排与资格校验</span></div>
          <div className="flow-node result"><small>OUTPUT</small><b>逐条响应矩阵</b><span>生成内容 + 证据 + 风险</span></div>
        </div>
      </section>

      <section className="security-section" id="security">
        <div>
          <span className="section-kicker">SECURITY FIRST</span>
          <h2>企业资料留在企业里</h2>
          <p>支持云端轻量版、专属云与本地私有化部署，敏感资质、报价与项目数据按角色隔离。</p>
        </div>
        <div className="security-list">
          <span>RBAC 权限</span><span>凭证加密</span><span>证据溯源</span><span>完整审计</span>
        </div>
      </section>

      <footer className="landing-footer">
        <Link className="brand" href="/"><span className="brand-mark">方</span><span>方舟 AI</span></Link>
        <p>让每一次投标，都建立在企业真实能力之上。</p>
        <Link className="text-link" href="/dashboard">进入工作台 →</Link>
      </footer>
    </main>
  );
}
