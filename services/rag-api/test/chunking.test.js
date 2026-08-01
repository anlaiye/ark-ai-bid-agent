import test from "node:test";
import assert from "node:assert/strict";
import { charBigrams, chunkDocument } from "../src/chunking.js";

test("creates Chinese character bigrams", () => {
  assert.deepEqual(charBigrams("智慧食堂"), ["智慧", "慧食", "食堂"]);
});

test("keeps table blocks separately", () => {
  const chunks = chunkDocument(`技术方案正文。${"内容".repeat(220)}\n\n型号\t温度\nNY-01\t0-10℃`);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.at(-1).type, "table");
});
