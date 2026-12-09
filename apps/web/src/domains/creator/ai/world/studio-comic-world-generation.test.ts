// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../planning/__tests__/planning-device-database";
import { useApp } from "@/shared/lib/store";
import { createStudioComicPlaceSnapshot } from "./studio-comic-world-scene";
import { prepareStudioComicWorldScene, currentStudioComicWorldRules } from "./studio-comic-world-generation";
import { browserStudioComicWorldStore, emptyStudioComicWorldLocalSnapshot } from "./studio-comic-world-store";
import { worldDeferred, worldDocument, worldPlace, worldServer } from "./studio-comic-world-test-support";

beforeEach(() => { useApp.setState({ userId: null, sessionToken: null, authGeneration: 1 }); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { useApp.setState({ userId: null, sessionToken: null }); vi.unstubAllGlobals(); });

describe("이미지 생성 직전 세계관 확인", () => {
  it("장소 없이 명시 선택한 활성 규칙도 요청마다 다시 읽는다", async () => {
    const selection = { version: 1 as const, ownerId: null, places: [], ruleIds: ["sun"] };
    const first = await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document: worldDocument }, 0, () => true);
    expect((await prepareStudioComicWorldScene({}, null, undefined, selection)).promptContext).toContain("태양은 둘이다.");
    await browserStudioComicWorldStore.write({ ...first, document: { ...worldDocument, rules: [{ id: "sun", active: true, text: "해는 서쪽에서 뜬다." }] } }, first.localRevision, () => true);
    const next = await prepareStudioComicWorldScene({}, null, undefined, selection);
    expect(next.promptContext).toContain("해는 서쪽에서 뜬다."); expect(next.promptContext).not.toContain("태양은 둘이다.");
  });

  it("다른 장소 수정으로 계정 revision이 올라가도 선택 장소의 snapshot은 유지한다", async () => {
    useApp.setState({ userId: "actor-a" });
    const snapshot = await createStudioComicPlaceSnapshot({ ownerId: "actor-a", revision: 1, document: worldDocument, confirmedInstances: { harbor: worldPlace.instanceId } }, worldPlace.id);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(worldServer({ ...worldDocument,
      places: [worldPlace, { ...worldPlace, id: "school", instanceId: "school-instance", name: "학교" }],
      rules: [{ id: "night", text: "밤은 열 시간이다.", active: true }] }, 99))));
    const result = await prepareStudioComicWorldScene({ worldPlaceSnapshot: snapshot }, "actor-a", undefined,
      { version: 1, ownerId: "actor-a", places: [{ id: worldPlace.id, instanceId: worldPlace.instanceId }], ruleIds: ["night"] });
    expect(result.promptContext).toContain("푸른 지붕과 낮은 선착장"); expect(result.promptContext).toContain("밤은 열 시간이다.");
    expect(snapshot.libraryRevision).toBe(1);
  });

  it("계정 GET 뒤 인증이 바뀌면 옛 계정 결과를 사용하지 않는다", async () => {
    useApp.setState({ userId: "actor-a", authGeneration: 1 });
    const gate = worldDeferred<Response>(); const fetcher = vi.fn(() => gate.promise); vi.stubGlobal("fetch", fetcher);
    const result = prepareStudioComicWorldScene({}, "actor-a");
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    useApp.setState({ userId: "actor-a", authGeneration: 3 });
    gate.resolve(Response.json(worldServer(worldDocument, 3)));
    await expect(result).rejects.toThrow("계정");
  });

  it("동기화 전 기기 초안의 권한 철회도 클라우드의 이전 허용본보다 먼저 적용한다", async () => {
    useApp.setState({ userId: "actor-a" });
    const snapshot = await createStudioComicPlaceSnapshot({ ownerId: "actor-a", revision: 1, document: worldDocument, confirmedInstances: { harbor: worldPlace.instanceId } }, worldPlace.id);
    await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot("actor-a"), baseRevision: 1, dirty: true,
      baseRules: worldDocument.rules, document: { ...worldDocument, places: [{ ...worldPlace, canSendToExternalProvider: false }] } }, 0, () => true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(worldServer(worldDocument, 1))));
    await expect(prepareStudioComicWorldScene({ worldPlaceSnapshot: snapshot }, "actor-a")).rejects.toThrow("권한");
  });

  it("참조의 실제 내용이 바뀌거나 읽기에 실패하면 참조 없는 생성으로 넘기지 않는다", async () => {
    const source = "data:image/png;base64,aGVsbG8=";
    const document = { ...worldDocument, places: [{ ...worldPlace, referenceImage: source }] };
    const snapshot = await createStudioComicPlaceSnapshot({ ownerId: null, revision: 1, document }, worldPlace.id);
    const saved = await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document }, 0, () => true);
    expect((await prepareStudioComicWorldScene({ worldPlaceSnapshot: snapshot }, null)).reference).toMatchObject({ role: "location", dataUrl: source });
    await browserStudioComicWorldStore.write({ ...saved, document: { ...document, places: [{ ...worldPlace, referenceImage: "data:image/png;base64,d29ybGQ=" }] } }, saved.localRevision, () => true);
    await expect(prepareStudioComicWorldScene({ worldPlaceSnapshot: snapshot }, null)).rejects.toThrow("참조 그림이 바뀌었어요");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(createStudioComicPlaceSnapshot({ ownerId: null, revision: 2, document: { ...worldDocument, places: [{ ...worldPlace, referenceImage: "https://example.invalid/place.png" }] } }, worldPlace.id)).rejects.toThrow();
  });

  it("동시 수정된 규칙은 충돌을 알리고 다른 장소만 고친 경우 최신 서버 규칙을 쓴다", () => {
    const local = { ...emptyStudioComicWorldLocalSnapshot("actor-a"), dirty: true, baseRules: worldDocument.rules, document: worldDocument };
    const remote = { ...worldDocument, rules: [{ id: "sun", text: "태양은 하나다.", active: true }] };
    expect(currentStudioComicWorldRules(local, remote)).toEqual(remote.rules);
    expect(() => currentStudioComicWorldRules({ ...local, document: { ...worldDocument, rules: [{ id: "sun", text: "태양은 셋이다.", active: true }] } }, remote)).toThrow("함께 바뀌었어요");
  });
});
