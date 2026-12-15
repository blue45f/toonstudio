import { describe, expect, it, vi } from "vitest";
import { migrateStudioShared3dStageCollectionDocument, resolveStudioShared3dStageCollectionForBundle } from "../../workspace/shared-3d-stage-collection";
import { materializeStoryNativeStagePage, recoverStoryNativeStageFromPage } from "./story-native-stage-page";
import { storyNativeStageTestPng, storyNativeStageTestSnapshot } from "./story-native-stage-test-fixture";
import type { PageState } from "../../project/page-state";

vi.mock("@/shared/lib/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n")>();
  const { default: ko } = await import("../../../../../public/i18n/app/storyNativeStage/ko.json");
  return { ...actual, translateNow: (...args: Parameters<typeof actual.translateNow>) => {
    const value: unknown = Reflect.get(ko, args[0]);
    return typeof value === "string" ? value : actual.translateNow(...args);
  } };
});

function fixture() {
  const snapshot = storyNativeStageTestSnapshot();
  const page: PageState = { id: "story-page", bg: "#ffffff", bgGrad: null, canvasH: 900, elements: [
    { id: "story-frame", type: "frame", x: 20, y: 20, width: 600, height: 700, strokeWidth: 0 },
    { id: "story-image", type: "image", src: snapshot.record.composite.dataUrl, x: -40, y: 20, width: 900, height: 675, rotation: 0, frameClipId: "story-frame", noClip: false },
    { id: "story-dialogue", type: "text", text: "원래 대사", x: 30, y: 30, width: 400, fontSize: 24, fill: "#111111", rotation: 0 },
  ] };
  return { snapshot, page };
}

describe("콘티 캡처의 실제 네이티브 SharedStage 계획", () => {
  it("기존 planner로 두 캐릭터·배경·배치·숨김 영수증을 같은 페이지에 보관한다", () => {
    const { snapshot, page } = fixture(), before = JSON.stringify(page);
    const next = materializeStoryNativeStagePage({ page, snapshot, imageElementId: "story-image" });
    expect(JSON.stringify(page)).toBe(before);
    expect(next.elements.slice(0, 3).map(({ id }) => id)).toEqual(["story-frame", "story-image", "story-dialogue"]);
    const image = next.elements.find(({ id }) => id === "story-image");
    expect(image).toMatchObject({ src: snapshot.record.composite.dataUrl, x: -40, y: 20, width: 900, height: 675, frameClipId: "story-frame", noClip: false });
    expect(next.elements.filter((element) => element.type === "image" && element.vrmScene).map((element) => ({ hidden: element.hidden, scene: element.type === "image" ? element.vrmScene : null })))
      .toEqual(snapshot.record.actors.map((actor) => ({ hidden: true, scene: actor.scene })));
    expect(resolveStudioShared3dStageCollectionForBundle(next.shared3dStage, next.elements, "story-page-native-bg").phase).toBe("ready");
    expect(recoverStoryNativeStageFromPage(JSON.parse(JSON.stringify(next)), snapshot.record.scope, snapshot.reference)).toEqual(snapshot);
  });

  it("문자열 영수증만 복사한 원고나 사라진 원본 레이어는 복구하지 않는다", () => {
    const { snapshot, page } = fixture();
    const next = materializeStoryNativeStagePage({ page, snapshot, imageElementId: "story-image" });
    expect(() => recoverStoryNativeStageFromPage({ ...next, shared3dStage: undefined }, snapshot.record.scope, snapshot.reference)).toThrow(/공유 장면/u);
    expect(() => recoverStoryNativeStageFromPage({ ...next, elements: next.elements.filter(({ id }) => id !== "story-page-native-actor-1") }, snapshot.record.scope, snapshot.reference)).toThrow();
    expect(() => materializeStoryNativeStagePage({ page: next, snapshot, imageElementId: "story-image" })).toThrow();
  });

  it("전체 PNG 또는 실제 SharedStage 배치가 편집된 경우 오래된 영수증 복구를 거절한다", () => {
    const { snapshot, page } = fixture();
    const next = materializeStoryNativeStagePage({ page, snapshot, imageElementId: "story-image" });
    const repainted = { ...next, elements: next.elements.map((element) => element.id === "story-image" && element.type === "image" ? { ...element, src: storyNativeStageTestPng(8) } : element) };
    expect(() => recoverStoryNativeStageFromPage(repainted, snapshot.record.scope, snapshot.reference)).toThrow(/영수증/u);
    const stage = migrateStudioShared3dStageCollectionDocument(next.shared3dStage);
    if (!stage) throw new Error("실제 네이티브 계획이 Stage를 만들지 않음");
    const moved: PageState = { ...next, shared3dStage: { ...stage, stages: stage.stages.map((entry) => ({ ...entry,
      characters: entry.characters.map((actor) => ({ ...actor, placement: { position: [0, 1, 0], rotationY: 0 } })),
    })) } };
    expect(() => recoverStoryNativeStageFromPage(moved, snapshot.record.scope, snapshot.reference)).toThrow(/영수증/u);
  });
});
