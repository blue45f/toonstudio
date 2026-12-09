import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ACCOUNT_API_ORIGIN, createAccountHost } from "./account-host.mjs";
import { createLocalTextLedger } from "./local-text-ledger.mjs";

const credential = ["fixture", "signed", "session", "alpha"].join(".");
const otherCredential = ["fixture", "signed", "session", "beta"].join(".");
const input = { operationId: "account-writing-0001", system: "한국어로 다음 장면을 쓰세요.", user: "정거장에서 편지를 발견한다.", maxCredits: 5 };
const world = { version: 1, places: [], rules: [] };
const snapshot = { ownerId: "owner-a", revision: 2, document: world, updatedAt: "2026-12-09T00:00:00.000Z" };
const generated = { content: "편지 속 좌표는 폐쇄된 관측실을 가리켰다.", provider: "fixture-provider", model: "fixture-model",
  billing: { version: 1, maxCredits: 5, reservedCredits: 4, chargedCredits: 4, status: "captured" } };
const story = { operationId: "account-save-story-0001", sessionId: "session-a", expectedRevision: 0, title: "정거장의 편지",
  storyText: "정거장에서 편지를 발견한다.", language: "ko", artStyleId: "webtoon-clean" };

function deferred() {
  let resolve;
  const promise = new Promise(ready => { resolve = ready; });
  return { promise, resolve };
}
async function setup(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-account-writing-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: credential, TOONSTUDIO_ACCOUNT_OWNER_ID: "owner-a", ...options.env };
  const calls = [];
  const defaultResponse = (path, request) => {
    if (path === "/api/auth/session") return Response.json({ authenticated: true, user: { id: "owner-a", email: "not-returned@example.test" } });
    if (path === "/api/studio-ai/status") return Response.json({ creditLimit: { version: 1, enforced: true } });
    if (path === "/api/studio-ai/chat") return Response.json(generated);
    if (path === "/api/me/comic-world") return Response.json(request.method === "PUT" ? { ...snapshot, revision: 3, document: JSON.parse(request.body).document } : snapshot);
    if (path === "/api/studio-project-library") return Response.json({ projects: [{ id: "project-a", title: "기존 작품" }] });
    if (path.startsWith("/api/studio-ai/comic-director/sessions")) {
      const session = { id: story.sessionId, userId: "owner-a", title: story.title, revision: 4,
        payload: { storyText: "기존 원고", scenes: [{ id: "scene-a" }], visualBible: { version: 3 }, cover: { title: "표지" } } };
      if (request.method === "POST" || request.method === "PATCH") return Response.json({ ...session, revision: 5 });
      return Response.json(path.includes("?") ? [session] : { session, jobs: [], artifacts: [] });
    }
    throw new Error("예상하지 않은 경로");
  };
  const config = { env, stateFile: join(directory, "state.json"), ...(options.ledgerFactory ? { ledgerFactory: options.ledgerFactory } : {}),
    fetchImpl: async (url, request) => {
      assert.equal(new URL(url).origin, ACCOUNT_API_ORIGIN);
      assert.equal(request.redirect, "error");
      assert.equal(request.credentials, "omit");
      assert.equal(request.headers["x-user-id"], env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN);
      const path = new URL(url).pathname + new URL(url).search;
      calls.push({ path, request });
      return options.respond ? options.respond(path, request, defaultResponse) : defaultResponse(path, request);
    } };
  return { host: createAccountHost(config), config, calls, directory, env };
}

test("자격 누락·원본 재정의·알 수 없는 인자·잘못된 상한은 요청 전에 거절한다", async t => {
  const { host, calls, config } = await setup(t);
  for (const args of [null, { ...input, maxCredits: undefined }, { ...input, maxCredits: -1 }, { ...input, maxCredits: 1.5 },
    { ...input, maxCredits: Number.MAX_SAFE_INTEGER + 1 }, { ...input, token: credential }, { ...input, url: "https://example.invalid" },
    { ...input, operationId: "../record" }, { ...input, system: "s".repeat(6001) }, { ...input, dryRun: "false" },
    { ...input, dataClass: "private" }, { ...input, openRouterPolicyVersion: "2027-01-10" }]) {
    assert.equal((await host.generate(args)).ok, false);
  }
  for (const env of [{}, { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: "https://user:password@example.invalid" },
    { ...config.env, TOONSTUDIO_ACCOUNT_API_ORIGIN: "https://example.invalid" }]) {
    assert.equal((await createAccountHost({ ...config, env }).status()).ok, false);
  }
  assert.equal((await host.listSessions(null)).ok, false);
  assert.equal((await host.getSession(null)).ok, false);
  assert.equal(calls.length, 0);
});

