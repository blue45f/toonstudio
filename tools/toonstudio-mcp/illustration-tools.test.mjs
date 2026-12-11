import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runToonStudioCli } from "./cli.mjs";
import { createToonStudioMcpEngine } from "./server.mjs";
import { createAccountHost } from "./account-host.mjs";

const flags = ["--account", "--illustrations"];
const token = ["fixture", "signed", "account"].join(".");
const env = { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: token };
const common = { operationId: "comic-render-integration-0001", artStyleId: "manga-monochrome",
  allowImageTransmission: true, maxCredits: 0 };
const pages = { ...common, title: "바닷가의 하루", language: "ko", pages: ["등대 불이 들어온다.", "고깃배가 돌아온다."] };
const call = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "studio.account." + name, arguments: args } });

test("기본 권한을 유지하고 명시한 두 옵션에서만 7종을 연결한다", () => {
  const list = (...args) => JSON.parse(runToonStudioCli(["list", ...args], { env: {} }).output);
  assert.equal(list().length, 47);
  assert.equal(list("--account").length, 55);
  assert.equal(list(...flags,"--local-ai").length, 64);
  const tools = list(...flags);
  assert.equal(tools.length, 62);
  assert.equal(new Set(tools.map(tool => tool.name)).size, 62);
  assert.deepEqual(tools.slice(-7).map(tool => tool.name), ["studio.comic.list_archetypes", "studio.account.get_usage",
    "studio.account.list_characters", "studio.account.create_character", "studio.account.create_comic",
    "studio.account.get_comic", "studio.account.list_my_comics"]);
  const comic = tools.find(tool => tool.name === "studio.account.create_comic");
  assert.equal(comic.inputSchema.properties.language.enum.length, 17);
  assert.equal(comic.inputSchema.properties.pages.maxItems, 5);
  assert.equal(comic.inputSchema.properties.maxCredits.const, 0);
  assert.equal(comic.annotations.readOnlyHint, false);
  assert.equal(runToonStudioCli(["list","--illustrations"]).exitCode, 1);
  assert.equal(runToonStudioCli(["list", ...flags,"--api-url","https://example.invalid"]).exitCode, 1);
  for (const client of ["claude","cursor","gemini","codex","antigravity"]) {
    const result = runToonStudioCli(["mcp-config","--client",client,...flags,"--dry-run"], { env });
    assert.equal(result.exitCode, 0);
    assert.equal(result.output.includes(token), false);
    for (const flag of [...flags,"--dry-run"]) assert.ok(result.output.includes(flag));
  }
});

test("CLI와 실제 STDIO 모의 실행에서는 원고 전송·공급자 실행·파일 쓰기가 없다", async t => {
  const directory = await mkdtemp(join(tmpdir(), "illustration-cli-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const args = [...flags, "--dry-run", "--state-file", join(directory, "state.json")];
  let requests = 0;
  for (const [name, input] of [
    ["create_comic", pages], ["create_character", { ...common, name: "누리", appearance: "짧은 머리" }],
    ["list_characters", {}], ["list_my_comics", {}], ["get_comic", { comicId: "a".repeat(64) }],
    ["get_usage", { refreshBenefits: true }],
  ]) {
    const reply = await runToonStudioCli(["call","studio.account." + name, ...args, "--json", JSON.stringify({ ...input, dryRun: false })],
      { env, fetchImpl: async () => { requests++; throw new Error("unexpected"); } });
    assert.equal(reply.exitCode, 0, reply.output);
    const result = JSON.parse(reply.output);
    assert.equal(result.execution.aiExecuted, false);
    assert.equal(result.accountVerified, false);
    assert.equal(reply.output.includes(token), false);
  }
  assert.equal(requests, 0);
  const server = fileURLToPath(new URL("./server.mjs", import.meta.url));
  const proc = spawnSync(process.execPath, [server, ...args], {
    encoding: "utf8", env: {}, input: JSON.stringify(call("create_comic", { ...pages, dryRun: false })) + "\n",
  });
  assert.equal(proc.status, 0, proc.stderr);
  const data = JSON.parse(proc.stdout).result.structuredContent;
  assert.equal(data.imageCount, 2);
  assert.equal(data.execution.aiExecuted, false);
  assert.deepEqual(await readdir(directory), []);
});

test("멤버십 갱신은 요청한 경우에만 수행하고 사용량 외 세부내역은 노출하지 않는다", async () => {
  const visited = [];
  const overview = { membership: { planId: "creator", grants: ["private-grant"] },
    wallet: { studioCredits: { available: 14, reserved: 2, bySource: { secret: 4 } } },
    creditCycle: { remainingToday: 9 } };
  const host = createAccountHost({ env, illustrations: true, fetchImpl: async (url, options) => {
    visited.push([url, options.method]);
    return Response.json(url.endsWith("/auth/session") ? { authenticated: true, user: { id: "writer" } } : overview);
  } });
  const engine = createToonStudioMcpEngine({ accountHost: host, illustrations: true });
  const usage = async input => (await engine.handleJsonRpcRequest(call("get_usage", input))).result.structuredContent;
  for (const args of [{}, { refreshBenefits: false }, { refreshBenefits: true, extra: 1 }]) {
    assert.equal((await usage(args)).ok, false);
  }
  assert.deepEqual(visited, []);
  assert.deepEqual(await usage({ refreshBenefits: true }), { ok: true, ownerId: "writer", planId: "creator",
    studioCredits: { available: 14, reserved: 2, remainingToday: 9 } });
  assert.deepEqual(visited, [["https://www.toonstudio.cloud/api/auth/session","GET"],
    ["https://www.toonstudio.cloud/api/membership/overview","GET"]]);
  overview.wallet.studioCredits.available = "unknown";
  assert.equal((await usage({ refreshBenefits: true })).error.code, "invalid_membership_summary");
});
