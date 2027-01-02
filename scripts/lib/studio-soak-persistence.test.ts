import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { afterEach, describe, expect, it, vi } from "vitest";

import { studioPagesHistoryDocumentKey } from "../../apps/web/src/domains/creator/studio-cuttoon-editor/runtime/history/studio-pages-history-recovery-identity";

import { openStudioMainMenu } from "./studio-shell-interactions";
import {
  assertStudioSoakRecoveredDocument,
  parseStudioSoakLiveDocument,
  resolveStudioSoakAutosaveKey,
  STUDIO_SOAK_PERSISTENCE_SCOPE,
  StudioSoakPersistenceMismatchError,
  studioSoakArtworkContentFromHistogram,
  studioSoakArtworkHasInk,
  studioSoakDocumentSemanticSha256,
  studioSoakDurableDocumentIssues,
  studioSoakPersistenceRecoveryIssues,
  verifyStudioSoakPersistenceRecovery,
  type StudioSoakPersistenceCheckpoint,
  type StudioSoakTerminalStroke,
} from "./studio-soak-persistence";
import { readDurableStudioAutosaveDocument } from "./studio-verify-durable-autosave.mjs";
import { completeStudioRecovery } from "./studio-verify-recovery";


import type { StudioDurableAutosaveDocument } from "./studio-verify-durable-autosave.mjs";
import type { StudioRecoveryReceipt } from "./studio-verify-recovery";
import type { Page } from "playwright";

vi.mock("./studio-shell-interactions", () => ({ openStudioMainMenu: vi.fn() }));
vi.mock("./studio-verify-durable-autosave.mjs", () => ({ readDurableStudioAutosaveDocument: vi.fn(), readDurableStudioAutosaveError: vi.fn() }));
vi.mock("./studio-verify-recovery", async (original) => ({
  ...await original<typeof import("./studio-verify-recovery")>(), observeStudioRecovery: vi.fn(), completeStudioRecovery: vi.fn(),
}));
afterEach(() => { vi.clearAllMocks(); });

const key = "toonstudio-studio-autosave:v12:guest:new";
const startedAt = Date.parse("2026-12-07T00:00:01.000Z");
const savedAt = "2026-12-07T00:00:02.000Z";
const now = startedAt + 2_000;
const stroke: StudioSoakTerminalStroke = { cycle: 600, acceptedByDocument: true, changedPixels: 240,
  strokeStartedAtEpochMs: startedAt, layerCountBefore: 1, layerCountAfter: 2 };

function project() {
  return { version: 2, savedAt, currentPageId: "current", title: "소크 검증 원고", customMetadata: { preserve: true },
    pagesList: [{ id: "current", bg: "#ffffff", bgGrad: null, canvasH: 1080,
      elements: [{ id: "hidden", type: "draw", hidden: true, opacity: 0.3, points: [1, 2, 3, 4], savedAt: "내용의 시각" },
        { id: "terminal", type: "draw", points: [10, 20, 30, 40], strokeWidth: 6, stroke: "#000000" }],
      groups: [{ id: "group", hidden: true, elementIds: ["hidden"] }] },
    { id: "another", elements: [{ id: "other-page-ink", type: "draw", points: [1, 2, 3, 4] }], canvasH: 1440 }],
    master: { elements: [{ id: "master", type: "text", text: "보존" }] } };
}

function live(payload: unknown = project()) { return parseStudioSoakLiveDocument(JSON.stringify({
  format: { id: "studio-project", version: 2 }, document: { id: "test", updatedAt: "포장 시각" }, payload: { type: "studio-project", data: payload },
})); }

function durable(payload = project()): StudioDurableAutosaveDocument {
  return { key, raw: JSON.stringify(payload), savedAt: payload.savedAt,
    currentPageId: payload.currentPageId, pagesList: payload.pagesList };
}

