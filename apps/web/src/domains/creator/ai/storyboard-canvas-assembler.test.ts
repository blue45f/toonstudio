import { describe, expect, it } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import type { StudioAsset } from "../assets/asset-library";
import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import { collectDocumentRightsAssets } from "../export/studio-document-rights-collector";
import type { PageState } from "../project/page-state";
import type { RecurringLocationRecord } from "../reverse-kit/recurring-location-bank-store";
import type { UserPosePresetRecord } from "../reverse-kit/user-pose-preset-store";
import { assembleStoryboardCanvas } from "./storyboard-canvas-assembler";

const SAMPLE_SHA256 = "a".repeat(64);
const SAMPLE_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIAAAUAAeImBZsAAAAASUVORK5CYII=";

function makeBasePage(): PageState {
  return {
    id: "page-1",
    name: "1화 콘티",
    bg: "#ffffff",
    bgGrad: null,
    canvasW: 720,
    canvasH: 1080,
    elements: [
      {
        id: "existing-frame-1",
        type: "frame",
        x: 24,
        y: 24,
        width: 672,
        height: 360,
        name: "기존 1컷",
      },
      {
        id: "existing-bubble-1",
        type: "bubble",
        variant: "speech",
        text: "기존 대사",
        x: 52,
        y: 60,
        width: 300,
        height: 80,
        fill: "#ffffff",
        textFill: "#1a1a1a",
        rotation: 0,
      },
    ],
  };
}

function makeSerialBgMeta(): SerialReverseAssetMetadata {
  const sourceRights = createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T01:00:00.000Z",
    note: "1화 학교 옥상 배경 역추출",
    source: {
      fileName: "ep01-rooftop.png",
      mimeType: "image/png",
      sha256: SAMPLE_SHA256,
      sizeBytes: 2048,
      width: 720,
      height: 400,
    },
  });
  return {
    assetId: "asset-bg-rooftop",
    contentHash: `sha256:${SAMPLE_SHA256}`,
    name: "학교 옥상 배경",
    role: "serial-bg",
    episode: "1화",
    tags: ["옥상", "노을"],
    palette: ["#2c3e50", "#f4a261"],
    sourceRights,
    aiProvenance: {
      action: "edited",
      provider: "on-device",
      model: "slimsam-quant",
      createdAt: "2026-12-28T01:05:00.000Z",
    },
    savedAt: 1_760_000_000_000,
  };
}

function makeLocation(): RecurringLocationRecord {
  return {
    locationId: "school-rooftop",
    nameKo: "학교 옥상",
    appearances: [1, 3, 7],
    appearanceCount: 3,
    basis: "measured",
    bgAssetIds: ["asset-bg-rooftop"],
    paletteHex: ["#2c3e50", "#f4a261"],
    lightingNote: "해 질 녘 역광",
    sourceRightsSummary: "연재 배경 자기 확인 1건",
    verifiedCommercial: false,
    updatedAt: 1_760_000_000_000,
  };
}

function makePosePreset(): UserPosePresetRecord {
  return {
    id: "pose-rooftop-confront",
    name: "옥상 역광 대치",
    note: "어깨 너머 시선 대립",
    cameraLensId: "85mm-portrait",
    cameraFovDeg: 28,
    shotId: "close-up",
    jointSolverId: "full-body-ik",
    posePresetId: "stand-tense",
    bodyPresetId: "hero-slim",
    expressionId: "tense-stare",
    lightingMoodId: "rim-sunset",
    handGripId: "clenched",
    createdAt: 1_760_000_000_000,
  };
}

function makeAsset(): StudioAsset {
  return {
    id: "asset-bg-rooftop",
    name: "학교 옥상 배경",
    dataUrl: SAMPLE_DATA_URL,
    contentHash: `sha256:${SAMPLE_SHA256}`,
    width: 720,
    height: 400,
    createdAt: 1_760_000_000_000,
  };
}

function sequentialIds(prefix = "el"): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

