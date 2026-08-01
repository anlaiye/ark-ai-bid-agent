# 挪亚 AI 招标助手

面向工程、后勤和软硬件服务商的企业私有知识库与标书生成系统。

## 当前真实能力

- PDF、DOCX、Excel、CSV、TXT 文档解析
- 300–500 字文本切片，表格独立切片
- `bge-small-zh` 生成 512 维向量并写入 pgvector
- 行业、资料类型、产品类型和有效期标签
- 向量语义检索与 2-gram 关键词检索并行
- 交替合并去重与证据来源保留
- Qwen 招标要求提取 + 硬性规则防漏项扫描
- 逐条资格判断、负偏离与证据不足提示
- 商务标、技术标、偏离表和报价清单初稿
- Excel 响应矩阵和 Word 标书初稿导出

## 与其他 Docker 项目的隔离

本项目使用独立 Compose 项目 `nuoya-ai`：

- PostgreSQL 映射端口：`54329`
- Redis 映射端口：`63799`
- PostgreSQL 数据卷：`nuoya-ai_nuoya_pg_data`
- Redis 数据卷：`nuoya-ai_nuoya_redis_data`

不会连接或修改其他项目的 PostgreSQL、Redis 或数据卷。停止服务时使用 `docker compose down`，不要附加 `-v`，即可保留本项目数据。

## 本地启动

环境要求：Docker Desktop、Node.js 22+、Ollama，以及本机已有的 `bge-small-zh` 和 `qwen2.5` 模型。

```bash
cp .env.example .env
npm run infra:up
npm --prefix services/rag-api install
npm run rag:dev
```

另开一个终端启动网站：

```bash
npm run dev
```

浏览器打开网站显示的本地地址，进入工作台。右上角显示“本地 RAG 已连接”时，即为真实处理模式。

## 操作顺序

1. 进入“企业知识库”，上传企业资质、项目案例、产品参数和技术方案。
2. 进入“投标项目”，上传一份真实招标文件。
3. 检查系统提取的逐条招标要求与硬性条款。
4. 进入“标书生成”，启动双路检索、证据校验和内容生成。
5. 在“风险检测”中查看负偏离，并下载 Excel 响应矩阵和 Word 初稿。

## 服务地址

- 前端：开发服务器输出的本地地址
- RAG API：`http://127.0.0.1:8787`
- 健康检查：`http://127.0.0.1:8787/health`
- PostgreSQL：`127.0.0.1:54329`
- Redis：`127.0.0.1:63799`

## 仍待补齐

- 扫描件 OCR 与图片文字识别
- 招标原始 Word/Excel 模板的无损回填
- 企业用户、角色权限和正式审计后台
- 任务队列、取消、重试与实时进度
- 多企业租户隔离和生产环境密钥管理
- 规则库管理及标准化离线评测集

线上网站仍是产品展示与演示入口；真实企业资料默认只在本机 RAG 服务中处理。
