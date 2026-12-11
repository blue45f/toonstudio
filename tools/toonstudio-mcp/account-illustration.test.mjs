import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ACCOUNT_API_ORIGIN, createAccountHost } from "./account-host.mjs";
import { createLocalTextLedger } from "./local-text-ledger.mjs";

const token = ["fixture", "illustration", "signed", "first"].join(".");
const otherToken = ["fixture", "illustration", "signed", "second"].join(".");
const portrait = { operationId: "portrait-operation-001", name: "달빛", appearance: "은색 곱슬머리와 초록색 목도리",
  artStyleId: "webtoon-clean", allowImageTransmission: true, maxCredits: 0 };
const comic = { operationId: "comic-operation-001", title: "저녁의 연구실", pages: ["빈 유리병이 흔들린다.", "유리병 속에 별이 뜬다."],
  language: "ko", artStyleId: "webtoon-clean", allowImageTransmission: true, maxCredits: 0 };
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC";
const provider = "cloudflare";
const model = "@cf/black-forest-labs/flux-1-schnell";
const status = { configured: true, requiresAuth: true, provider, model, dataUsage: "no-training", userDailyLimit: 10,
  width: 1024, height: 1024, dataTermsLabel: "학습 미사용", references: { configured: false, model: "", maxReferences: 4, maxEdge: 512 } };
const image = { provider, model, image: { base64: png, contentType: "image/png", width: 1, height: 1 },
  quota: { userDailyLimit: 10, userRemaining: 9 }, aiDisclosure: { aiGenerated: true } };
const timestamp = "2026-12-01T00:00:00.000Z";
const sheet = { id: "abc", name: "구름", appearance: "금색 긴 머리", outfit: "긴 망토", tags: ["모험"],
  referenceImage: "data:image/png;base64," + png, referenceSource: "upload", referenceLabel: null,
  createdAt: timestamp, updatedAt: timestamp };
const canon = { ownerId: "owner-a", revision: 4, updatedAt: timestamp, document: { version: 1, sheets: [sheet], usage: [] } };
const imagePath = "/api/studio-ai/images";
const statusPath = "/api/studio-ai/status";
const characterPath = "/api/me/canon-characters";

