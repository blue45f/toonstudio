import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, open, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createLocalTextHost } from "./local-text-host.mjs";
import { createLocalTextLedger } from "./local-text-ledger.mjs";
import { createToonStudioMcpEngine } from "./server.mjs";
import { runToonStudioCli } from "./cli.mjs";
import { startGpuBridgeServer } from "../../packages/toonstudio-cli/src/commands/gpu-bridge-server.mjs";

const pairToken = ["fixture", "pairing", "credential"].join("-");
const baseEnv = { TOONSTUDIO_LOCAL_AI_PAIR_TOKEN: pairToken, TOONSTUDIO_LOCAL_AI_MODEL: "fixture-model" };
const input = { operationId: "story-operation-01", system: "한국어로 다음 장면을 작성하세요.", user: "우주 정거장에서 편지를 발견한다." };
const generated = { done: true, model: "fixture-model", message: { role: "assistant", content: "편지 속 좌표를 따라 관측실로 향한다." } };

async function setup(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-local-writing-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const stateFile = join(directory, "state.json");
  const config = { env: baseEnv, stateFile, fetchImpl: async () => Response.json(generated), ...options };
  return { host: createLocalTextHost(config), config, directory, stateFile };
}

test("기본 플러그인은 로컬 실행 도구를 노출하지 않고 명시 호스트만 도구를 등록한다", async (t) => {
  assert.equal(createToonStudioMcpEngine().tools.some((tool) => tool.name === "studio.ai.generate_text"), false);
  const { host } = await setup(t);
  const engine = createToonStudioMcpEngine({ localTextHost: host });
  const response = await engine.handleJsonRpcRequest({
    jsonrpc: "2.0", id: 5, method: "tools/call",
    params: { name: "studio.ai.generate_text", arguments: { ...input, user: "" } },
  });
  assert.equal(response.result.isError, true);
  assert.equal(response.result.structuredContent.execution.aiExecuted, false);
});

