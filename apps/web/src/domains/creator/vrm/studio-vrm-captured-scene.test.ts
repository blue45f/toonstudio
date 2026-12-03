import { describe, expect, it } from "vitest";

import { createStudioVrmCapturedScene, linkStudioVrmCapturedScene } from "./studio-vrm-captured-scene";
import {
  createDefaultStudioVrmSceneDocument, parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument,
  STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES,
} from "./studio-vrm-scene-document";

const original = createDefaultStudioVrmSceneDocument();
const alicia = {
  ...original,
  model: { source: "bundled", id: "alicia", name: "아리시아" },
  render: { ...original.render, width: 768, height: 1024 },
};
const selection = { poseId: "내".repeat(256), expressionId: "폼".repeat(256) };
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

/** 크기를 UTF-8로 계산해 기존 v6 상한 바로 아래에 유효한 소품 데이터를 채운다. */
function nearLimitScene() {
  const keys = Array.from({ length: 124 }, (_, i) => `note-${i}`);
  const sceneWithNotes = (note: string) => ({
    ...alicia, props: Object.fromEntries(keys.map(key => [key, note])),
  });
  const remaining = STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES - bytes(sceneWithNotes(""));
  return sceneWithNotes("가".repeat(Math.floor(remaining / (3 * keys.length))));
}

describe("포저 캡처 문서의 크기와 캐릭터 보존", () => {
  it("선택 ID를 담아도 카메라와 캡처 크기를 유지한다", () => {
    const capture = createStudioVrmCapturedScene(alicia, selection);
    const serialized = serializeStudioVrmSceneDocument(capture);
    if (!serialized) throw new Error("캡처 원고를 직렬화하지 못했습니다.");
    expect(parseStudioVrmSceneDocument(serialized)).toEqual({
      ...alicia, presetSelection: selection,
    });
  });

  it("선택 ID만 예산을 넘으면 기존 v6의 캐릭터와 소품을 빠짐없이 보존한다", () => {
    const raw = nearLimitScene();
    expect(bytes(raw)).toBeLessThanOrEqual(STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES);
    expect(bytes({ ...raw, presetSelection: selection })).toBeGreaterThan(STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES);
    expect(parseStudioVrmSceneDocument(JSON.stringify(raw))).toEqual(raw);
    expect(createStudioVrmCapturedScene(raw, selection)).toEqual(raw);
  });

  it("본문이 손상되거나 자체 예산을 넘으면 기본 캐릭터를 내보내지 않는다", () => {
    const raw = nearLimitScene();
    const oversized = { ...raw, sceneProps: { note: "가".repeat(512) } };
    expect(bytes(oversized)).toBeGreaterThan(STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES);
    for (const value of [oversized, {}, { ...alicia, model: {} }]) {
      expect(createStudioVrmCapturedScene(value, selection)).toBeNull();
    }
  });

  it("정본 캐릭터 링크를 붙일 때도 예산에 맞춰 소품과 링크를 보존한다", () => {
    const near = nearLimitScene();
    const raw = { ...near, props: { ...near.props, "note-0": "" } };
    const room = STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES - bytes(raw);
    raw.props["note-0"] = "가".repeat(Math.floor((room - 300) / 3));
    const selected = createStudioVrmCapturedScene(raw, { poseId: "p".repeat(180) });
    if (!selected?.presetSelection) throw new Error("선택값을 포함한 컷이 필요합니다.");
    const id = "c".repeat(240);
    expect(bytes({ ...selected, characterDocumentId: id })).toBeGreaterThan(STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES);
    expect(linkStudioVrmCapturedScene(selected, id)).toEqual({ ...raw, characterDocumentId: id });
  });
});