test("dry-run은 계정 검증·원격 쓰기·영수증을 수행하지 않는다", async t => {
  const { host, calls, directory, config } = await setup(t);
  for (const [method, args] of [["generate", input], ["saveStory", story], ["saveWorld", {
    operationId: "world-operation-0001", expectedOwnerId: "owner-a", baseRevision: 2, document: world,
  }], ["status", {}]]) {
    const result = await host[method]({ ...args, dryRun: true });
    assert.equal(result.execution.status, "prepared");
    assert.equal(result.execution.aiExecuted, false);
    assert.equal(result.accountVerified, false);
  }
  assert.equal((await createAccountHost({ ...config, dryRun: true }).generate(input)).execution.status, "prepared");
  assert.equal(calls.length, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("계정 소유자를 확인하고 세션·World 응답의 다른 소유자는 내보내지 않는다", async t => {
  for (const target of ["auth", "world", "session", "list"]) {
    const { host, calls } = await setup(t, { respond: (path, request, fallback) => {
      if (target === "auth" && path === "/api/auth/session") return Response.json({ authenticated: true, user: { id: "owner-b" } });
      if (target === "world" && path === "/api/me/comic-world") return Response.json({ ...snapshot, ownerId: "owner-b" });
      if (target === "session" && path.endsWith("/sessions/session-a")) return Response.json({ session: { userId: "owner-b", payload: { secret: "다른 계정" } } });
      if (target === "list" && path.includes("/sessions?")) return Response.json([{ userId: "owner-b" }]);
      return fallback(path, request);
    } });
    const result = target === "auth" ? await host.generate(input) : target === "world" ? await host.getWorld()
      : target === "session" ? await host.getSession({ sessionId: "session-a" }) : await host.listSessions();
    assert.equal(result.error.code, "account_owner_mismatch");
    assert.equal(JSON.stringify(result).includes("다른 계정"), false);
    assert.equal(calls.filter(call => call.request.method !== "GET").length, 0);
  }
});

test("상태 응답에는 세션·연락처가 없고 프로젝트 목록은 기존 API에서 읽는다", async t => {
  const { host } = await setup(t);
  assert.deepEqual(await host.status(), { ok: true, ownerId: "owner-a", account: { id: "owner-a" }, creditLimit: { version: 1, enforced: true } });
  assert.equal((await host.listProjects()).library.projects[0].id, "project-a");
  assert.equal((await host.listSessions({ limit: 3 })).sessions[0].userId, "owner-a");
});

test("리다이렉트는 동일 원본처럼 보여도 계정 요청으로 따라가지 않는다", async t => {
  for (const response of [new Response("", { status: 302, headers: { location: "https://example.invalid" } }),
    Object.assign(Response.json({ authenticated: true, user: { id: "owner-a" } }), {})]) {
    if (response.status === 200) Object.defineProperty(response, "redirected", { value: true });
    const { host, calls } = await setup(t, { respond: () => response });
    assert.equal((await host.generate(input)).error.code, "account_redirect_rejected");
    assert.equal(calls.length, 1);
  }
});

test("같은 소유자의 세션 갱신 뒤 늦은 생성 응답과 다음 요청은 옛 scope에 반영되지 않는다", async t => {
  const entered = deferred();
  const reply = deferred();
  let signal;
  const { host, env, calls } = await setup(t, { respond: async (path, request, fallback) => {
    if (path === "/api/studio-ai/chat") { signal = request.signal; entered.resolve(); await reply.promise; return Response.json(generated); }
    return fallback(path, request);
  } });
  const pending = host.generate(input);
  await entered.promise;
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = otherCredential;
  await host.status();
  assert.equal(signal.aborted, true);
  reply.resolve();
  const result = await pending;
  assert.equal(result.execution.status, "unknown");
  assert.equal(result.error.retry, "do_not_resend");
  assert.equal(result.result, undefined);
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
  assert.equal((await host.generate(input)).execution.status, "unknown");
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
});

test("A→B→A 자격 전환을 관찰한 뒤 예전 A 응답을 살리지 않는다", async t => {
  const entered = deferred();
  const reply = deferred();
  const { host, env } = await setup(t, { respond: async (path, request, fallback) => {
    if (path === "/api/studio-ai/chat") { entered.resolve(); await reply.promise; return Response.json(generated); }
    return fallback(path, request);
  } });
  const pending = host.generate(input);
  await entered.promise;
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = otherCredential;
  await host.status();
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = credential;
  await host.status();
  reply.resolve();
  assert.equal((await pending).execution.status, "unknown");
});

test("서버가 상한 집행 계약을 광고하지 않으면 chat을 보내지 않는다", async t => {
  const { host, calls } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/status" ? Response.json({ configured: true }) : fallback(path, request) });
  const result = await host.generate(input);
  assert.equal(result.error.code, "credit_limit_not_supported");
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(calls.some(call => call.path === "/api/studio-ai/chat"), false);
});

test("실제 chat 계약은 상한·학습 제공자 제한·헤더 멱등키를 보내며 전송 동의를 자동 생성하지 않는다", async t => {
  const { host, calls } = await setup(t);
  const result = await host.generate(input);
  const call = calls.find(call => call.path === "/api/studio-ai/chat");
  assert.deepEqual(JSON.parse(call.request.body), { task: "assistant", promptVersion: 1, provider: "auto", allowTrainingProviders: false,
    system: input.system, user: input.user, maxCredits: 5 });
  assert.equal(call.request.headers["Idempotency-Key"], input.operationId);
  assert.equal(result.execution.aiExecuted, true);
  assert.equal(result.execution.provider, generated.provider);
  assert.equal(result.result.text, generated.content);
  assert.equal(result.billing.status, "captured");
  assert.equal(result.persistence.status, "not_requested");
  assert.equal(result.receiptStorage.status, "saved");
});

test("전송 정책의 실행 전 거절은 안전한 코드로 보관하고 같은 요청을 재시작해도 다시 보내지 않는다", async t => {
  const { host, calls, config } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/chat"
    ? Response.json({ code: "OPENROUTER_TRANSMISSION_BLOCKED", message: credential }, { status: 400 }) : fallback(path, request) });
  const result = await host.generate(input);
  assert.equal(result.ok, false);
  assert.deepEqual(result.execution, { status: "failed", kind: "none", aiExecuted: false });
  assert.deepEqual(result.error, { code: "OPENROUTER_TRANSMISSION_BLOCKED", retry: "new_operation_after_fix" });
  assert.equal(result.httpStatus, 400);
  assert.equal(result.result, undefined);
  assert.equal(result.billing, undefined);
  assert.equal(result.receiptStorage.status, "saved");
  for (const replay of [await host.generate(input), await createAccountHost(config).generate(input)]) {
    assert.equal(replay.replayed, true);
    assert.equal(replay.execution.aiExecuted, false);
    assert.equal(replay.error.code, "OPENROUTER_TRANSMISSION_BLOCKED");
  }
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
  assert.equal(JSON.stringify(result).includes(credential), false);
});

test("상한 초과 HTTP 거절은 미실행으로 남고 재시작에도 같은 요청을 다시 보내지 않는다", async t => {
  const { host, calls, config } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/chat"
    ? Response.json({ code: "studio_credit_limit_exceeded", detail: credential }, { status: 409 }) : fallback(path, request) });
  const result = await host.generate(input);
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.error.code, "studio_credit_limit_exceeded");
  assert.equal((await createAccountHost(config).generate(input)).replayed, true);
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
  assert.equal(JSON.stringify(result).includes(credential), false);
});