async function fixture(t, respond, extras = {}) {
  const directory = await mkdtemp(join(tmpdir(), "toonstudio-illustration-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = { TOONSTUDIO_ACCOUNT_SESSION_TOKEN: token, TOONSTUDIO_ACCOUNT_OWNER_ID: "owner-a" };
  const calls = [];
  const config = { env, stateFile: join(directory, "state.json"), illustrations: true, ...extras,
    async fetchImpl(url, init) {
      const path = new URL(url).pathname;
      calls.push({ path, init });
      assert.equal(new URL(url).origin, ACCOUNT_API_ORIGIN);
      assert.equal(init.credentials, "omit");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers["x-user-id"], env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN);
      assert.equal(init.method, path === imagePath ? "POST" : "GET");
      const override = await respond?.(path, init);
      if (override) return override;
      if (path === "/api/auth/session") return Response.json({ authenticated: true, user: { id: env.TOONSTUDIO_ACCOUNT_OWNER_ID } });
      if (path === statusPath) return Response.json({ images: status });
      if (path === imagePath) return Response.json(image);
      if (path === characterPath) return Response.json({ ...canon, ownerId: env.TOONSTUDIO_ACCOUNT_OWNER_ID });
      throw new Error("예상하지 않은 경로");
    } };
  const host = createAccountHost(config);
  return { host, config, env, directory, calls, posted: () => calls.filter(call => call.path === imagePath) };
}

test("계정 호스트의 추가 선택 없이는 그림 도구를 등록하지 않는다", async t => {
  const { config } = await fixture(t);
  for (const illustrations of [undefined, false, "true", 1]) {
    const host = createAccountHost({ ...config, illustrations });
    assert.equal(typeof host.status, "function");
    for (const name of ["listCharacters", "createCharacter", "createComic", "getComic", "listComics"]) {
      assert.equal(host[name], undefined);
    }
  }
});

test("정상 입력의 dry-run은 계정·무료 풀·보관소·원장을 건드리지 않는다", async t => {
  const { host, config, directory, calls } = await fixture(t);
  for (const [method, args] of [["createCharacter", portrait], ["createComic", comic], ["listCharacters", {}],
    ["listComics", {}], ["getComic", { comicId: "a".repeat(64) }]]) {
    for (const result of [await host[method]({ ...args, dryRun: true }), await createAccountHost({ ...config, dryRun: true })[method](args)]) {
      assert.equal(result.execution.status, "prepared");
      assert.equal(result.execution.aiExecuted, false);
      assert.equal(result.accountVerified, false);
    }
  }
  assert.equal((await host.createComic({ ...comic, dryRun: true })).imageCount, 2);
  assert.equal(calls.length, 0);
  assert.deepEqual(await readdir(directory), []);
});

test("동의와 상한, 필드·길이·언어·민감정보·경로 오류를 이미지 전송 전 거절한다", async t => {
  const { host, calls } = await fixture(t);
  for (const patch of [{ maxCredits: 1 }, { maxCredits: undefined }, { maxCredits: "0" }, { maxCredits: null },
    { allowImageTransmission: false }, { allowImageTransmission: undefined }, { allowImageTransmission: "true" },
    { operationId: "../unsafe-operation-001" }, { operationId: undefined }, { dryRun: "false" }, { provider: "other" },
    { title: "가".repeat(161) }, { title: "줄\n바꿈" }, { language: "xx" }, { artStyleId: "" },
    { pages: new Array(2) }, { pages: [""] }, { pages: [] }, { pages: [1] }, { pages: ["가".repeat(1201)] },
    { pages: ["장면\u0000"] }, { pages: ["앞\u000b뒤"] }, { pages: ["마지막\u007f"] },
    { pages: Array(6).fill("장면") }, { pages: ["foo@example.test"] }, { pages: ["\ud800"] }]) {
    const result = await host.createComic({ ...comic, ...patch });
    assert.equal(result.ok, false, JSON.stringify(patch));
    assert.equal(result.execution.aiExecuted, false);
  }
  for (const patch of [{ name: "   " }, { name: "나".repeat(41) }, { appearance: " ".repeat(40) },
    { appearance: "A".repeat(801) }, { apiKey: "x" }, { appearance: "본인 연락처 foo@example.test" }]) {
    assert.equal((await host.createCharacter({ ...portrait, ...patch })).ok, false);
  }
  for (const comicId of ["../outside", "d".repeat(63), "C".repeat(64), null]) {
    assert.equal((await host.getComic({ comicId })).ok, false);
  }
  for (const limit of [0, 11, 2.5, "1", null]) assert.equal((await host.listComics({ limit })).ok, false);
  assert.equal(calls.length, 0);
});

test("세션 값이 들어간 원고는 전송·저장하지 않으며 계정 소유자도 확인한다", async t => {
  const { host, directory, posted, config } = await fixture(t);
  assert.equal((await host.createComic({ ...comic, pages: [token] })).error.code, "credential_in_arguments");
  assert.equal((await host.createCharacter({ ...portrait, name: token })).error.code, "credential_in_arguments");
  assert.equal((await createAccountHost({ ...config, stateFile: undefined }).createComic(comic)).error.code, "state_file_required");
  assert.equal(posted().length, 0);
  assert.deepEqual(await readdir(directory), []);
  const other = await fixture(t, path => path === "/api/auth/session"
    ? Response.json({ authenticated: true, user: { id: "owner-b" } }) : undefined);
  assert.equal((await other.host.createComic(comic)).error.code, "account_owner_mismatch");
  assert.equal(other.posted().length, 0);
});

test("무료 이미지 모델·무학습 약관·인증 조건·한도가 불명확하면 전송하지 않는다", async t => {
  for (const patch of [{ configured: false }, { configured: "true" }, { requiresAuth: false }, { provider: "other" },
    { model: "unreviewed" }, { dataUsage: "training" }, { dataUsage: "varies" }, { dataUsage: undefined },
    { userDailyLimit: 1 }, { userDailyLimit: undefined }, { billing: { enabled: true } }, { requiresPayment: true }]) {
    const { host, posted } = await fixture(t, path => path === statusPath
      ? Response.json({ images: { ...status, ...patch }, creditLimit: { version: 1, enforced: true } }) : undefined);
    const result = await host.createComic(comic);
    assert.equal(result.ok, false);
    assert.equal(result.execution.aiExecuted, false);
    assert.equal(posted().length, 0);
  }
});

test("캐논·초상화는 분리하며 참조 원본과 대본을 반환하거나 계정 자료실을 변경하지 않는다", async t => {
  const { host, directory, calls, posted } = await fixture(t);
  const result = await host.createCharacter(portrait);
  assert.equal(result.ok, true);
  assert.equal(result.character.pageCount, 1);
  assert.equal(result.character.kind, "character");
  assert.equal(result.character.title, portrait.name);
  assert.equal(posted().length, 1);
  assert.ok(JSON.parse(posted()[0].init.body).prompt.includes(portrait.appearance));
  const listed = await host.listCharacters();
  assert.equal(listed.revision, canon.revision);
  assert.deepEqual(listed.characters, [{ id: "abc", name: "구름", appearance: "금색 긴 머리", outfit: "긴 망토", tags: ["모험"], hasReference: true }]);
  assert.equal(listed.portraits[0].id, result.character.id);
  assert.equal(listed.portraits[0].fileName, result.character.images[0].fileName);
  assert.equal((await readFile(join(directory, listed.portraits[0].fileName))).toString("base64"), png);
  assert.deepEqual((await host.listComics()).comics, []);
  assert.equal((await host.getComic({ comicId: result.character.id })).ok, false);
  assert.equal(calls.some(call => call.path === characterPath && call.init.method !== "GET"), false);
  for (const value of [token, png, portrait.appearance]) assert.equal(JSON.stringify([listed, result]).includes(value), false);
});

test("다른 소유자 또는 손상된 캐논은 일부로도 내보내지 않는다", async t => {
  for (const snapshot of [{ ...canon, ownerId: "owner-b" }, { ...canon, revision: "4" }]) {
    const { host } = await fixture(t, path => path === characterPath ? Response.json(snapshot) : undefined);
    const result = await host.listCharacters();
    assert.equal(result.ok, false);
    assert.equal(JSON.stringify(result).includes(sheet.name), false);
  }
});

test("다섯 쪽을 정확히 다섯 번 요청하고 순서·내용·실제 파일·개별 멱등키를 보존한다", async t => {
  const { host, config, directory, posted } = await fixture(t);
  const input = { ...comic, pages: Array.from({ length: 5 }, (_, index) => "장면 " + (index + 1) + "의 비밀") };
  const [one, two] = await Promise.all([host.createComic(input), host.createComic(input)]);
  assert.equal(one.ok, true);
  assert.equal(two.comic.id, one.comic.id);
  assert.equal(one.execution.imagesGenerated, 5);
  assert.equal(one.persistence.scope, "device");
  assert.equal(one.billing.maxCredits, 0);
  assert.equal(one.billing.serverReceipt, false);
  assert.equal(one.comic.pageCount, 5);
  assert.equal(one.comic.images.length, 5);
  assert.equal(posted().length, 5);
  assert.equal(new Set(posted().map(call => call.init.headers["Idempotency-Key"])).size, 5);
  for (const [index, { init }] of posted().entries()) {
    assert.match(init.headers["Idempotency-Key"], /^[a-f0-9]{64}$/u);
    const body = JSON.parse(init.body);
    assert.deepEqual(Object.keys(body).sort(), ["prompt", "promptVersion"]);
    assert.equal(body.promptVersion, 1);
    assert.ok(body.prompt.includes(input.title));
    assert.match(body.prompt, /Korean \(ko\)/u);
    assert.match(body.prompt, /controlled contour lines/u);
    assert.ok(input.pages.every((text, page) => body.prompt.includes(text) === (page === index)));
    const file = one.comic.images[index];
    assert.equal(file.page, index + 1);
    assert.equal((await readFile(join(directory, file.fileName))).toString("base64"), png);
  }
  const restarted = createAccountHost(config);
  const replayed = await restarted.createComic(input);
  assert.equal(replayed.replayed, true);
  assert.equal((await restarted.createComic({ ...input, title: "변경" })).error.code, "operation_conflict");
  assert.equal((await restarted.createCharacter({ ...portrait, operationId: input.operationId })).error.code, "operation_conflict");
  assert.equal(posted().length, 5);
  assert.deepEqual((await restarted.getComic({ comicId: one.comic.id })).comic, one.comic);
  assert.equal((await restarted.listComics({ limit: 1 })).comics[0].id, one.comic.id);
  const files = await readdir(directory, { recursive: true });
  for (const file of files.filter(path => path.endsWith(".json"))) {
    const raw = await readFile(join(directory, file), "utf8");
    for (const privateText of [token, png, ...input.pages]) assert.equal(raw.includes(privateText), false);
  }
});

test("계정이 바뀌면 이전 작품을 조회하지 못하고 같은 작업 ID로도 다른 소유자의 결과를 재사용하지 않는다", async t => {
  const { host, env, posted } = await fixture(t);
  const first = await host.createComic(comic);
  env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = otherToken;
  env.TOONSTUDIO_ACCOUNT_OWNER_ID = "owner-b";
  assert.deepEqual((await host.listComics()).comics, []);
  assert.equal((await host.getComic({ comicId: first.comic.id })).ok, false);
  const second = await host.createComic(comic);
  assert.equal(second.ownerId, "owner-b");
  assert.notEqual(second.comic.id, first.comic.id);
  assert.equal(posted().length, 4);
});

test("전송 뒤 자격이 바뀌면 늦은 응답을 처리하거나 다음 쪽을 전송하지 않는다", async t => {
  let env;
  const setup = await fixture(t, path => {
    if (path === imagePath) env.TOONSTUDIO_ACCOUNT_SESSION_TOKEN = otherToken;
  });
  env = setup.env;
  const result = await setup.host.createComic(comic);
  assert.equal(result.execution.status, "unknown");
  assert.equal(result.execution.aiExecuted, null);
  assert.equal(result.error.retry, "do_not_resend");
  assert.equal(setup.posted().length, 1);
  assert.equal((await setup.host.createComic(comic)).replayed, true);
  assert.deepEqual((await setup.host.listComics()).comics, []);
  assert.equal(setup.posted().length, 1);
});

test("일부 쪽만 생성된 뒤 할당량이 부족하면 다음 쪽과 완성본 저장을 막는다", async t => {
  const { host, config, posted } = await fixture(t, path => path === imagePath
    ? Response.json({ ...image, quota: { userDailyLimit: 10, userRemaining: 0 } }) : undefined);
  const result = await host.createComic(comic);
  assert.equal(result.ok, false);
  assert.equal(result.execution.aiExecuted, true);
  assert.equal(result.execution.imagesGenerated, 1);
  assert.equal(result.error.retry, "do_not_resend");
  assert.equal((await createAccountHost(config).createComic(comic)).replayed, true);
  assert.equal(posted().length, 1);
  assert.deepEqual((await host.listComics()).comics, []);
});

test("변경된 모델·과금·할당량·AI 표시·손상 응답은 미확인으로 처리하고 자동 재호출하지 않는다", async t => {
  for (const bad of [{ ...image, model: "other" }, { ...image, provider: "other" }, { ...image, billing: { chargedCredits: 1 } },
    { ...image, failover: { from: "other" } }, { ...image, quota: {} }, { ...image, aiDisclosure: undefined },
    { ...image, quota: { ...image.quota, chargedCredits: 2 } },
    { ...image, image: { ...image.image, base64: png.slice(0, -8) } }, {}, null]) {
    const { host, config, posted } = await fixture(t, path => path === imagePath ? Response.json(bad) : undefined);
    const result = await host.createComic(comic);
    assert.equal(result.execution.status, "unknown");
    assert.equal(result.error.retry, "do_not_resend");
    assert.equal(result.billing.retry, "reconciliation_required");
    assert.equal((await createAccountHost(config).createComic(comic)).replayed, true);
    assert.equal(posted().length, 1);
  }
});

test("첫 쪽만 확인한 뒤 5xx·연결 단절·리다이렉트가 생기면 다음 전송과 자동 재시도를 막는다", async t => {
  for (const failure of [() => Response.json({ error: token }, { status: 503 }),
    () => { throw new Error("연결 끊김"); }, () => new Response(null, { status: 302 })]) {
    let count = 0;
    const { host, config, posted } = await fixture(t, path => path === imagePath && ++count === 2 ? failure() : undefined);
    const input = { ...comic, pages: [...comic.pages, "마지막 장면"] };
    const result = await host.createComic(input);
    assert.equal(result.execution.imagesGenerated, 1);
    assert.equal(result.execution.status, "unknown");
    assert.equal(result.error.retry, "do_not_resend");
    assert.equal((await createAccountHost(config).createComic(input)).replayed, true);
    assert.equal(posted().length, 2);
    assert.deepEqual((await host.listComics()).comics, []);
  }
});

test("서버 한도 거절과 영수증 저장 실패를 구분하고 저장을 다시 시도해도 생성은 한 번이다", async t => {
  const refused = await fixture(t, path => path === imagePath
    ? Response.json({ code: "FREE_AI_IMAGE_DAILY_LIMIT" }, { status: 429 }) : undefined);
  const rejected = await refused.host.createCharacter(portrait);
  assert.equal(rejected.execution.aiExecuted, false);
  assert.equal(rejected.error.code, "FREE_AI_IMAGE_DAILY_LIMIT");
  let saves = 0;
  const { host, posted } = await fixture(t, undefined, { ledgerFactory(directory) {
    const ledger = createLocalTextLedger(directory);
    return { ...ledger, complete(...args) {
      if (++saves === 1) throw new Error("디스크 쓰기 실패");
      return ledger.complete(...args);
    } };
  } });
  const first = await host.createCharacter(portrait);
  assert.equal(first.receiptStorage.retry, "save_only");
  assert.equal(first.persistence.status, "saved");
  const second = await host.createCharacter(portrait);
  assert.equal(second.replayed, true);
  assert.equal(second.receiptStorage.status, "saved");
  assert.equal(posted().length, 1);
});

test("한 쪽짜리 긴 원고도 잘리지 않으며 페이지에 설정한 언어와 입력을 보낸다", async t => {
  const { host, posted } = await fixture(t);
  const input = { ...comic, title: "숲".repeat(160), pages: ["산책".repeat(600)], language: "zh-Hant", artStyleId: "fantasy-epic" };
  const result = await host.createComic(input);
  assert.equal(result.comic.pageCount, 1);
  assert.equal(posted().length, 1);
  const { prompt } = JSON.parse(posted()[0].init.body);
  assert.match(prompt, /Traditional Chinese/u);
  assert.ok(prompt.includes(input.title) && prompt.includes(input.pages[0]));
  assert.ok(prompt.length <= 2000);
});

test("첫 장 직후 무학습 조건이 바뀌면 후속 쪽을 보내지 않는다", async t => {
  let count = 0;
  const { host, posted } = await fixture(t, path => path === statusPath && ++count === 2
    ? Response.json({ images: { ...status, dataUsage: "training" } }) : undefined);
  const result = await host.createComic(comic);
  assert.equal(result.execution.imagesGenerated, 1);
  assert.equal(result.error.retry, "do_not_resend");
  assert.equal(posted().length, 1);
  assert.deepEqual((await host.listComics()).comics, []);
});

test("원장이 사라진 기기에서도 기존 기록과 같은 작업 번호로 이미지를 재생성하지 않는다", async t => {
  const { host, config, directory, posted } = await fixture(t);
  const original = await host.createComic(comic);
  const reset = createAccountHost({ ...config, ledgerFactory: () => createLocalTextLedger(join(directory, "empty-ledger")) });
  const blocked = await reset.createComic({ ...comic, title: "다른 작품" });
  assert.equal(blocked.error.code, "illustration_already_saved");
  assert.equal(blocked.error.retry, "do_not_resend");
  assert.deepEqual((await reset.getComic({ comicId: original.comic.id })).comic, original.comic);
  assert.equal(posted().length, 2);
});

test("보관소 장애는 전송 전과 생성 후를 구분하며 생성 후 장애는 원고를 다시 보내지 않는다", async t => {
  const blocked = await fixture(t);
  await writeFile(blocked.config.stateFile + ".illustrations", "폴더를 만들 수 없는 경로");
  const failed = await blocked.host.createComic(comic);
  assert.equal(failed.execution.aiExecuted, false);
  assert.equal(blocked.posted().length, 0);
  const { host, config, posted } = await fixture(t, async path => {
    if (path !== imagePath) return;
    const folder = config.stateFile + ".illustrations";
    await rename(folder, folder + ".old");
    await writeFile(folder, "저장 장애");
  });
  const result = await host.createCharacter(portrait);
  assert.equal(result.error.code, "illustration_save_failed");
  assert.equal(result.execution.aiExecuted, true);
  assert.equal(result.persistence.status, "not_saved");
  assert.equal(result.error.retry, "do_not_resend");
  assert.equal((await createAccountHost(config).createCharacter(portrait)).replayed, true);
  assert.equal(posted().length, 1);
});