test("dry-run은 페어링·모델 설정이 없어도 전송과 실행 기록을 만들지 않는다", async (t) => {
  let calls = 0;
  const { host, directory } = await setup(t, { env: {}, fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
  const result = await host.generate({ ...input, dryRun: true });
  assert.equal(result.execution.status, "prepared");
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("엔진 dry-run은 외부에서 주입한 실행 호스트에도 적용되고 잘못된 입력을 허용하지 않는다", async (t) => {
  let calls = 0;
  const { host, directory } = await setup(t, { fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
  const engine = createToonStudioMcpEngine({ dryRun: true, localTextHost: host });
  const call = (args) => engine.handleJsonRpcRequest({
    jsonrpc: "2.0", id: 1, method: "tools/call",
    params: { name: "studio.ai.generate_text", arguments: args },
  });
  const result = await call({ ...input, dryRun: false });
  assert.equal(result.result.structuredContent.execution.status, "prepared");
  assert.equal(result.result.structuredContent.execution.aiExecuted, false);
  assert.equal((await call({ ...input, dryRun: "false" })).result.isError, true);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("자격 증명 누락·비루프백·리다이렉트 대상·잘못된 입력은 전송 전에 차단한다", async (t) => {
  let calls = 0;
  for (const env of [
    {}, { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: "https://example.invalid" },
    { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: "http://127.0.0.1:48124/other" },
    { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: "http://user@127.0.0.1:48124" },
    { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: "http://127.0.0.1:48124/?redirect=1" },
  ]) {
    const { host } = await setup(t, { env, fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
    assert.equal((await host.generate(input)).ok, false);
  }
  const { host } = await setup(t, { fetchImpl: async () => { calls++; throw new Error("unexpected"); } });
  for (const invalid of [
    { ...input, operationId: "../ledger" }, { ...input, user: "a".repeat(12_001) },
    { ...input, system: "" }, { ...input, token: pairToken }, { ...input, dryRun: "false" },
  ]) assert.equal((await host.generate(invalid)).ok, false);
  assert.equal(calls, 0);
});

test("같은 실행 ID의 동시 호출·재시작은 결과를 재사용하고 다른 입력은 충돌한다", async (t) => {
  let calls = 0;
  const { host, config } = await setup(t, { fetchImpl: async (_url, request) => {
    calls++;
    assert.equal(request.redirect, "error");
    assert.equal(request.credentials, "omit");
    assert.equal(request.headers["X-ToonStudio-Pair-Token"], pairToken);
    assert.equal(JSON.parse(request.body).stream, false);
    return Response.json(generated);
  } });
  const responses = await Promise.all([host.generate(input), host.generate(input)]);
  assert.equal(calls, 1);
  assert.equal(responses[0].execution.aiExecuted, true);
  assert.deepEqual(responses[0].result, { text: generated.message.content });
  assert.equal(responses[0].persistence.status, "saved");
  const restarted = createLocalTextHost(config);
  assert.equal((await restarted.generate(input)).replayed, true);
  assert.equal((await restarted.generate({ ...input, user: "다른 원고" })).error.code, "operation_conflict");
  assert.equal(calls, 1);
});

test("서로 다른 호스트의 배타적 실행 기록도 중복 추론을 막는다", async (t) => {
  let calls = 0;
  const { host, config } = await setup(t, { fetchImpl: async () => { calls++; return Response.json(generated); } });
  const second = createLocalTextHost(config);
  const responses = await Promise.all([host.generate(input), second.generate(input)]);
  assert.equal(calls, 1);
  assert.ok(responses.some((value) => value.execution.status === "completed"));
  assert.ok(responses.every((value) => ["completed", "unknown"].includes(value.execution.status)));
});

test("전송 전 기록 실패는 모델을 호출하지 않는다", async (t) => {
  let calls = 0;
  const { host } = await setup(t, {
    ledger: { reserve: async () => { throw new Error("disk"); }, complete: async () => {} },
    fetchImpl: async () => { calls++; return Response.json(generated); },
  });
  assert.equal((await host.generate(input)).error.code, "operation_record_unavailable");
  assert.equal(calls, 0);
});

test("다른 프로세스가 시작 기록을 쓰는 중이면 미실행으로 단정하지 않는다", async (t) => {
  let calls = 0;
  const { host, directory, config } = await setup(t, { fetchImpl: async () => { calls++; return Response.json(generated); } });
  const probePath = join(directory, "handle-probe");
  const probe = await open(probePath, "wx");
  const prototype = Object.getPrototypeOf(probe);
  await probe.close();
  await rm(probePath);
  const originalWrite = prototype.writeFile;
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  let firstWrite = true;
  t.mock.method(prototype, "writeFile", async function (...args) {
    if (firstWrite) { firstWrite = false; entered(); await gate; }
    return originalWrite.apply(this, args);
  });
  const first = host.generate(input);
  await ready;
  try {
    const second = await createLocalTextHost(config).generate(input);
    assert.equal(second.execution.status, "unknown");
    assert.equal(second.execution.aiExecuted, null);
    assert.equal(second.error.retry, "do_not_resend");
  } finally { release(); }
  assert.equal((await first).execution.status, "completed");
  assert.equal(calls, 1);
});

test("추론 성공 후 저장 실패는 결과를 보존하고 저장만 재시도한다", async (t) => {
  let calls = 0;
  let writes = 0;
  const { stateFile, config } = await setup(t);
  const ledger = createLocalTextLedger(stateFile + ".local-ai");
  const host = createLocalTextHost({ ...config,
    ledger: { reserve: ledger.reserve, complete: async (...args) => { if (++writes === 1) throw new Error("disk"); return ledger.complete(...args); } },
    fetchImpl: async () => { calls++; return Response.json(generated); },
  });
  const first = await host.generate(input);
  assert.equal(first.execution.status, "completed");
  assert.equal(first.persistence.status, "failed");
  assert.equal(first.persistence.retry, "save_only");
  assert.equal(first.result.text, generated.message.content);
  const second = await host.generate(input);
  assert.equal(second.persistence.status, "saved");
  assert.equal(second.replayed, true);
  assert.equal(calls, 1);
});

test("전송 후 오류·불완전 응답·과대 응답은 미확인으로 남고 재전송하지 않는다", async (t) => {
  for (const fetchImpl of [
    async () => { throw new Error("connection lost " + pairToken); },
    async () => new Response(null, { status: 502 }),
    async () => Response.json({ ...generated, done: false }),
    async () => Response.json({ ...generated, message: { role: "assistant", content: "x".repeat(256_001) } }),
  ]) {
    let calls = 0;
    const { host, config } = await setup(t, { fetchImpl: async (...args) => { calls++; return fetchImpl(...args); } });
    const result = await host.generate(input);
    assert.equal(result.execution.status, "unknown");
    assert.equal(result.execution.aiExecuted, null);
    assert.equal(result.error.retry, "do_not_resend");
    assert.equal(JSON.stringify(result).includes(pairToken), false);
    await createLocalTextHost(config).generate(input);
    assert.equal(calls, 1);
  }
});

test("부분 쓰기 실패를 반복해도 임시 파일이 쌓이지 않고 결과 저장만 복구한다", async (t) => {
  let calls = 0;
  const { host, directory, stateFile } = await setup(t, { fetchImpl: async () => { calls++; return Response.json(generated); } });
  const probePath = join(directory, "handle-probe");
  const probe = await open(probePath, "wx");
  const prototype = Object.getPrototypeOf(probe);
  await probe.close();
  await rm(probePath);
  const originalWrite = prototype.writeFile;
  let writes = 0;
  let outOfSpace = true;
  t.mock.method(prototype, "writeFile", async function (value, ...args) {
    if (++writes > 1 && outOfSpace) {
      await originalWrite.call(this, String(value).slice(0, 64), ...args);
      throw Object.assign(new Error("fixture disk full"), { code: "ENOSPC" });
    }
    return originalWrite.call(this, value, ...args);
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await host.generate(input);
    assert.equal(result.execution.status, "completed");
    assert.equal(result.persistence.status, "failed");
    assert.equal((await readdir(stateFile + ".local-ai")).length, 1);
  }
  outOfSpace = false;
  assert.equal((await host.generate(input)).persistence.status, "saved");
  assert.equal(calls, 1);
  assert.equal((await readdir(stateFile + ".local-ai")).length, 1);
});

test("인증 거절은 생성 실패로 보고하고 오류 본문의 비밀값을 반환하지 않는다", async (t) => {
  const { host } = await setup(t, { fetchImpl: async () => new Response(pairToken, { status: 401 }) });
  const result = await host.generate(input);
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.error.retry, "new_operation_after_fix");
  assert.equal(JSON.stringify(result).includes(pairToken), false);
});

test("원고·응답에서 민감값을 제거하고 페어링 자격 증명은 기록하지 않는다", async (t) => {
  const phone = ["010", "0000", "9876"].join("-");
  const { host, stateFile } = await setup(t, { fetchImpl: async (_url, request) => {
    assert.equal(request.body.includes(phone), false);
    assert.equal(request.body.includes(pairToken), false);
    return Response.json({ ...generated, message: { role: "assistant", content: phone + " " + pairToken } });
  } });
  const result = await host.generate({ ...input, user: input.user + phone });
  assert.equal(result.execution.aiExecuted, true);
  const files = await readdir(stateFile + ".local-ai");
  const saved = await readFile(join(stateFile + ".local-ai", files[0]), "utf8");
  for (const value of [phone, pairToken]) {
    assert.equal(JSON.stringify(result).includes(value), false);
    assert.equal(saved.includes(value), false);
  }
});

test("CLI와 실제 페어링 브리지의 HTTP 경로를 연결하고 결과·요청 ID를 보존한다", async (t) => {
  let requests = 0;
  const bridge = await startGpuBridgeServer({
    port: 0, pairingCode: "fixture", pairToken,
    gpuDetector: () => ({ detected: false, vendor: "unknown" }),
    fetchImpl: async (url, options) => {
      if (url.endsWith("/api/show")) return Response.json({
        details: { format: "gguf", family: "llama" }, model_info: { "general.architecture": "llama", "general.parameter_count": 1_000_000 },
        capabilities: ["completion"],
      });
      requests++;
      assert.equal(url, "http://127.0.0.1:11434/api/chat");
      assert.equal(JSON.parse(options.body).messages[1].content, input.user);
      return Response.json(generated);
    },
  });
  t.after(() => bridge.close());
  const { stateFile } = await setup(t);
  const env = { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: bridge.baseUrl };
  const result = await runToonStudioCli(["call", "studio.ai.generate_text", "--local-ai", "--state-file", stateFile, "--json", JSON.stringify(input)], { env });
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(result.output).result.text, generated.message.content);
  assert.equal(requests, 1);
  const child = spawn(process.execPath, ["tools/toonstudio-mcp/server.mjs", "--local-ai", "--state-file", stateFile], {
    env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.stdin.end(JSON.stringify({ jsonrpc: "2.0", id: "resume-01", method: "tools/call", params: { name: "studio.ai.generate_text", arguments: input } }) + "\n");
  const exitCode = await new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  assert.equal(exitCode, 0, stderr);
  const packet = JSON.parse(stdout);
  assert.equal(packet.id, "resume-01");
  assert.equal(packet.result.structuredContent.replayed, true);
  assert.equal(requests, 1);
  const configuration = JSON.parse(runToonStudioCli(["mcp-config", "--client", "claude", "--local-ai"], { env }).output);
  assert.ok(configuration.mcpServers.toonstudio.args.includes("--local-ai"));
  assert.equal(JSON.stringify(configuration).includes(pairToken), false);
});

test("실제 브리지에서 원격 모델 별칭을 거절하면 원고 추론을 보내지 않는다", async (t) => {
  let inferenceRequests = 0;
  const bridge = await startGpuBridgeServer({
    port: 0, pairingCode: "fixture", pairToken,
    gpuDetector: () => ({ detected: false, vendor: "unknown" }),
    fetchImpl: async (url, options) => {
      if (url.endsWith("/api/show")) {
        assert.equal(JSON.stringify(options).includes(input.user), false);
        assert.equal(JSON.stringify(options).includes(pairToken), false);
        return Response.json({ remote_model: "cloud-fixture", remote_host: "https://ollama.example.invalid" });
      }
      inferenceRequests++;
      return Response.json(generated);
    },
  });
  t.after(() => bridge.close());
  const { host } = await setup(t, { env: { ...baseEnv, TOONSTUDIO_LOCAL_AI_BRIDGE_URL: bridge.baseUrl }, fetchImpl: globalThis.fetch });
  const result = await host.generate(input);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.httpStatus, 422);
  assert.equal(inferenceRequests, 0);
});