test("생성 결과를 받았지만 청구 영수증이 잘못되거나 없으면 정산 미확인만 표시한다", async t => {
  for (const billing of [undefined, { ...generated.billing, chargedCredits: 6 }, { ...generated.billing, maxCredits: 6 },
    { ...generated.billing, status: "unknown", chargedCredits: null, retry: "reconciliation_required" }]) {
    const { host } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/chat" ? Response.json({ ...generated, billing }) : fallback(path, request) });
    const result = await host.generate(input);
    assert.equal(result.execution.aiExecuted, true);
    assert.equal(result.result.text, generated.content);
    assert.equal(result.billing.status, "unknown");
    assert.equal(result.billing.retry, "reconciliation_required");
  }
});

test("동시 호출·재시작은 동일 결과를 쓰고 상한 변경은 같은 ID 충돌로 거절한다", async t => {
  const { host, config, calls } = await setup(t);
  const results = await Promise.all([host.generate(input), host.generate(input)]);
  assert.ok(results.every(result => result.execution.status === "completed"));
  const replay = await createAccountHost(config).generate(input);
  assert.equal(replay.replayed, true);
  assert.equal(replay.ownerId, "owner-a");
  assert.equal((await host.generate({ ...input, maxCredits: 6 })).error.code, "operation_conflict");
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
});