function checkpoint(): StudioSoakPersistenceCheckpoint {
  return { scope: STUDIO_SOAK_PERSISTENCE_SCOPE, sessionId: "aged", pageEpochBefore: startedAt - 18_000_000,
    key, savedAtBefore: savedAt, checkpointAtEpochMs: now, semanticSha256Before: live().semanticSha256,
    durableSha256Before: live().semanticSha256, terminalStrokeIds: ["terminal"], stroke,
    artworkCrop: { leftRatio: 0.1, topRatio: 0.1, rightRatio: 0.8, bottomRatio: 0.8 },
    artworkSha256Before: "sha", artworkContentBefore: inkContent(),
    files: { liveBefore: "/test/live.json", durableBefore: "/test/durable.json", artworkBefore: "/test/before.png" } };
}

function inkContent() { return studioSoakArtworkContentFromHistogram(100, 500, [[0xffffffff, 49_900], [0x000000ff, 100]]); }

const recovery: StudioRecoveryReceipt = { recoveryMode: "automatic", recoveryBannerObserved: true,
  automaticRestoreObserved: true, automaticRestoreCompleted: true, restoreActionCompleted: false };

function recovered() {
  return { checkpoint: checkpoint(), identity: { sessionId: "aged", pageEpoch: now + 1_000, key },
    sessionId: "aged", live: live(), pixels: { changedPixels: 0, totalPixels: 50_000, maxChannelDelta: 0 }, artworkContentAfter: inkContent(), recovery };
}

describe("소크의 실제 JSON 원고 의미 비교", () => {
  it("선택 페이지와 무관하게 내보낸 순서의 첫 페이지를 history 식별자로 사용한다", () => {
    const value = project();
    value.currentPageId = "another";
    expect(live(value).firstPageId).toBe("current");
    value.pagesList[0]!.id = "";
    expect(() => live(value)).toThrow();
  });

  it("객체 키 순서와 최상위 저장 시각만 달라도 같은 전체 원고로 판정한다", () => {
    const before = project();
    const after = Object.fromEntries(Object.entries({ ...before, savedAt: "2026-12-07T00:00:03.000Z" }).reverse());
    expect(live(before).semanticSha256).toBe(live(after).semanticSha256);
  });

  it.each(["hidden-ink", "hidden-visibility", "group", "another-page", "master", "nested-time", "unknown-field"])(
    "픽셀에서 보이지 않는 %s 변경도 빠뜨리지 않는다", (mutation) => {
      const value = project();
      if (mutation === "hidden-ink") value.pagesList[0]!.elements[0]!.points = [10, 20, 30, 40];
      if (mutation === "hidden-visibility") Object.assign(value.pagesList[0]!.elements[0]!, { hidden: false });
      if (mutation === "group") value.pagesList[0]!.groups![0]!.elementIds = [];
      if (mutation === "another-page") value.pagesList[1]!.elements = [];
      if (mutation === "master") value.master.elements[0]!.text = "유실";
      if (mutation === "nested-time") Object.assign(value.pagesList[0]!.elements[0]!, { savedAt: "달라진 내용" });
      if (mutation === "unknown-field") value.customMetadata.preserve = false;
      expect(live(value).semanticSha256).not.toBe(live().semanticSha256);
    },
  );

  it("레이어 순서 변경을 의미 변경으로 판정한다", () => {
    const value = project(); value.pagesList[0]!.elements.reverse();
    expect(live(value).semanticSha256).not.toBe(live().semanticSha256);
  });

  it.each([
    { pagesList: [], currentPageId: "missing" },
    { pagesList: [{ id: "current", elements: [] }], currentPageId: "foreign" },
    { pagesList: [{ id: "current", elements: [{ id: "same" }, { id: "same" }] }], currentPageId: "current" },
    { pagesList: [{ id: "current", elements: [{}] }], currentPageId: "current" },
  ])("손상된 원고를 정상 비교 기준으로 사용하지 않는다", (value) => {
    expect(() => live(value)).toThrow();
  });

  it("비어 있는 baseline의 해시는 제공하되 복구 합격 근거로 쓰지 않는다", () => {
    const empty = project(); empty.pagesList[0]!.elements = [];
    expect(live(empty).elementCount).toBe(0);
    expect(studioSoakDurableDocumentIssues({ durable: durable(empty), live: live(empty), key, stroke, nowEpochMs: now }))
      .toContain("terminal-stroke-count");
  });

  it("undefined를 조용히 누락해서 다른 원고를 같은 해시로 만들지 않는다", () => {
    expect(() => studioSoakDocumentSemanticSha256({ pagesList: [], unknown: undefined })).toThrow();
  });
});

