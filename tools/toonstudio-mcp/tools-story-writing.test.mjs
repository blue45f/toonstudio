import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createStoryWritingMcpTools } from "./tools-story-writing.mjs";
import { createLocalTextHost } from "./local-text-host.mjs";
import { STORY_TOOL_PRESETS } from "../../packages/contracts/src/studio-story-tool-catalog.mjs";
import { normalizeStoryToolInput } from "../../packages/contracts/src/studio-story-tool-input.mjs";
import { buildStoryToolPrompt } from "../../packages/contracts/src/studio-story-tool-prompts.mjs";

const input = { presetId: "story-idea", language: "ko", values: { genre: "미스터리", seed: "사라진 역의 편지" } };
const tool = (name, options) => createStoryWritingMcpTools(options).find((entry) => entry.name === name);

test("작화 목록은 제작의 원문 유지와 17언어를 함께 알리되 집필 입력에 auto를 허용하지 않는다", () => {
  const styles = tool("studio.comic.list_styles").handler({});
  assert.equal(styles.ok, true);
  assert.equal(styles.dialogueLanguages.length, 18);
  assert.equal(styles.dialogueLanguages[0].id, "auto");
  assert.equal(new Set(styles.dialogueLanguages.map(language => language.id)).size, 18);
  assert.equal(styles.execution.aiExecuted, false);
  assert.equal(tool("studio.story.prepare_prompt").handler({ ...input, language: "auto" }).ok, false);
});

test("기본 집필 도구는 읽기 전용 3종이며 공용 65개와 17언어를 노출한다", () => {
  const tools = createStoryWritingMcpTools();
  assert.equal(tools.length, 3);
  assert.equal(tools.every((entry) => entry.annotations.readOnlyHint), true);
  const result = tool("studio.story.list_presets").handler({});
  assert.equal(result.totalPresets, 65);
  assert.equal(result.languages.length, 17);
  assert.deepEqual(result.presets.map((preset) => preset.id), STORY_TOOL_PRESETS.map((preset) => preset.id));
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(tool("studio.comic.list_styles").handler({}).styles.length, 23);
});

test("분류와 검색을 조합하고 알 수 없는 필터를 조용히 무시하지 않는다", () => {
  const list = tool("studio.story.list_presets");
  const filtered = list.handler({ category: "story-ideas", query: "romance" });
  assert.equal(filtered.ok, true);
  assert.ok(filtered.presets.length > 0);
  assert.equal(filtered.presets.every((preset) => preset.categoryId === "story-ideas"), true);
  assert.equal(list.handler({ category: "missing" }).ok, false);
  assert.equal(list.handler({ query: 10 }).ok, false);
  assert.equal(list.handler({ token: "invalid-field" }).ok, false);
});

test("준비 프롬프트는 웹 공용 컴파일 결과와 같고 실행·저장을 주장하지 않는다", () => {
  const normalized = normalizeStoryToolInput(input.presetId, { language: input.language, values: input.values });
  assert.equal(normalized.ok, true);
  const result = tool("studio.story.prepare_prompt").handler(input);
  assert.equal(result.ok, true);
  assert.deepEqual(result.prompt, buildStoryToolPrompt(normalized.value));
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.persistence.status, "not_requested");
});

test("비밀값은 준비 응답과 모델 입력에서 가리고 긴 원고는 자르지 않는다", () => {
  const fake = ["sk", "fictionalWritingFixtureCredential123456"].join("-");
  const prepare = tool("studio.story.prepare_prompt");
  const redacted = prepare.handler({ ...input, values: { seed: `이야기의 예시 credential=${fake}` } });
  assert.equal(redacted.ok, true);
  assert.equal(JSON.stringify(redacted).includes(fake), false);
  assert.equal(redacted.inputRedacted, true);
  assert.equal(prepare.handler({ ...input, values: { seed: "가".repeat(1_501) } }).ok, false);
  assert.equal(prepare.handler({ ...input, values: { unknown: "원문" } }).ok, false);
  assert.equal(prepare.handler({ ...input, language: "unsupported" }).ok, false);
});

test("이스케이프 후 커진 프롬프트를 준비·실행 양쪽에서 모델 호출 없이 거절한다", async () => {
  const input = { presetId: "comic-script", language: "ko", values: { premise: "\u0000".repeat(4_000) } };
  const prepared = tool("studio.story.prepare_prompt").handler(input);
  assert.equal(prepared.ok, false); assert.equal(prepared.error.code, "prompt_limit");
  assert.equal(prepared.error.part, "user"); assert.equal(prepared.execution.aiExecuted, false);
  let calls = 0;
  const executed = await tool("studio.story.generate_text", { localTextHost: { generate: async () => { calls++; } } })
    .handler({ ...input, operationId: "prompt-length-001" });
  assert.equal(executed.error.code, "prompt_limit"); assert.equal(calls, 0);
  assert.equal(input.values.premise.length, 4_000);
});

