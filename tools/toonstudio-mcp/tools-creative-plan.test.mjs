import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { runToonStudioCli } from "./cli.mjs";
import { createToonStudioMcpEngine } from "./server.mjs";
import { createCreativePlanMcpTools } from "./tools-creative-plan.mjs";

const toolName = "studio.creative.plan";
const [tool] = createCreativePlanMcpTools();
const plan = (toolId, inputs, options = {}, extra = {}) => tool.handler({ toolId, inputs, options, ...extra });
const sourcePath = "apps/web/src/domains/creator/generative/creative-tools/";
const source = new URL("../../" + sourcePath, import.meta.url);

test("웹 제작 목록 31개를 같은 순서로 노출하고 작업실 안에서만 이동한다", async () => {
  const result = tool.handler();
  assert.equal(result.totalTools, 31);
  const text = await readFile(new URL("creative-tool-catalog.ts", source), "utf8");
  const ids = [...text.matchAll(/"id"\s*:\s*"([a-z-]+)"/gu)].map((match) => match[1]);
  assert.deepEqual(result.tools.map(({ id }) => id), ids);
  for (const [kind, count] of [["byok", 23], ["local", 3], ["workspace", 5]]) {
    assert.equal(result.tools.filter((entry) => entry.kind === kind).length, count);
  }
  for (const { id, kind, path } of result.tools) {
    assert.ok(path.startsWith("/studio/"));
    const selected = tool.handler({ toolId: id });
    assert.equal(selected.ok, true);
    assert.equal(selected.inputsChecked, false);
    assert.equal(selected.browser.path, path);
    assert.equal(selected.execution.transmitted, false);
    assert.equal(selected.execution.charged, false);
    if (kind !== "workspace") assert.equal(path, "/studio/generate?view=tools&tool=" + id);
  }
  assert.equal(tool.handler({ category: "workflow" }).tools[0].path, "/studio/mcp");
  assert.equal(plan("short-drama", {}).browser.billing, "check_workspace");
  assert.equal(plan("short-drama", { image: 1 }).ok, false);
  assert.equal(tool.handler({ category: "workflow", toolId: "clay-renderer" }).ok, false);
});

test("기기 내 입력의 경우의 수와 픽셀 제한, 카메라와 회전 옵션을 검사한다", () => {
  assert.equal(plan("clay-renderer", { sample: 1 }, { tone: "slate", durationSec: 8 }).browser.billing, "none");
  assert.ok(plan("clay-renderer", { glb: 1 }, { zoom: 100, yaw: 20 }).ok);
  assert.ok(plan("panorama", { image: 6 }, { fullWidth: 5792 }).ok);
  assert.ok(plan("panorama", { image: 1 }, { fov: 110 }).ok);
  assert.ok(plan("image-resize", { image: 1 }, { width: 4096, height: 4096, fit: "contain" }).ok);
  for (const result of [
    plan("panorama", { image: 2 }), plan("panorama", { image: 1 }, { fullWidth: 5 }),
    plan("clay-renderer", { sample: 1, glb: 1 }), plan("clay-renderer", { glb: 1 }, { durationSec: 6 }),
    plan("image-resize", { image: 1 }, { width: 4096, height: 4097 }), plan("image-resize", { image: 1 }, { layers: 2 }),
  ]) assert.equal(result.ok, false);
});

test("재창작·광고·교체와 이미지 수, 확장 여백, 원본·마스크 요구를 구별한다", () => {
  assert.ok(plan("product-swap", { image: 2 }, { count: 6 }).ok);
  assert.ok(plan("video-recreate", { video: 1, image: 8, audio: 3 }).ok);
  assert.ok(plan("video-dubbing", { video: 1, audio: 1 }).ok);
  assert.ok(plan("smart-edit", { image: 1, mask: 1 }, { count: 4 }).ok);
  assert.ok(plan("segment-edit", { video: 1, mask: 1 }, { frameRate: 24, videoStrength: 0.35 }).ok);
  for (const result of [
    plan("avatar-create", { image: 1 }), plan("video-dubbing", { audio: 1 }), plan("smart-edit", { image: 1 }),
    plan("product-swap", { image: 1 }), plan("product-swap", { image: 10 }, { count: 6 }),
    plan("product-ad", { video: 1 }), plan("video-recreate", { image: 1 }),
    plan("video-create", { audio: 1 }), plan("video-create", { video: 3, image: 9, audio: 1 }),
    plan("segment-edit", { video: 1, mask: 1 }, { videoStrength: 0.71 }),
    plan("image-expand", { image: 1 }, { expand: { left: 0, top: 0, right: 0, bottom: 0 } }),
    plan("image-expand", { image: 1 }, { expand: { left: 400 } }),
    plan("image-create", {}, { count: 0 }), plan("video-create", { video: 1 }, { seed: 1 }),
  ]) assert.equal(result.ok, false);
});

