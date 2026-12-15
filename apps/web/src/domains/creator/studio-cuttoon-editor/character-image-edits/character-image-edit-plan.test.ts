import { describe, expect, it } from "vitest";

import { readCharacterImagePreset } from "../../comic/character-image-presets";
import { createDefaultStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../../project/project-file";
import {
  captureCharacterImageEdit, characterImageEditPrompt, isCharacterImageEditCurrent, planCharacterImageEdit,
  type CharacterImageEditHost,
} from "./character-image-edit-plan";
import { characterEditHostFixture, characterImageFixture, EDIT_PROVENANCE, RESULT_PNG, SOURCE_PNG } from "./character-image-edit.test-fixture";

const RESULT = { dataUrl: RESULT_PNG, provenance: EDIT_PROVENANCE };

describe("캐릭터 그림 수정 계획", () => {
  it("가져온 선택값은 지원하는 항목만 읽고 누락된 표정·포즈를 추정하지 않는다", () => {
    expect(readCharacterImagePreset({ expressionId: "happy", poseId: "unknown", outfitId: "school-summer", secret: "ignore" }))
      .toEqual({ expressionId: "happy", outfitId: "school-summer" });
    expect(readCharacterImagePreset(null)).toEqual({});
    expect(readCharacterImagePreset(["happy"])).toEqual({});
    const host = characterEditHostFixture();
    expect(() => captureCharacterImageEdit(host, {}, 1, 1)).toThrow();
    expect(() => captureCharacterImageEdit(host, { outfitId: "unknown" }, 1, 1)).toThrow();
  });

  it("표정 요청은 원본의 포즈와 의상을 유지하고 선택한 지시만 전달한다", () => {
    const prompt = characterImageEditPrompt({ expressionId: "happy" });
    expect(prompt).toContain("happy");
    expect(prompt).toContain("Keep the current body pose");
    expect(prompt).toContain("Keep the current clothing");
    expect(prompt).toContain("same identity");
    expect(prompt).not.toContain("casual-daily");
    expect(characterImageEditPrompt({ poseId: "wave", outfitId: "school-summer" })).toContain("교복 하복");
  });

  it("원본 보존·실제 src·선택값을 하나의 commit 계획에 모으고 입력 원고는 바꾸지 않는다", () => {
    const image = characterImageFixture({ characterImagePreset: { poseId: "sitting" } });
    const host = characterEditHostFixture({ selected: image, elements: [image] });
    const basis = captureCharacterImageEdit(host, { expressionId: "happy" }, 4, 6);
    expect(host.selected).toBe(image);
    expect(host.commit).not.toHaveBeenCalled();
    expect(image.characterImagePreset).toEqual({ poseId: "sitting" });
    const plan = planCharacterImageEdit(basis, host, RESULT, 4, 6);
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("수정 계획이 거부됐어요.");
    expect(plan.backupAdded).toBe(true);
    expect(plan.elements).toHaveLength(2);
    expect(plan.elements.find((element) => element.id === image.id)).toMatchObject({
      src: RESULT_PNG, x: 20, y: 30, width: 200, height: 300,
      characterImagePreset: { poseId: "sitting", expressionId: "happy" }, aiProvenance: EDIT_PROVENANCE,
    });
    expect(plan.elements.find((element) => element.id !== image.id)).toMatchObject({
      src: SOURCE_PNG, hidden: true, locked: true, characterImagePreset: { poseId: "sitting" },
    });
    expect(host.elements).toEqual([image]);
    expect(image.src).toBe(SOURCE_PNG);
    expect(host.patchEl).not.toHaveBeenCalled();
  });

  it("재수정은 최초 원본 백업을 늘리지 않고 기존 생성 출처를 보존한다", () => {
    const image = characterImageFixture({ aiProvenance: { ...EDIT_PROVENANCE, action: "generated" } });
    const host = characterEditHostFixture({ selected: image, elements: [image] });
    const first = planCharacterImageEdit(captureCharacterImageEdit(host, { poseId: "wave" }, 1, 1), host, RESULT, 1, 1);
    if (!first.ok) throw new Error("첫 수정 계획이 거부됐어요.");
    const next = first.elements.find((element) => element.id === image.id);
    if (!next || next.type !== "image") throw new Error("수정한 그림을 찾지 못했어요.");
    const updated = { ...host, elements: first.elements, selected: next };
    const second = planCharacterImageEdit(captureCharacterImageEdit(updated, { expressionId: "sad" }, 1, 1), updated,
      { ...RESULT, dataUrl: SOURCE_PNG }, 1, 1);
    if (!second.ok) throw new Error("두 번째 수정 계획이 거부됐어요.");
    expect(second.backupAdded).toBe(false);
    expect(second.elements).toHaveLength(2);
    expect(second.elements.find((element) => element.id !== image.id)).toMatchObject({ src: SOURCE_PNG });
    expect(second.elements.find((element) => element.id === image.id)).toMatchObject({ aiProvenance: { action: "generated" } });
  });

  it("초기화의 반전 복원도 결과 적용과 함께 이루어지고 백업에는 이전 방향이 남는다", () => {
    const image = characterImageFixture({ flipped: true });
    const host = characterEditHostFixture({ selected: image, elements: [image] });
    const basis = captureCharacterImageEdit(host, { expressionId: "neutral", poseId: "standing", outfitId: "casual-daily" }, 1, 1, true);
    expect(image.flipped).toBe(true);
    const plan = planCharacterImageEdit(basis, host, RESULT, 1, 1);
    if (!plan.ok) throw new Error("초기화 계획이 거부됐어요.");
    expect(plan.elements.find((element) => element.id === image.id)).toMatchObject({ src: RESULT_PNG, flipped: false });
    expect(plan.elements.find((element) => element.id !== image.id)).toMatchObject({ src: SOURCE_PNG, flipped: true });
  });

  it("내보내고 다시 가져온 원고에도 수정 픽셀·선택값·원본 백업이 남는다", () => {
    const host = characterEditHostFixture();
    const plan = planCharacterImageEdit(captureCharacterImageEdit(host, { outfitId: "winter-coat" }, 1, 1), host, RESULT, 1, 1);
    if (!plan.ok) throw new Error("수정 계획이 거부됐어요.");
    const serialized = serializeStudioProjectFile({ version: 2, currentPageId: "page-a", pagesList: [{
      id: "page-a", elements: plan.elements, bg: "#ffffff", bgGrad: null, canvasH: 1080,
    }] });
    const restored = parseStudioProjectFile(JSON.parse(serialized));
    expect(restored.pagesList[0]?.elements).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "character-a", src: RESULT_PNG, characterImagePreset: { outfitId: "winter-coat" } }),
      expect.objectContaining({ src: SOURCE_PNG, hidden: true, locked: true }),
    ]));
  });
});

