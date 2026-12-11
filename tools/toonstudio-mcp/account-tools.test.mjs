import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { createAccountHost } from "./account-host.mjs";
import { createAccountMcpTools } from "./account-tools.mjs";
import { createToonStudioMcpEngine } from "./server.mjs";
import { runToonStudioCli } from "./cli.mjs";
import { normalizeStoryToolInput } from "../../packages/contracts/src/studio-story-tool-input.mjs";
import { buildStoryToolPrompt } from "../../packages/contracts/src/studio-story-tool-prompts.mjs";

const input = { operationId: "account-writing-0001", presetId: "story-idea", language: "ko",
  values: { genre: "미스터리", seed: "사라진 정거장의 편지" }, maxCredits: 3 };
const credential = ["fixture", "signed", "session"].join(".");
const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

test("기본 48·로컬 50개를 유지하고 명시 account 모드에만 8개를 추가한다", () => {
  const accountHost = createAccountHost({ env: {} });
  const localTextHost = { generate: () => { throw new Error("unexpected"); } };
  assert.equal(createToonStudioMcpEngine().tools.length, 48);
  assert.equal(createToonStudioMcpEngine({ localTextHost }).tools.length, 50);
  const account = createToonStudioMcpEngine({ accountHost });
  assert.equal(account.tools.length, 56);
  assert.equal(account.tools.filter(tool => tool.name.startsWith("studio.account.")).length, 8);
  assert.equal(createToonStudioMcpEngine({ localTextHost, accountHost }).tools.length, 58);
  assert.equal(createAccountMcpTools().length, 0);
});

test("계정 집필도 웹·준비 도구와 같은 프롬프트를 실제 호스트에 넘긴다", async () => {
  const calls = [];
  const tools = createAccountMcpTools({ generate: async args => { calls.push(args); return { ok: true, execution: { status: "completed", aiExecuted: true } }; } });
  const tool = tools.find(tool => tool.name === "studio.account.generate_text");
  const result = await tool.handler(input);
  assert.equal(result.execution.aiExecuted, true);
  const normalized = normalizeStoryToolInput(input.presetId, { language: input.language, values: input.values });
  assert.equal(normalized.ok, true);
  const prompt = buildStoryToolPrompt(normalized.value);
  assert.deepEqual(calls, [{ operationId: input.operationId, system: prompt.system, user: prompt.user, maxCredits: 3, dryRun: false }]);
  assert.ok(tool.inputSchema.required.includes("maxCredits"));
  assert.equal(tool.annotations.readOnlyHint, false);
  for (const bad of [{ ...input, presetId: "missing" }, { ...input, values: { arbitrary: "unknown" } },
    { ...input, sessionToken: credential }, { ...input, dryRun: "false" }]) assert.equal((await tool.handler(bad)).ok, false);
  assert.equal(calls.length, 1);
});

test("엔진 점검 모드는 account 읽기·쓰기에도 강제되고 AI 실행 성공으로 표시하지 않는다", async t => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-account-tools-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let calls = 0;
  const host = createAccountHost({ stateFile: join(directory, "state.json"), env: {}, fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
  const engine = createToonStudioMcpEngine({ accountHost: host, dryRun: true });
  for (const [name, args] of [["studio.account.status", {}], ["studio.account.generate_text", { ...input, dryRun: false }]]) {
    const result = (await engine.handleJsonRpcRequest(rpc(name, args))).result.structuredContent;
    assert.equal(result.execution.status, "prepared");
    assert.equal(result.execution.aiExecuted, false);
    assert.equal(result.accountVerified, false);
  }
  assert.equal((await engine.handleJsonRpcRequest(rpc("studio.account.generate_text", { ...input, maxCredits: undefined }))).result.isError, true);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("CLI 목록·설정 생성은 계정에 접속하지 않고 자격은 설정 JSON에 넣지 않는다", () => {
  let calls = 0;
  const options = { env: { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: credential }, fetchImpl: async () => { calls++; throw new Error("unexpected"); } };
  assert.equal(JSON.parse(runToonStudioCli(["list"], options).output).length, 48);
  assert.equal(JSON.parse(runToonStudioCli(["list", "--account"], options).output).length, 56);
  assert.equal(JSON.parse(runToonStudioCli(["list", "--account", "--local-ai"], options).output).length, 58);
  for (const client of ["claude", "cursor", "gemini", "codex", "antigravity"]) {
    const result = runToonStudioCli(["mcp-config", "--client", client, "--account"], options);
    assert.equal(result.exitCode, 0);
    assert.ok(result.output.includes("--account"));
    assert.equal(result.output.includes(credential), false);
    assert.equal(result.output.includes("TOONSTUDIO_ACCOUNT_SESSION_TOKEN"), false);
  }
  assert.equal(runToonStudioCli(["list", "--account", "--api-url", "https://example.invalid"], options).exitCode, 1);
  const report = JSON.parse(runToonStudioCli(["doctor", "--account"], options).output);
  assert.equal(report.localStack.zeroBillGuaranteed, false);
  assert.deepEqual(report.accountMode, { enabled: true, accountVerified: false, maxCreditsRequired: true });
  assert.equal(calls, 0);
});

test("기본 플러그인의 계정·비밀값·외부망 권한을 추가하지 않는다", async () => {
  const plugin = JSON.parse(await readFile(new URL("./plugin.json", import.meta.url), "utf8"));
  assert.equal(JSON.stringify(plugin).includes("studio.account."), false);
});

test("독립 복사본은 기존 도구를 유지하고 공용 계정 계약이 없으면 준비도 거절한다", async t => {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-account-standalone-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const toolsDirectory = join(directory, "tools", "toonstudio-mcp");
  await cp(fileURLToPath(new URL(".", import.meta.url)), toolsDirectory, { recursive: true });
  const { createAccountHost: createStandaloneHost } = await import(pathToFileURL(join(toolsDirectory, "account-host.mjs")).href);
  const { createToonStudioMcpEngine: createStandaloneEngine } = await import(pathToFileURL(join(toolsDirectory, "server.mjs")).href);
  let calls = 0;
  const host = createStandaloneHost({ env: { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: credential },
    stateFile: join(directory, "state.json"), fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
  assert.equal(createStandaloneEngine().tools.length, 48);
  const engine = createStandaloneEngine({ accountHost: host });
  assert.equal(engine.tools.length, 56);
  for (const args of [{}, { dryRun: true }]) {
    const reply = await engine.handleJsonRpcRequest(rpc("studio.account.status", args));
    assert.equal(reply.result.structuredContent.error.code, "account_contract_unavailable");
    assert.equal(reply.result.structuredContent.execution.aiExecuted, false);
  }
  const result = await engine.handleJsonRpcRequest(rpc("studio.account.generate_text", input));
  assert.equal(result.result.structuredContent.error.code, "writing_contract_unavailable");
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), ["tools"]);
});