describe("소크의 최신 영속 저장 영수증", () => {
  it("마지막 실제 획과 숨긴 레이어가 모두 보존된 최신 저장만 채택한다", () => {
    expect(studioSoakDurableDocumentIssues({ durable: durable(), live: live(), key, stroke, nowEpochMs: now })).toEqual([]);
  });

  it.each(["missing", "stale", "future", "wrong-key", "wrong-page", "last-stroke", "hidden-layer", "malformed"])(
    "%s 저장을 거부한다", (mutation) => {
      let value: StudioDurableAutosaveDocument | null = durable();
      if (mutation === "missing") value = null;
      if (mutation === "stale") value = { ...value!, savedAt: new Date(startedAt - 1).toISOString() };
      if (mutation === "future") value = { ...value!, savedAt: new Date(now + 1).toISOString() };
      if (mutation === "wrong-key") value = { ...value!, key: "other-document" };
      if (mutation === "wrong-page") value = { ...value!, currentPageId: "another" };
      if (mutation === "malformed") value = { ...value!, raw: "not-json" };
      if (mutation === "last-stroke" || mutation === "hidden-layer") {
        const payload = project(); payload.pagesList[0]!.elements.splice(mutation === "last-stroke" ? 1 : 0, 1);
        value = durable(payload);
      }
      expect(studioSoakDurableDocumentIssues({ durable: value, live: live(), key, stroke, nowEpochMs: now }).length).toBeGreaterThan(0);
    },
  );

  it.each([
    { acceptedByDocument: false }, { changedPixels: 0 }, { layerCountBefore: 2 }, { layerCountAfter: 3 },
    { strokeStartedAtEpochMs: Number.NaN }, { layerCountBefore: null },
  ])("마지막 획 증거가 불완전하면 저장 시각만으로 통과하지 않는다", (change) => {
    expect(studioSoakDurableDocumentIssues({ durable: durable(), live: live(), key, stroke: { ...stroke, ...change }, nowEpochMs: now }).length).toBeGreaterThan(0);
  });

  it("빈 draw 요소의 동일한 저장·복구를 성공으로 세지 않는다", () => {
    const empty = project(); empty.pagesList[0]!.elements[1]!.points = [];
    expect(studioSoakDurableDocumentIssues({ durable: durable(empty), live: live(empty), key, stroke, nowEpochMs: now }))
      .toContain("terminal-stroke-empty");
  });

  it("제품 lifecycle 영수증이 바뀌어도 원고 자체는 정확히 대조한다", () => {
    const payload = { ...project(), lifecycleDurability: { kind: "lifecycle-snapshot", reason: "pagehide", savedAt } };
    expect(studioSoakDurableDocumentIssues({ durable: { ...durable(), raw: JSON.stringify(payload) }, live: live(), key, stroke, nowEpochMs: now })).toEqual([]);
  });
});