const staleCases: readonly [string, (host: CharacterImageEditHost) => CharacterImageEditHost][] = [
  ["다른 계정", (host) => ({ ...host, studioAuthUserId: "owner-b" })],
  ["다른 저장 소유자", (host) => ({ ...host, saveIntentScope: { ownerId: "owner-b", documentKey: "draft-a" } })],
  ["다른 작품", (host) => ({ ...host, studioRoute: { ...host.studioRoute, workId: "work-b" } })],
  ["다른 초안", (host) => ({ ...host, saveIntentScope: { ownerId: "owner-a", documentKey: "draft-b" } })],
  ["다른 페이지", (host) => ({ ...host, currentPageId: "page-b", currentPageIdRef: { current: "page-b" } })],
  ["페이지 전환 중", (host) => ({ ...host, currentPageIdRef: { current: "page-b" } })],
  ["같은 ID 문서 재수화", (host) => ({ ...host, studioRevisionProjectGenerationRef: { current: 2 } })],
  ["선택 해제", (host) => ({ ...host, selected: null })],
  ["레이어 삭제", (host) => ({ ...host, elements: [] })],
  ["같은 ID의 원본 교체", (host) => {
    const selected = characterImageFixture({ src: RESULT_PNG });
    return { ...host, selected, elements: [selected] };
  }],
  ["같은 src의 위치 변경", (host) => {
    const selected = characterImageFixture({ x: 21 });
    return { ...host, selected, elements: [selected] };
  }],
  ["검토 잠금", (host) => ({ ...host, activeSurfaceReviewLocked: true })],
  ["페이지 잠금", (host) => ({ ...host, pageEditLocked: true })],
  ["공동 작업 잠금", (host) => ({ ...host, collaborationDocumentLocked: true })],
  ["공동 작업 끊김", (host) => ({ ...host, collaborationDocumentUnavailable: true })],
  ["원고 로딩", (host) => ({ ...host, sourceHydrationPending: true })],
  ["원고 로딩 실패", (host) => ({ ...host, workHydrationFailed: true })],
  ["마스터 편집", (host) => ({ ...host, masterEditMode: true })],
  ["저장 중", (host) => ({ ...host, saving: true })],
];

describe("늦게 도착한 캐릭터 결과 차단", () => {
  it.each(staleCases)("%s 이후 이전 결과를 다른 문서에 적용하지 않는다", (_name, change) => {
    const host = characterEditHostFixture();
    const basis = captureCharacterImageEdit(host, { expressionId: "happy" }, 10, 20);
    expect(isCharacterImageEditCurrent(basis, host, 10, 20)).toBe(true);
    const latest = change(host);
    expect(planCharacterImageEdit(basis, latest, RESULT, 10, 20)).toEqual({ ok: false, reason: "stale" });
    expect(latest.commit).not.toHaveBeenCalled();
  });

  it("동일 계정 재로그인과 AI 연결 변경 세대도 구분한다", () => {
    const host = characterEditHostFixture();
    const basis = captureCharacterImageEdit(host, { expressionId: "happy" }, 10, 20);
    expect(isCharacterImageEditCurrent(basis, host, 11, 20)).toBe(false);
    expect(isCharacterImageEditCurrent(basis, host, 10, 21)).toBe(false);
  });

  it("원본 객체가 제자리에서 변해도 캡처한 src와 비교해 거부한다", () => {
    const image = characterImageFixture();
    const host = characterEditHostFixture({ selected: image, elements: [image] });
    const basis = captureCharacterImageEdit(host, { poseId: "running" }, 1, 1);
    image.src = RESULT_PNG;
    expect(isCharacterImageEditCurrent(basis, host, 1, 1)).toBe(false);
  });

  it("3D 캡처·그룹 잠금·클리핑을 래스터 AI 수정으로 우회하지 않는다", () => {
    const vrm = characterImageFixture({ vrmScene: createDefaultStudioVrmSceneDocument() });
    const grouped = characterImageFixture({ groupId: "locked-group" });
    const clipped = characterImageFixture({ clipBelow: true });
    for (const host of [
      characterEditHostFixture({ selected: vrm, elements: [vrm] }),
      characterEditHostFixture({ selected: grouped, elements: [grouped], groups: [{ id: "locked-group", name: "그룹", locked: true }] }),
      characterEditHostFixture({ selected: clipped, elements: [clipped] }),
    ]) expect(() => captureCharacterImageEdit(host, { poseId: "running" }, 1, 1)).toThrow();
  });
});