test("다른 프로세스의 배타적 원장도 중복 생성을 막는다", async t => {
  const { host, config, calls } = await setup(t);
  const results = await Promise.all([host.generate(input), createAccountHost(config).generate(input)]);
  assert.ok(results.some(result => result.execution.status === "completed"));
  assert.ok(results.every(result => ["completed", "unknown"].includes(result.execution.status)));
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
});

test("계정이 바뀌면 동일 작업 ID라도 다른 계정의 원고 영수증을 재사용하지 않는다", async t => {
  let ownerId = "owner-a";
  const { host, env, calls } = await setup(t, { respond: (path, request, fallback) => path === "/api/auth/session"
    ? Response.json({ authenticated: true, user: { id: ownerId } }) : path === "/api/studio-ai/chat"
      ? Response.json({ ...generated, content: ownerId + "의 원고" }) : fallback(path, request) });
  assert.equal((await host.generate(input)).result.text, "owner-a의 원고");
  ownerId = "owner-b";
  env.TOONSTUDIO_ACCOUNT_OWNER_ID = ownerId;
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = otherCredential;
  const second = await host.generate(input);
  assert.equal(second.ownerId, "owner-b");
  assert.equal(second.result.text, "owner-b의 원고");
  ownerId = "owner-a";
  env.TOONSTUDIO_ACCOUNT_OWNER_ID = ownerId;
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = credential;
  const original = await host.generate(input);
  assert.equal(original.replayed, true);
  assert.equal(original.result.text, "owner-a의 원고");
  assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 2);
});

test("영수증 시작 실패는 원격 쓰기를 막고 완료 저장 실패는 저장만 재시도한다", async t => {
  const first = await setup(t, { ledgerFactory: () => ({ reserve: async () => { throw new Error("disk"); } }) });
  assert.equal((await first.host.generate(input)).error.code, "operation_record_unavailable");
  assert.equal(first.calls.some(call => call.path === "/api/studio-ai/chat"), false);
  let writes = 0;
  const second = await setup(t, { ledgerFactory: directory => {
    const ledger = createLocalTextLedger(directory);
    return { reserve: ledger.reserve, complete: async (...args) => {
      if (++writes === 1) throw new Error("disk");
      return ledger.complete(...args);
    } };
  } });
  const result = await second.host.generate(input);
  assert.equal(result.result.text, generated.content);
  assert.equal(result.receiptStorage.retry, "save_only");
  const retried = await second.host.generate(input);
  assert.equal(retried.replayed, true);
  assert.equal(retried.receiptStorage.status, "saved");
  assert.equal(second.calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
});

test("송신 후 접속 끊김·응답 파손·안전 거절은 미확인으로 보관하고 재전송하지 않는다", async t => {
  for (const response of [() => { throw new Error("upstream " + credential); },
    () => Response.json({ content: "원고만 있음" }), () => Response.json({ message: "안전 거절" }, { status: 422 })]) {
    const { host, config, calls } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/chat" ? response() : fallback(path, request) });
    const result = await host.generate(input);
    assert.equal(result.execution.status, "unknown");
    assert.equal(result.error.retry, "do_not_resend");
    assert.equal((await createAccountHost(config).generate(input)).execution.status, "unknown");
    assert.equal(calls.filter(call => call.path === "/api/studio-ai/chat").length, 1);
    assert.equal(JSON.stringify(result).includes(credential), false);
  }
});

test("World는 공용 계약과 소유자·revision을 검사하고 충돌을 자동 덮어쓰지 않는다", async t => {
  const { host, calls } = await setup(t, { respond: (path, request, fallback) => path === "/api/me/comic-world" && request.method === "PUT"
    ? Response.json({ message: "conflict" }, { status: 409 }) : fallback(path, request) });
  const save = { operationId: "world-operation-0001", expectedOwnerId: "owner-a", baseRevision: 2, document: world };
  assert.equal((await host.saveWorld({ ...save, document: { ...world, unexpected: true } })).error.code, "invalid_world_document");
  assert.equal((await host.saveWorld({ ...save, expectedOwnerId: "owner-b" })).error.code, "account_owner_mismatch");
  const result = await host.saveWorld({ ...save, operationId: "world-operation-0002" });
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.aiExecuted, false);
  assert.equal(result.httpStatus, 409);
  assert.equal((await host.saveWorld({ ...save, operationId: "world-operation-0002" })).replayed, true);
  const mutations = calls.filter(call => call.request.method === "PUT");
  assert.equal(mutations.length, 1);
  assert.deepEqual(JSON.parse(mutations[0].request.body), { expectedOwnerId: "owner-a", baseRevision: 2, document: world });
});

