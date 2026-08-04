# 招标结构化抽取规范

## 顶层对象

```json
{
  "project": {},
  "bid_decision": {},
  "requirements": [],
  "scoring": [],
  "risks": [],
  "evidence": [],
  "manual_checks": []
}
```

## project

至少包含：

- `name`：项目名称；
- `project_no`：项目编号，未知为 `unknown`；
- `buyer`：采购人；
- `industry`：行业；
- `budget`：预算金额与币种；
- `bid_deadline`：投标截止时间，ISO 8601；
- `deposit`：保证金金额与截止时间；
- `platform`：报名或投标平台；
- `source_files`：招标文件清单。

## requirements

每条要求使用：

```json
{
  "id": "Q-001",
  "category": "qualification",
  "source_text": "招标原文",
  "source_location": "招标文件.pdf 第 12 页",
  "mandatory": true,
  "response_order": 1,
  "status": "insufficient_evidence",
  "response": "我方响应或待补说明",
  "evidence_ids": [],
  "missing_materials": ["证明材料"],
  "owner": "商务"
}
```

`category` 取值：`qualification`、`technical`、`delivery`、`pricing`、`format`、`commercial`。

`status` 取值：`met`、`positive_deviation`、`negative_deviation`、`insufficient_evidence`、`not_applicable`。

## scoring

每条评分项包含：

- `id`、`source_text`、`source_location`；
- `max_score`、`estimated_score`；
- `evidence_ids`、`gap`、`action`；
- `calculation_note`：说明计分条件，避免重复计分。

## evidence

每条企业证据包含：

- `id`、`type`、`title`、`owner_entity`；
- `source_file`、`source_location`、`excerpt`；
- `retrieval_route`：`vector`、`keyword` 或 `both`；
- `valid_from`、`valid_until`；
- `confidence`：0 到 1；
- `verified`：是否经人工或可靠规则确认。

## 抽取规则

- 保留招标文件原顺序和原文，不用概括替换原始要求。
- 表格中的每一行参数或评分条件都应形成独立条目。
- 数值必须保留单位、范围、比较符号和容差。
- 对冲突条款分别记录，并增加高风险人工复核项。
- 页码无法稳定获取时记录章节、表名、工作表和单元格范围。
