// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  clearStagedStudioComfyFaceSheet,
  clearStagedStudioComfyLineartGuide,
  originBadgeKo,
  readStagedStudioComfyFaceSheet,
  readStagedStudioComfyLineartGuide,
  stageStudioComfyFaceSheet,
  stageStudioComfyLineartGuide,
  subscribeStudioComfyFaceSheet,
  subscribeStudioComfyLineartGuide,
  type StudioComfyFaceSheetPacket,
  type StudioComfyLineartGuidePacket,
} from "./studio-comfy-lineart-guide-bridge";

const VALID_PNG_DATA_URL = `data:image/png;base64,${LAYERED_TEST_PNG}`;

beforeEach(() => {
  sessionStorage.clear();
  for (const actor of [null, "creator-a", "creator-b"]) {
    clearStagedStudioComfyLineartGuide(actor);
    clearStagedStudioComfyFaceSheet(actor);
  }
});

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("studio-comfy-lineart-guide-bridge (2D·3D 선화 가이드 + 캐릭터 시트 FaceID 직결 브리지)", () => {
  it("2D·3D 가이드 패킷과 캐릭터 정면 FaceID 패킷을 계정별로 격리해 스테이징하고 실시간 구독자에게 전달한다", () => {
    const receivedGuideA: Array<StudioComfyLineartGuidePacket | null> = [];
    const receivedFaceA: Array<StudioComfyFaceSheetPacket | null> = [];
    const receivedFaceB: Array<StudioComfyFaceSheetPacket | null> = [];
    const unsubGuideA = subscribeStudioComfyLineartGuide("creator-a", (p) =>
      receivedGuideA.push(p)
    );
    const unsubFaceA = subscribeStudioComfyFaceSheet("creator-a", (p) =>
      receivedFaceA.push(p)
    );
    const unsubFaceB = subscribeStudioComfyFaceSheet("creator-b", (p) =>
      receivedFaceB.push(p)
    );

    const stagedGuide = stageStudioComfyLineartGuide({
      actorId: "creator-a",
      origin: "2d-layered-canvas",
      labelKo: "1화 원고 · 01 스케치 레이어",
      suggestedFileName: "../스케치 레이어 (첫컷).png",
      dataUrl: VALID_PNG_DATA_URL,
    });

    const stagedFace = stageStudioComfyFaceSheet({
      actorId: "creator-a",
      characterName: "주은",
      view: "front",
      modality: "color",
      dataUrl: VALID_PNG_DATA_URL,
    });

    expect(stagedGuide.width).toBe(2);
    expect(stagedGuide.suggestedFileName).toMatch(
      /^studio_input_[A-Za-z0-9]+\.png$/u
    );
    expect(originBadgeKo(stagedGuide.origin)).toBe("2D 레이어 캔버스");
    expect(originBadgeKo("3d-glb-viewport")).toBe("3D GLB 카메라");
    expect(originBadgeKo("3d-unified-stage")).toBe("3D 통합 스테이지");

    expect(stagedFace.labelKo).toBe("주은 · 정면 채색 시트");
    expect(readStagedStudioComfyFaceSheet("creator-a")?.packetId).toBe(
      stagedFace.packetId
    );
    expect(readStagedStudioComfyFaceSheet("creator-b")).toBeNull();
    expect(receivedGuideA).toHaveLength(1);
    expect(receivedFaceA).toHaveLength(1);
    expect(receivedFaceB).toHaveLength(0);

    clearStagedStudioComfyLineartGuide("creator-a");
    clearStagedStudioComfyFaceSheet("creator-a");
    expect(readStagedStudioComfyLineartGuide("creator-a")).toBeNull();
    expect(readStagedStudioComfyFaceSheet("creator-a")).toBeNull();

    unsubGuideA();
    unsubFaceA();
    unsubFaceB();
  });

  it("위조 데이터 URL과 변조된 sessionStorage 레코드를 거부한다", () => {
    expect(() =>
      stageStudioComfyFaceSheet({
        actorId: "creator-a",
        characterName: "주은",
        dataUrl: `data:image/png;base64,${btoa("not-a-valid-png")}`,
      })
    ).toThrow();

    sessionStorage.setItem(
      "ts_comfy_face_sheet_bridge:creator-a",
      JSON.stringify({
        packetId: "tampered",
        actorScope: "creator-a",
        characterName: "주은",
        view: "front",
        modality: "color",
        labelKo: "변조됨",
        suggestedFileName: "evil.png",
        dataUrl: `data:image/png;base64,${btoa("not-a-valid-png")}`,
        createdAtIso: new Date().toISOString(),
      })
    );
    expect(readStagedStudioComfyFaceSheet("creator-a")).toBeNull();
  });
});
