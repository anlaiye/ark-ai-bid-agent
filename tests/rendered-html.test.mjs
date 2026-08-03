import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ships the 方舟 AI product instead of the disposable starter", async () => {
  const [page, layout] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /方舟 AI/);
  assert.match(layout, /方舟 AI｜企业投标知识与合规自动化平台/);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview|Your site is taking shape/);
});

test("keeps onboarding, scoring, generation and risk in one real workflow", async () => {
  const [dashboard, proxyRoute] = await Promise.all([
    readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/rag/[...path]/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(dashboard, /使用帮助/);
  assert.match(dashboard, /label: "评分对标"/);
  assert.match(dashboard, /projectInfo/);
  assert.match(dashboard, /scoringCriteria/);
  assert.match(dashboard, /保守预计得分/);
  assert.match(dashboard, /废标风险检测/);
  assert.match(dashboard, /继续：评分对标/);
  assert.match(dashboard, /主体名称冲突/);
  assert.match(dashboard, /严格通过检查/);
  assert.match(dashboard, /module-selector/);
  assert.match(dashboard, /topbar-help/);
  assert.match(dashboard, /资质有效期提醒/);
  assert.match(dashboard, /系统设置/);
  assert.match(dashboard, /VERSION SNAPSHOT/);
  assert.match(dashboard, /保存并重新计算/);
  assert.match(dashboard, /process\.env\.NEXT_PUBLIC_ORGANIZATION_NAME/);
  assert.match(dashboard, /示例企业有限公司/);
  assert.match(proxyRoute, /export const PUT = proxy/);
});