describe("같은 세션 reload 복구의 합격 경계", () => {
  it("새 page epoch·실제 UI 영수증·전체 원고·정확한 PNG 픽셀이 모두 필요하다", () => {
    expect(studioSoakPersistenceRecoveryIssues(recovered())).toEqual([]);
  });

  it.each(["session", "checkpoint-session", "same-epoch", "older-epoch", "key", "hidden-layer", "missing-id", "ui", "pixels", "delta", "empty-pixels", "blank-before", "blank-after"])(
    "%s 불일치를 거부한다", (mutation) => {
      const value = recovered();
      if (mutation === "session") value.identity.sessionId = "fresh-session";
      if (mutation === "checkpoint-session") value.checkpoint = { ...value.checkpoint, sessionId: "fresh-session" };
      if (mutation === "same-epoch") value.identity.pageEpoch = value.checkpoint.pageEpochBefore;
      if (mutation === "older-epoch") value.identity.pageEpoch = value.checkpoint.pageEpochBefore - 1;
      if (mutation === "key") value.identity.key = "foreign";
      if (mutation === "hidden-layer") { const payload = project(); Object.assign(payload.pagesList[0]!.elements[0]!, { hidden: false }); value.live = live(payload); }
      if (mutation === "missing-id") value.checkpoint = { ...value.checkpoint, terminalStrokeIds: ["not-restored"] };
      if (mutation === "ui") value.recovery = { ...recovery, recoveryBannerObserved: false };
      if (mutation === "pixels") value.pixels.changedPixels = 1;
      if (mutation === "delta") value.pixels.maxChannelDelta = 1;
      if (mutation === "empty-pixels") value.pixels.totalPixels = 0;
      if (mutation === "blank-before") value.checkpoint = { ...value.checkpoint, artworkContentBefore: { ...inkContent(), variedPixels: 0 } };
      if (mutation === "blank-after") value.artworkContentAfter = { ...inkContent(), variedPixels: 0 };
      expect(studioSoakPersistenceRecoveryIssues(value).length).toBeGreaterThan(0);
    },
  );

  it("실제 마지막 획 유실은 저장 대기를 시작하기 전에 typed 제품 실패로 구별한다", () => {
    const payload = project(); payload.pagesList[0]!.elements.pop();
    let observed: unknown;
    try { assertStudioSoakRecoveredDocument(checkpoint(), live(payload)); }
    catch (error) { observed = error; }
    expect(observed).toBeInstanceOf(StudioSoakPersistenceMismatchError);
    expect((observed as StudioSoakPersistenceMismatchError).issues).toEqual(["recovered-document-mismatch", "recovered-terminal-stroke-missing"]);
  });

  it("정상 복구에는 실패를 만들어 내지 않는다", () => {
    expect(() => assertStudioSoakRecoveredDocument(checkpoint(), live())).not.toThrow();
  });

  it("실제 어댑터 흐름에서 복구 JSON을 보존하고 유실을 저장 polling timeout으로 바꾸지 않는다", async () => {
    const directory = await mkdtemp(join(tmpdir(), "studio-soak-recovery-"));
    try {
      const lost = project(); lost.pagesList[0]!.elements.pop();
      const downloads = [live().raw, live(lost).raw];
      const evidence = checkpoint();
      const beforeBytes = Buffer.from("이미 수집한 원본 PNG 어댑터 증거");
      const beforePath = join(directory, "before.png");
      await writeFile(beforePath, beforeBytes);
      const stored = { ...evidence, artworkSha256Before: createHash("sha256").update(beforeBytes).digest("hex"),
        files: { ...evidence.files, artworkBefore: beforePath } };
      const click = vi.fn(async () => undefined);
      vi.mocked(openStudioMainMenu).mockResolvedValue({ locator: () => ({ click }) } as unknown as Awaited<ReturnType<typeof openStudioMainMenu>>);
      vi.mocked(completeStudioRecovery).mockResolvedValue(recovery);
      const reload = vi.fn(async () => undefined);
      const page = { context: () => context, reload,
        evaluate: async () => ({ sessionId: "aged", pageEpoch: evidence.pageEpochBefore, timeOrigin: evidence.pageEpochBefore,
          url: "http://127.0.0.1:5191/studio/canvas", held: [key, studioPagesHistoryDocumentKey(live().firstPageId)]
            .map(documentKey => "toonstudio-studio-autosave-document:" + createHash("sha256").update(documentKey).digest("hex").slice(0, 48)) }),
        locator: () => ({ waitFor: async () => undefined }), keyboard: { press: async () => undefined },
        waitForEvent: async () => ({ failure: async () => null, createReadStream: async () => Readable.from([Buffer.from(downloads.shift()!)]) }),
      } as unknown as Page;
      const context = { pages: () => [page] };
      await expect(verifyStudioSoakPersistenceRecovery(page, stored, { sessionId: "aged", outputDirectory: directory }))
        .rejects.toMatchObject({ name: "StudioSoakPersistenceMismatchError", issues: ["recovered-document-mismatch", "recovered-terminal-stroke-missing"] });
      expect(reload).toHaveBeenCalledOnce();
      expect(click).toHaveBeenCalledTimes(2);
      expect(readDurableStudioAutosaveDocument).not.toHaveBeenCalled();
      expect(await readFile(join(directory, "persistence-live-after.json"), "utf8")).toBe(live(lost).raw);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});

describe("PNG 자체의 비어 있지 않은 원고 증거", () => {
  it("실제 RGBA 히스토그램의 배경과 획 픽셀 수·대비를 확인한다", () => {
    expect(inkContent()).toEqual({ width: 100, height: 500, totalPixels: 50_000, variedPixels: 100, maxChannelDelta: 255 });
    expect(studioSoakArtworkHasInk(inkContent())).toBe(true);
  });
  it.each([
    [[0xffffffff, 100]], [[0, 100]], [[0xffffffff, 99], [0x000000ff, 1]], [[0xffffffff, 80], [0xf8f8f8ff, 20]],
  ].map(histogram => ({ histogram })))("흰 종이·투명 PNG·잡음 픽셀을 원고 복구로 통과시키지 않는다", ({ histogram }) => {
    expect(studioSoakArtworkHasInk(studioSoakArtworkContentFromHistogram(10, 10, histogram as [number, number][]))).toBe(false);
  });
  it.each([[[0xffffffff, 99]], [[0xffffffff, 50], [0xffffffff, 50]], [[-1, 100]], [[0xffffffff, 0]]].map(histogram => ({ histogram })))(
    "누락되거나 중복된 디코딩 히스토그램을 거부한다", ({ histogram }) => {
      expect(() => studioSoakArtworkContentFromHistogram(10, 10, histogram as [number, number][])).toThrow();
    },
  );
});

describe("활성 제품 문서 키의 실제 lock 확인", () => {
  const held = "toonstudio-studio-autosave-document:" + createHash("sha256").update(key).digest("hex").slice(0, 48);
  it("게스트 새 원고 경로와 실제 단일 문서 lock을 함께 확인한다", () => {
    expect(resolveStudioSoakAutosaveKey("http://127.0.0.1:5191/studio/canvas", ["unrelated-read-lock", held])).toBe(key);
  });
  const historyLock = (firstPageId: string) => "toonstudio-studio-autosave-document:" + createHash("sha256").update(studioPagesHistoryDocumentKey(firstPageId)).digest("hex").slice(0, 48);
  it("실제 원고 첫 페이지의 history 잠금만 추가로 허용한다", () => {
    const pageId = "jam-page-work-instant-test-1234";
    expect(resolveStudioSoakAutosaveKey("http://127.0.0.1:5191/studio/canvas?room=work-instant-test-1234", [historyLock(pageId), held], pageId)).toBe(key);
  });
  it.each([
    { locks: [historyLock("first")], first: "first" },
    { locks: [held, historyLock("other")], first: "first" },
    { locks: [held, historyLock("first"), historyLock("other")], first: "first" },
    { locks: [held, held], first: "first" },
    { locks: [held, historyLock("first"), historyLock("first")], first: "first" },
    { locks: [held, historyLock("first")], first: "" },
  ])("잘못된 history·중복 lock은 원고 증거로 인정하지 않는다", ({ locks, first }) => {
    expect(() => resolveStudioSoakAutosaveKey("http://127.0.0.1:5191/studio/canvas", locks, first)).toThrow();
  });
  it.each([
    { path: "/studio/canvas", locks: [] },
    { path: "/studio/canvas", locks: [held, held + "foreign"] },
    { path: "/studio/canvas", locks: [held + "foreign"] },
    { path: "/studio/project/p/document/d", locks: [held] },
    { path: "/studio/canvas?workId=foreign", locks: [held] },
  ])("다른 문서·미확인 키로 저장 검사를 대체하지 않는다", ({ path, locks }) => {
    expect(() => resolveStudioSoakAutosaveKey("http://127.0.0.1:5191" + path, locks)).toThrow();
  });
});
