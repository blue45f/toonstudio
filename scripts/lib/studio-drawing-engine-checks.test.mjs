import assert from "node:assert/strict";
import { runDrawingEngineChecks } from "./studio-drawing-engine-checks.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("브라우저 하나의 실패가 다른 브라우저 검사를 막지 않는다", async () => {
  const order = [];
  const errors = await runDrawingEngineChecks(["chromium", "firefox", "webkit"], (engine) => {
    order.push(engine);
    if (engine === "chromium") throw new Error("render failed");
    if (engine === "webkit") throw "storage unavailable";
  });
  assert.deepEqual(order, ["chromium", "firefox", "webkit"]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^chromium: Error: render failed/u);
  assert.equal(errors[1], "webkit: storage unavailable");
});

test("모든 브라우저가 성공하면 실패 기록이 없다", async () => {
  assert.deepEqual(await runDrawingEngineChecks(["chromium", "firefox", "webkit"], () => {}), []);
});
