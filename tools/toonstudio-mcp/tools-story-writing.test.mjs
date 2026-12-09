import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStoryWritingMcpTools } from "./tools-story-writing.mjs";
import { createLocalTextHost } from "./local-text-host.mjs";
import { STORY_TOOL_PRESETS } from "../../packages/contracts/src/studio-story-tool-catalog.mjs";
import { normalizeStoryToolInput } from "../../packages/contracts/src/studio-story-tool-input.mjs";
import { buildStoryToolPrompt } from "../../packages/contracts/src/studio-story-tool-prompts.mjs";

const input = { presetId: "story-idea", language: "ko", values: { genre: "미스터리", seed: "사라진 역의 편지" } };
const tool = (name, options) => createStoryWritingMcpTools(options).find((entry) => entry.name === name);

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