test("World 쓰기 성공 뒤 기기 저장 실패에는 원격 쓰기 없이 영수증만 복구한다", async t => {
  let writes = 0;
  const { host, calls } = await setup(t, { ledgerFactory: directory => {
    const ledger = createLocalTextLedger(directory);
    return { reserve: ledger.reserve, complete: async (...args) => { if (++writes === 1) throw new Error("disk"); return ledger.complete(...args); } };
  } });
  const save = { operationId: "world-operation-0001", expectedOwnerId: "owner-a", baseRevision: 2, document: world };
  const first = await host.saveWorld(save);
  assert.equal(first.persistence.status, "saved");
  assert.equal(first.receiptStorage.status, "failed");
  assert.equal((await host.saveWorld(save)).receiptStorage.status, "saved");
  assert.equal(calls.filter(call => call.request.method === "PUT").length, 1);
});

test("World의 blob 참조·권리 불일치를 공용 스키마로 막고 도구 인자 속 세션도 저장하지 않는다", async t => {
  const { host, calls } = await setup(t);
  const place = { id: "place-a", instanceId: "instance-a", name: "역", aliases: [], description: "밤의 역", visualAnchors: [],
    referenceImage: "blob:unportable", rightsStatus: "allowed", canSendToExternalProvider: true, active: true, locked: false,
    revision: 1, createdAt: snapshot.updatedAt, updatedAt: snapshot.updatedAt };
  const save = { operationId: "world-operation-0001", expectedOwnerId: "owner-a", baseRevision: 2, document: { ...world, places: [place] } };
  assert.equal((await host.saveWorld(save)).error.code, "invalid_world_document");
  assert.equal((await host.saveWorld({ ...save, document: { ...world, places: [{ ...place, referenceImage: null, rightsStatus: "blocked" }] } })).error.code, "invalid_world_document");
  assert.equal((await host.saveStory({ ...story, storyText: credential })).error.code, "credential_in_arguments");
  assert.equal(calls.some(call => ["POST", "PATCH", "PUT"].includes(call.request.method)), false);
});

test("새 원고는 실제 세션 API에 저장하고 수정은 기존 장면·Bible·표지를 보존한다", async t => {
  const { host, calls } = await setup(t);
  const created = await host.saveStory(story);
  assert.equal(created.persistence.status, "saved");
  assert.equal(created.href, ACCOUNT_API_ORIGIN + "/studio/compose/session-a");
  const createCall = calls.find(call => call.request.method === "POST");
  const createdBody = JSON.parse(createCall.request.body);
  assert.equal(createdBody.id, story.sessionId);
  assert.equal(createdBody.payload.storyText, story.storyText);
  assert.equal(createdBody.payload.creationSettings.dialogueLanguage, "ko");
  const updated = await host.saveStory({ ...story, operationId: "account-save-story-0002", expectedRevision: 4 });
  assert.equal(updated.persistence.status, "saved");
  const patch = JSON.parse(calls.find(call => call.request.method === "PATCH").request.body);
  assert.equal(patch.expectedRevision, 4);
  assert.deepEqual(patch.payload.scenes, [{ id: "scene-a" }]);
  assert.deepEqual(patch.payload.visualBible, { version: 3 });
  assert.deepEqual(patch.payload.cover, { title: "표지" });
});

test("세션 충돌·제목·원고 상한은 원문을 잘라 저장하지 않는다", async t => {
  const { host, calls } = await setup(t);
  assert.equal((await host.saveStory({ ...story, title: "a".repeat(161) })).error.code, "invalid_arguments");
  assert.equal((await host.saveStory({ ...story, storyText: "a".repeat(12001) })).error.code, "invalid_arguments");
  assert.equal((await host.saveStory({ ...story, language: "not-supported" })).error.code, "invalid_arguments");
  const conflict = await host.saveStory({ ...story, expectedRevision: 3 });
  assert.equal(conflict.error.code, "session_revision_conflict");
  assert.equal(calls.some(call => ["POST", "PATCH"].includes(call.request.method)), false);
});

test("credential을 응답에 섞는 서버도 표준 출력·영수증에 그 값을 남기지 못한다", async t => {
  const { host, directory } = await setup(t, { respond: (path, request, fallback) => path === "/api/studio-ai/chat"
    ? Response.json({ ...generated, content: "원고 " + credential, provider: credential }) : fallback(path, request) });
  const result = await host.generate(input);
  assert.equal(JSON.stringify(result).includes(credential), false);
  const paths = await readdir(directory, { recursive: true });
  for (const file of paths.filter(path => path.endsWith(".json"))) {
    assert.equal((await readFile(join(directory, file), "utf8")).includes(credential), false);
  }
});