test("로컬 프리셋 실행의 중복 ID는 같은 원장을 사용하고 새 입력은 충돌한다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-story-writing-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let calls = 0;
  const host = createLocalTextHost({ stateFile: join(directory, "state.json"),
    env: { TOONSTUDIO_LOCAL_AI_PAIR_TOKEN: ["fixture", "pair"].join("-"), TOONSTUDIO_LOCAL_AI_MODEL: "fixture-model" },
    fetchImpl: async () => {
      calls++;
      return Response.json({ done: true, model: "fixture-model", message: { role: "assistant", content: "빈 역의 시계가 편지에 적힌 시간에 멈춘다." } });
    },
  });
  const execute = tool("studio.story.generate_text", { localTextHost: host });
  const first = await execute.handler({ ...input, operationId: "story-prepare-001" });
  const replay = await execute.handler({ ...input, operationId: "story-prepare-001" });
  assert.equal(first.execution.aiExecuted, true);
  assert.equal(first.persistence.status, "saved");
  assert.equal(replay.replayed, true);
  assert.equal(calls, 1);
  assert.equal((await execute.handler({ ...input, operationId: "story-prepare-001", values: { seed: "다른 이야기" } })).error.code, "operation_conflict");
  assert.equal(calls, 1);
});

test("엔진 점검 모드와 잘못된 프리셋 입력은 모델 호출·기기 원장을 만들지 않는다", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-story-writing-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let calls = 0;
  const host = createLocalTextHost({ stateFile: join(directory, "state.json"), env: {}, fetchImpl: async () => { calls++; throw Error("unexpected"); } });
  const execute = tool("studio.story.generate_text", { localTextHost: host, dryRun: true });
  const result = await execute.handler({ ...input, operationId: "story-prepare-002", dryRun: false });
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.execution.status, "prepared");
  assert.equal((await execute.handler({ ...input, operationId: "story-prepare-003", language: "wrong" })).ok, false);
  assert.equal((await execute.handler({ ...input, operationId: "story-prepare-003", dryRun: "false" })).ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), []);
});

async function copyStandaloneTools(t) {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-writing-standalone-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const toolDirectory = join(directory, "tools", "toonstudio-mcp");
  await cp(fileURLToPath(new URL(".", import.meta.url)), toolDirectory, { recursive: true });
  return { directory, toolDirectory };
}

test("단독 복사본은 48종 목록을 유지하고 계약 없는 준비·실행을 원문 노출 없이 거절한다", async (t) => {
  const { directory, toolDirectory } = await copyStandaloneTools(t);
  const { createToonStudioMcpEngine } = await import(pathToFileURL(join(toolDirectory, "server.mjs")).href);
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  assert.equal(createToonStudioMcpEngine().handleJsonRpcRequest(list).result.tools.length, 48);
  let calls = 0;
  const engine = createToonStudioMcpEngine({ stateFile: join(directory, "state.json"),
    localTextHost: { generate: async () => { calls++; throw Error("unexpected-model-call"); } },
  });
  assert.equal(engine.handleJsonRpcRequest(list).result.tools.length, 50);
  for (const [name, args] of [
    ["studio.story.list_presets", {}],
    ["studio.story.prepare_prompt", input],
    ["studio.comic.list_styles", {}],
    ["studio.story.generate_text", { ...input, operationId: "standalone-writing-001" }],
  ]) {
    const reply = await engine.handleJsonRpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
    assert.equal(reply.result.isError, true);
    assert.equal(reply.result.structuredContent.error.code, "writing_contract_unavailable");
    assert.deepEqual(reply.result.structuredContent.execution, { status: "failed", kind: "none", aiExecuted: false });
    assert.equal(JSON.stringify(reply).includes(input.values.seed), false);
  }
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), ["tools"]);
});

test("공용 계약의 구문 오류를 단독 복사본의 계약 부재로 숨기지 않는다", async (t) => {
  const { directory, toolDirectory } = await copyStandaloneTools(t);
  const contractDirectory = join(directory, "packages", "contracts", "src");
  await mkdir(contractDirectory, { recursive: true });
  for (const name of ["studio-story-tool-catalog", "studio-story-tool-input", "studio-story-tool-prompts", "studio-comic-art-styles"]) {
    await cp(new URL(`../../packages/contracts/src/${name}.mjs`, import.meta.url), join(contractDirectory, `${name}.mjs`));
  }
  await writeFile(join(contractDirectory, "studio-story-tool-catalog.mjs"), "export const = invalid;");
  await assert.rejects(import(pathToFileURL(join(toolDirectory, "tools-story-writing.mjs")).href), SyntaxError);
});