test("프레임 영상과 참조 영상의 옵션·입력 조건과 실제 제출 시 과금 가능성을 안내한다", () => {
  const frames = { mode: "frames" };
  const result = plan("video-create", { image: 2 }, { durationSec: 8, resolution: "1080p", seed: 3 }, frames);
  assert.equal(result.ok, true);
  assert.equal(result.browser.operation, "video-frames");
  assert.equal(result.browser.externalTransmission, "on_submit");
  assert.equal(result.browser.billing, "possible");
  assert.equal(result.nextInputs.prompt, "required");
  assert.equal(result.browser.path, "/studio/generate?view=tools&tool=video-create&creativeMode=frames");
  assert.equal(plan("video-create", { image: 1 }, {}, frames).ok, false);
  assert.equal(plan("video-create", { image: 2 }, { durationSec: 7 }, frames).ok, false);
  assert.equal(plan("video-create", { image: 2 }, { resolution: "1080p" }).ok, false);
  assert.equal(plan("video-recreate", { image: 2 }, {}, frames).ok, false);
});

test("MCP 목록과 CLI 목록·자동완성·호출·실패에 노출되고 환경 연결과 상태 파일은 사용하지 않는다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-plan-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const secret = "fixture.private.credential";
  let calls = 0;
  const options = {
    stateFile: join(directory, "state.json"), apiUrl: "https://example.invalid", remoteAiEnabled: true,
    env: { FAL_KEY: secret }, fetchImpl: () => { calls++; throw Error("외부 호출"); },
  };
  const engine = createToonStudioMcpEngine(options);
  const initial = JSON.stringify(engine.getState());
  const list = engine.handleJsonRpcRequest({ method: "tools/list" }).result.tools;
  assert.deepEqual(list.find((entry) => entry.name === toolName).annotations, {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  });
  for (const args of [
    { toolId: "//example.invalid" }, { toolId: "constructor" }, { toolId: "unknown" }, { toolId: "image-create", prompt: secret },
    { toolId: "image-create", costConfirmed: true }, { inputs: { image: 1 } }, { toolId: "image-create", apiKey: secret },
    { toolId: "image-create", options: { url: secret } }, { toolId: "image-recreate", inputs: { image: 1.5 } },
    { toolId: "image-create", inputs: [secret] }, JSON.parse('{"__proto__":{"toolId":"clay-renderer"}}'),
  ]) {
    const reply = engine.handleJsonRpcRequest({ method: "tools/call", params: { name: toolName, arguments: args } });
    assert.equal(reply.result.isError, true);
    assert.equal(reply.result.structuredContent.execution.aiExecuted, false);
    assert.equal(JSON.stringify(reply).includes(secret), false);
  }
  assert.equal(JSON.stringify(engine.getState()), initial);
  assert.ok(JSON.parse(runToonStudioCli(["list"], options).output).some((entry) => entry.name === toolName));
  assert.ok(runToonStudioCli(["completion", "bash"], options).output.includes(toolName));
  const call = (args) => runToonStudioCli(["call", toolName, "--state-file", options.stateFile, "--json", JSON.stringify(args)], options);
  assert.equal(JSON.parse(call({ toolId: "image-create" }).output).browser.kind, "byok");
  assert.equal(call({ toolId: "image-create", key: secret }).exitCode, 1);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("단독 복사본과 변조된 원본은 대체 데이터를 만들거나 코드를 평가하지 않는다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-plan-source-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tools = join(directory, "tools/toonstudio-mcp");
  const web = join(directory, sourcePath);
  await Promise.all([mkdir(tools, { recursive: true }), mkdir(web, { recursive: true })]);
  const target = join(tools, "tools-creative-plan.mjs");
  await copyFile(new URL("./tools-creative-plan.mjs", import.meta.url), target);
  const isolated = await import(pathToFileURL(target).href);
  const lookup = () => isolated.createCreativePlanMcpTools()[0].handler();
  assert.equal(lookup().error.code, "creative_catalog_unavailable");
  const [catalog, request] = await Promise.all(["creative-tool-catalog.ts", "creative-provider-request.ts"].map((name) => readFile(new URL(name, source), "utf8")));
  await writeFile(join(web, "creative-provider-request.ts"), request);
  const path = join(web, "creative-tool-catalog.ts");
  await writeFile(path, catalog.replace("부분 편집", "수정한 이름"));
  assert.equal(lookup().tools[0].title, "수정한 이름");
  for (const malformed of [
    catalog.replace("/studio/mcp", "//example.invalid"), catalog.replace('"smart-edit"', '"image-create"'),
    catalog.replace('"smart-edit"', '(globalThis.unexpectedPlanEvaluation = true)'),
  ]) {
    await writeFile(path, malformed);
    assert.equal(lookup().error.code, "creative_catalog_invalid");
    assert.equal(globalThis.unexpectedPlanEvaluation, undefined);
  }
});
