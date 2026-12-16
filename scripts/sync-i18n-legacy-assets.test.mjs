import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { computeI18nLegacyInputsHash, synchronizeLegacyI18nAssets } from "./sync-i18n-legacy-assets.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("recovers stranded translations, preserves newer namespace copy, and reports honest fallback coverage", () => {
  const root = mkdtempSync(join(tmpdir(), "i18n-legacy-contract-"));
  const write = (relative, value) => {
    const filename = join(root, relative);
    mkdirSync(join(filename, ".."), { recursive: true });
    writeFileSync(filename, JSON.stringify(value, null, 2) + "\n");
  };
  const read = (relative) => JSON.parse(readFileSync(join(root, relative), "utf8"));
  try {
    for (const locale of ["en", "ko", "ja"]) {
      write(`app/${locale}.json`, { "route.search": locale + " search", "route.home": "old" });
      write(`app/route/${locale}.json`, { "route.home": locale + " home", ...(locale === "en" ? { "route.share": "Share" } : {}) });
      write(`admin/${locale}.json`, { "admin.title": "old admin" });
      write(`admin/admin/${locale}.json`, { "admin.title": locale + " admin" });
      write(`studio/${locale}.json`, { "studio.commandBar.slot": "old slot" });
      write(`studio/commandBar/${locale}.json`, { "studio.commandBar.slot": locale + " {index}" });
      write(`studio/settings/${locale}.json`, { "studio.settings.tool.characterShaper": locale + " character shaper" });
    }
    const stale = synchronizeLegacyI18nAssets(root, { check: true });
    assert.ok(stale.length > 0);
    assert.equal(read("app/en.json")["route.home"], "old", "check mode must not write");
    assert.throws(
      () => synchronizeLegacyI18nAssets(root, { materializeFlat: true }),
      /app[/\\]route[/\\]en\.json/u,
    );
    assert.equal(read("app/en.json")["route.home"], "old", "검증 실패 시 평면 팩도 쓰지 않는다");
    synchronizeLegacyI18nAssets(root);
    write("app/route/ko.json", { ...read("app/route/ko.json"), "route.home": "새 홈" });
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { materializeFlat: true }), [join(root, "app/ko.json")]);
    assert.equal(read("app/ko.json")["route.home"], "새 홈");
    assert.equal(read("app/route/ja.json")["route.search"], "ja search");
    assert.equal(read("app/ja.json")["route.home"], "ja home");
    assert.equal(read("app/ja.json")["route.share"], "Share", "English fallback must not masquerade as translated copy");
    assert.equal(read("admin/ja.json")["admin.title"], "ja admin");
    assert.deepEqual(read("studio/ja.json"), {
      "studio.commandBar.slot": "ja {index}",
      "studio.settings.tool.characterShaper": "ja character shaper",
    });
    assert.deepEqual(read("studio/commandBar/ja.json"), { "studio.commandBar.slot": "ja {index}" });
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { check: true }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("I18N_GUIDE §3: ko/en만 작성한 신규 네임스페이스의 나머지 로케일 파일을 영어 폴백으로 만들고 다시 실행해도 같다", () => {
  const root = mkdtempSync(join(tmpdir(), "i18n-legacy-new-namespace-"));
  const write = (relative, value) => {
    const filename = join(root, relative);
    mkdirSync(join(filename, ".."), { recursive: true });
    writeFileSync(filename, JSON.stringify(value, null, 2) + "\n");
  };
  const read = (relative) => JSON.parse(readFileSync(join(root, relative), "utf8"));
  try {
    for (const locale of ["en", "ko", "ja"]) {
      // admin·studio 는 이 시나리오와 무관하지만 동기화는 세 묶음을 함께 훑는다.
      write(`admin/${locale}.json`, { "admin.title": locale + " admin" });
      write(`admin/admin/${locale}.json`, { "admin.title": locale + " admin" });
      write(`studio/${locale}.json`, { "studio.commandBar.slot": locale + " slot" });
      write(`studio/commandBar/${locale}.json`, { "studio.commandBar.slot": locale + " slot" });
      // 기존 네임스페이스(route)는 세 로케일 모두 파일이 있고, ja 는 이미 번역돼 있다.
      write(`app/route/${locale}.json`, { "route.home": locale === "ja" ? "ホーム" : locale + " home" });
      write(`app/${locale}.json`, { "route.home": locale === "ja" ? "ホーム" : locale + " home" });
    }
    // 신규 네임스페이스(market)는 정본 쌍(ko/en)만 있고 ja 파일이 없다. 평면 자산에는 아직 키가 없다.
    write("app/market/ko.json", { "market.title": "마켓", "market.empty": "비어 있어요" });
    write("app/market/en.json", { "market.title": "Market", "market.empty": "Nothing here" });

    // 예전에는 "Missing fallback namespace" 로 중단했다. 이제는 만들어야 할 파일로 보고한다.
    const stale = synchronizeLegacyI18nAssets(root, { check: true });
    assert.ok(stale.some((file) => file.endsWith(join("market", "ja.json"))), "누락된 ja 파일이 갱신 대상에 있어야 한다");
    assert.equal(existsSync(join(root, "app/market/ja.json")), false, "check 모드는 파일을 만들지 않는다");

    // studio 묶음: ko/en 에만 새 키가 생기면 나머지 로케일도 같은 키 집합을 유지하도록 영어 폴백을 받는다.
    write("studio/commandBar/ko.json", { "studio.commandBar.slot": "ko slot", "studio.commandBar.extra": "추가 키" });
    write("studio/commandBar/en.json", { "studio.commandBar.slot": "en slot", "studio.commandBar.extra": "Extra key" });
    // admin 묶음은 ko/en 이 정본이고 나머지 로케일은 부분 팩이라 채우지 않는다.
    write("admin/admin/ko.json", { "admin.title": "ko admin", "admin.extra": "운영 추가" });
    write("admin/admin/en.json", { "admin.title": "en admin", "admin.extra": "Admin extra" });

    synchronizeLegacyI18nAssets(root);
    assert.deepEqual(read("app/market/ja.json"), {
      "market.title": "Market",
      "market.empty": "Nothing here",
    }, "번역이 없는 로케일은 영어 원문 폴백을 받는다");
    assert.deepEqual(read("studio/commandBar/ja.json"), {
      "studio.commandBar.slot": "ja slot",
      "studio.commandBar.extra": "Extra key",
    }, "studio 팩도 번역이 없는 키는 영어 원문 폴백을 받고 이미 있는 값은 그대로 둔다");
    assert.deepEqual(read("admin/admin/ja.json"), { "admin.title": "ja admin" }, "admin 은 채우지 않는다");
    assert.equal(read("app/route/ja.json")["route.home"], "ホーム", "이미 번역된 값은 건드리지 않는다");
    assert.equal(read("app/ja.json")["market.title"], "Market", "평면 자산에도 새 키가 반영된다");
    assert.equal(read("app/ja.json")["route.home"], "ホーム");
    // 새로 만든 네임스페이스가 있어도 평면 자산의 병합 순서는 네임스페이스 이름순이다(다시 실행해도 변하지 않는 조건).
    assert.deepEqual(Object.keys(read("app/ja.json")), ["market.title", "market.empty", "route.home"]);
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { check: true }), [], "두 번째 실행은 아무것도 바꾸지 않는다");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function writeMinimalI18nTree(root) {
  const write = (relative, value) => {
    const filename = join(root, relative);
    mkdirSync(join(filename, ".."), { recursive: true });
    writeFileSync(filename, JSON.stringify(value, null, 2) + "\n");
  };
  for (const locale of ["en", "ko"]) {
    write(`app/${locale}.json`, { "route.home": `${locale} home` });
    write(`app/route/${locale}.json`, { "route.home": `${locale} home` });
    write(`admin/${locale}.json`, { "admin.title": `${locale} admin` });
    write(`admin/admin/${locale}.json`, { "admin.title": `${locale} admin` });
    write(`studio/${locale}.json`, { "studio.slot": `${locale} slot` });
    write(`studio/command/${locale}.json`, { "studio.slot": `${locale} slot` });
  }
}

test("uses stamp cache, verifies flat outputs on hit, recovers tampering, and honors check/force flags", () => {
  const root = mkdtempSync(join(tmpdir(), "i18n-legacy-cache-"));
  const cacheFile = join(root, ".cache-stamp.json");
  try {
    writeMinimalI18nTree(root);
    assert.equal(computeI18nLegacyInputsHash(root).mode, "disk-hash");
    writeFileSync(join(root, "app/en.json"), "{}\n");

    const updated = synchronizeLegacyI18nAssets(root, { cacheFile });
    assert.ok(updated.includes(join(root, "app/en.json")));
    assert.equal(existsSync(cacheFile), true);

    const flatFile = join(root, "app/en.json");
    const canonical = readFileSync(flatFile, "utf8");
    const past = new Date("2020-01-01T00:00:00.000Z");
    utimesSync(flatFile, past, past);

    assert.deepEqual(synchronizeLegacyI18nAssets(root, { cacheFile }), []);
    assert.equal(statSync(flatFile).mtimeMs, past.getTime());

    writeFileSync(flatFile, '{"route.home":"tampered"}\n');
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { check: true, cacheFile }), [flatFile]);
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { cacheFile }), [flatFile]);
    assert.equal(readFileSync(flatFile, "utf8"), canonical);

    utimesSync(flatFile, past, past);
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { force: true, cacheFile }), []);
    assert.ok(statSync(flatFile).mtimeMs > past.getTime());
    assert.deepEqual(synchronizeLegacyI18nAssets(root, { materializeFlat: true, force: true, cacheFile }), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function isolatedGitEnv() {
  const env = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_PREFIX",
  ]) {
    delete env[key];
  }
  return env;
}

test("uses clean git tree hash fast path and falls back fail-closed on dirty working tree", () => {
  const repo = mkdtempSync(join(tmpdir(), "i18n-legacy-git-"));
  const i18nDir = join(repo, "i18n");
  const gitEnv = isolatedGitEnv();
  try {
    writeMinimalI18nTree(i18nDir);
    execFileSync("git", ["init", "-b", "main"], { cwd: repo, env: gitEnv, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repo, env: gitEnv, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo, env: gitEnv, stdio: "ignore" });
    execFileSync("git", ["add", "-A"], { cwd: repo, env: gitEnv, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo, env: gitEnv, stdio: "ignore" });

    const cleanHash = computeI18nLegacyInputsHash(i18nDir);
    assert.equal(cleanHash.mode, "git-tree");

    writeFileSync(join(i18nDir, "app/route/en.json"), JSON.stringify({ "route.home": "edited" }, null, 2) + "\n");
    const dirtyHash = computeI18nLegacyInputsHash(i18nDir);
    assert.equal(dirtyHash.mode, "disk-hash");
    assert.notEqual(dirtyHash.digest, cleanHash.digest);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