describe("assembleStoryboardCanvas", () => {
  it("기존 basePage를 전혀 변이하지 않고 append 모드로 컷·배경·포즈·말풍선·권리 메타를 조립한다", () => {
    const basePage = makeBasePage();
    const originalSnapshotJson = JSON.stringify(basePage);
    const serialMeta = makeSerialBgMeta();
    const location = makeLocation();
    const pose = makePosePreset();
    const asset = makeAsset();

    const scriptText = [
      "1컷 [학교 옥상]",
      "노을 지는 학교 옥상에서 두 사람이 마주 선다.",
      "서준: 여기 열쇠는 왜 숨긴 거야?",
      "유나: 아직은 말씀드릴 수 없어요.",
      "",
      "2컷 [클로즈업]",
      "옥상 역광 대치 구도로 서준의 시선이 흔들린다.",
      "(짧은 침묵이 흐른다)",
      "서준: 끝까지 확인해 볼 거야.",
    ].join("\n");

    const result = assembleStoryboardCanvas({
      scriptText,
      basePage,
      mode: "append",
      locations: [location],
      posePresets: [pose],
      assets: [asset],
      serialMetadataLookup: (idOrHash) =>
        idOrHash === serialMeta.assetId || idOrHash === serialMeta.contentHash ? serialMeta : null,
      worldviewCharacters: [
        { name: "서준", dominantRegister: "반말" },
        { name: "유나", dominantRegister: "해요체" },
      ],
      idFactory: sequentialIds("sb"),
    });

    // 1) 입력 PageState 무변이 + 되돌리기 스냅샷 깊은 복사 보장
    expect(JSON.stringify(basePage)).toBe(originalSnapshotJson);
    expect(result.previousPageSnapshot).toEqual(basePage);
    expect(result.previousPageSnapshot).not.toBe(basePage);
    expect(result.previousPageSnapshot.elements).not.toBe(basePage.elements);
    expect(result.nextPage).not.toBe(basePage);

    // 2) append 모드: 기존 2개 요소 유지 + 새 프레임이 기존 프레임(y=24+360=384) 아래에 배치
    expect(result.addedFrameCount).toBe(2);
    expect(result.matchedLocationCount).toBe(2);
    expect(result.matchedPoseCount).toBeGreaterThanOrEqual(1);
    expect(result.addedBubbleCount).toBe(4);
    expect(result.rightsTrackedImageCount).toBe(2);

    const preservedFirst = result.nextPage.elements[0];
    expect(preservedFirst?.id).toBe("existing-frame-1");

    const addedFrames = result.nextPage.elements.filter(
      (el) => el.type === "frame" && el.id !== "existing-frame-1",
    );
    expect(addedFrames).toHaveLength(2);
    if (addedFrames[0]!.type === "frame") {
      expect(addedFrames[0]!.y).toBeGreaterThan(24 + 360);
      expect(addedFrames[0]!.bgColor).toBe("#2c3e50");
      expect(addedFrames[0]!.storyBeat?.continuity?.location).toBe("학교 옥상");
    }

    // 3) 매칭 배경 ImageEl: frameClipId + sourceRights + aiProvenance 보존 → Export Rights BOM 자동 감사
    const bgImages = result.nextPage.elements.filter((el) => el.type === "image");
    expect(bgImages).toHaveLength(2);
    const firstBg = bgImages[0]!;
    if (firstBg.type === "image") {
      expect(firstBg.frameClipId).toBe(addedFrames[0]!.id);
      expect(firstBg.src).toBe(SAMPLE_DATA_URL);
      expect(firstBg.sourceRights).toEqual(serialMeta.sourceRights);
      expect(firstBg.aiProvenance).toEqual(serialMeta.aiProvenance);
    }

    const rightsAudit = collectDocumentRightsAssets({ pages: [result.nextPage] });
    expect(rightsAudit.hasRealMetadata).toBe(true);
    expect(rightsAudit.unverifiedCount).toBeGreaterThanOrEqual(1);
    expect(rightsAudit.assets[0]?.selfAttestedOnly).toBe(true);
    expect(rightsAudit.assets[0]?.aiProvenanceSummary).toContain("slimsam-quant");

    // 4) 포즈 가이드 TextEl 확인
    const poseTexts = result.nextPage.elements.filter((el) => el.type === "text");
    expect(poseTexts.length).toBeGreaterThanOrEqual(1);
    const poseText = poseTexts[0]!;
    if (poseText.type === "text") {
      expect(poseText.text).toContain("옥상 역광 대치");
      expect(poseText.text).toContain("28°");
      expect(poseText.text).toContain("rim-sunset");
      expect(poseText.text).toContain("tense-stare");
      expect(poseText.layerRole).toBe("storyboard");
    }

    // 5) 대사 말풍선과 세계관 화자 말투 힌트 확인
    const addedBubbles = result.nextPage.elements.filter(
      (el) => el.type === "bubble" && el.id !== "existing-bubble-1",
    );
    expect(addedBubbles).toHaveLength(4);
    expect(result.cutPreviews[0]?.speakers).toEqual(["서준(반말)", "유나(해요체)"]);
    expect(result.diffLines.some((line) => line.includes("이어 붙이기"))).toBe(true);
    expect(result.diffLines.some((line) => line.includes("권리 BOM"))).toBe(true);
  });

  it("replace 모드는 기존 요소를 교체하면서도 previousPageSnapshot으로 원상 복구를 보장한다", () => {
    const basePage = makeBasePage();
    const result = assembleStoryboardCanvas({
      scriptText: "서준: 여기서 끝내자.\n유나: 잠깐만요, 아직 확인해야 할 게 있어요.",
      basePage,
      mode: "replace",
      sceneCountHint: 2,
      idFactory: sequentialIds("rep"),
    });

    expect(result.previousPageSnapshot.elements).toHaveLength(2);
    expect(result.nextPage.elements.some((el) => el.id === "existing-frame-1")).toBe(false);
    expect(result.addedFrameCount).toBeGreaterThanOrEqual(1);
    expect(result.diffLines[0]).toContain("현재 페이지 컷 교체");
    expect(basePage.elements).toHaveLength(2);
  });

  it("StudioAsset 바이너리 없이 serialMetadataLookup만 있어도 권리 추적 배경 ImageEl을 연결한다", () => {
    const serialMeta = makeSerialBgMeta();
    const result = assembleStoryboardCanvas({
      scriptText: "1컷 [학교 옥상]\n서준: 아무도 없군.",
      basePage: makeBasePage(),
      mode: "replace",
      locations: [makeLocation()],
      serialMetadataLookup: (key) => (key === serialMeta.assetId ? serialMeta : null),
      idFactory: sequentialIds("meta"),
    });

    expect(result.rightsTrackedImageCount).toBe(1);
    const img = result.nextPage.elements.find((el) => el.type === "image");
    expect(img).toBeDefined();
    if (img?.type === "image") {
      expect(img.src.startsWith("data:image/svg+xml")).toBe(true);
      expect(img.sourceRights?.source.sha256).toBe(SAMPLE_SHA256);
    }
  });

  it("순수 산문 텍스트도 buildLocalScenarioScenesPlan을 재사용해 결정적으로 컷을 조립한다", async () => {
    const scenarioCodec = await import("../workspace/scenario-scenes");
    const result = assembleStoryboardCanvas({
      scriptText: "밤늦은 학교 교실에서 주인공이 낡은 열쇠를 발견하고 수상한 발소리를 듣는다.",
      basePage: makeBasePage(),
      mode: "append",
      sceneCountHint: 3,
      scenarioCodec,
      idFactory: sequentialIds("prose"),
    });

    expect(result.addedFrameCount).toBe(3);
    expect(result.addedBubbleCount).toBeGreaterThanOrEqual(3);
    expect(result.cutPreviews).toHaveLength(3);
    expect(result.cutPreviews[0]?.beatType).toBe("setup");
  });
});
