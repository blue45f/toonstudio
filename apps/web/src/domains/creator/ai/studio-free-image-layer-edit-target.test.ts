import { describe, expect, it } from "vitest";

import { studioBundleCreditFixture } from "../catalog/studio-bundle-source-credit.test-fixture";
import { createColorizeMaskState } from "../studio-colorize-mask";
import {
  STUDIO_UPLOAD_DESKTOP_MAX_DECODED_PIXELS,
  STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS,
} from "../studio-upload-image-safety";

import {
  inspectStudioFreeLayerEditLauncherTarget,
  inspectStudioFreeLayerEditTarget,
  STUDIO_FREE_LAYER_EDIT_MAX_PIXELS,
  STUDIO_FREE_LAYER_EDIT_TARGET_COPY,
  studioFreeLayerEditBackupRequired,
  studioFreeLayerEditPixelLimit,
  type StudioFreeLayerEditTargetContext,
} from "./studio-free-image-layer-edit-target";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";
import type { StudioLivingInkDocumentReceipt } from "../studio-living-ink-document";

type ImageLayer = Extract<El, { type: "image" }>;

const BASE: ImageLayer = {
  id: "layer-1",
  type: "image",
  src: "data:image/png;base64,iVBORw0KGgo=",
  x: 40,
  y: 60,
  width: 400,
  height: 300,
  rotation: 0,
};

const image = (overrides: Partial<ImageLayer> = {}): ImageLayer => ({ ...BASE, ...overrides });
const context = (overrides: Partial<StudioFreeLayerEditTargetContext> = {}): StudioFreeLayerEditTargetContext => ({
  mode: "remove",
  masterEditMode: false,
  groups: [],
  reviewLocked: false,
  collaborationLocked: false,
  keepBackup: true,
  ...overrides,
});

describe("그림 레이어 AI 편집 대상 검사", () => {
  it("평범한 그림은 세 작업 모두 통과하고, 회전·반전·불투명도·필터는 막지 않는다", () => {
    for (const mode of ["remove", "fill", "expand"] as const) {
      expect(inspectStudioFreeLayerEditTarget(image(), context({ mode }))).toBeNull();
      expect(inspectStudioFreeLayerEditTarget(image({ rotation: 37, flipped: true, flippedY: true, opacity: 0.4, blur: 3 }), context({ mode }))).toBeNull();
    }
  });

  it("마스터 편집 중이면 무엇보다 먼저 알리고, 그림이 아니면 notImage다", () => {
    const text: El = { id: "t", type: "text", text: "대사", x: 0, y: 0, width: 10, fontSize: 12, fill: "#000000", rotation: 0 };
    expect(inspectStudioFreeLayerEditTarget(image({ hidden: true }), context({ masterEditMode: true }))).toBe("masterEdit");
    expect(inspectStudioFreeLayerEditTarget(null, context())).toBe("notImage");
    expect(inspectStudioFreeLayerEditTarget(text, context())).toBe("notImage");
  });

  it("숨김·잠금(그룹 포함)·검토 잠금·공동 작업 잠금을 이 순서로 거절한다", () => {
    const groups: LayerGroup[] = [{ id: "g-hidden", name: "숨김", hidden: true }, { id: "g-locked", name: "잠금", locked: true }];
    expect(inspectStudioFreeLayerEditTarget(image({ hidden: true, locked: true }), context())).toBe("hidden");
    expect(inspectStudioFreeLayerEditTarget(image({ groupId: "g-hidden" }), context({ groups }))).toBe("hidden");
    expect(inspectStudioFreeLayerEditTarget(image({ groupId: "g-locked" }), context({ groups, reviewLocked: true }))).toBe("locked");
    expect(inspectStudioFreeLayerEditTarget(image(), context({ reviewLocked: true, collaborationLocked: true }))).toBe("reviewLocked");
    expect(inspectStudioFreeLayerEditTarget(image(), context({ collaborationLocked: true }))).toBe("collabLocked");
  });

  it("조정 레이어·움직이는 그림·3D 캡처를 거절한다", () => {
    expect(inspectStudioFreeLayerEditTarget(image({ adjustmentLayer: { version: 1, scope: "composite-below" } }), context())).toBe("adjustment");
    expect(inspectStudioFreeLayerEditTarget(image({ frames: [{ id: "f1", src: BASE.src }] }), context())).toBe("animated");
    expect(inspectStudioFreeLayerEditTarget(image({ src: "data:image/gif;base64,R0lGODlh" }), context())).toBe("animated");
    expect(inspectStudioFreeLayerEditTarget(image({ bg3dLtBundleId: "lt-1" }), context())).toBe("capture3d");
  });

  it("리빙 잉크·Hokusai 획 레이어는 영수증과 픽셀이 묶여 있어 모든 작업에서 거절한다", () => {
    const livingInk = image({ livingInkReceipt: { version: 1 } as unknown as StudioLivingInkDocumentReceipt });
    const hokusai = image({ hokusaiLiveReceipt: { canonical: { pngHash: "h" } } as unknown as ImageLayer["hokusaiLiveReceipt"] });
    for (const mode of ["remove", "fill", "expand"] as const) {
      expect(inspectStudioFreeLayerEditTarget(livingInk, context({ mode }))).toBe("livingInk");
      expect(inspectStudioFreeLayerEditTarget(hokusai, context({ mode }))).toBe("hokusai");
    }
    expect(STUDIO_FREE_LAYER_EDIT_TARGET_COPY.livingInk[1]).toContain("리빙 잉크");
    expect(STUDIO_FREE_LAYER_EDIT_TARGET_COPY.hokusai[1]).toContain("Hokusai");
  });

  it("실행 버튼 검사는 지우기 기준·백업 없이 같은 순서로 본다(백업 때문에 막히는 클리핑은 통과)", () => {
    const state = { masterEditMode: false, groups: [], reviewLocked: false, collaborationLocked: false };
    expect(inspectStudioFreeLayerEditLauncherTarget(image({ clipBelow: true }), state)).toBeNull();
    expect(inspectStudioFreeLayerEditLauncherTarget(image({ maskSrc: "data:image/png;base64,AAAA" }), state)).toBeNull();
    expect(inspectStudioFreeLayerEditLauncherTarget(image({ hidden: true }), state)).toBe("hidden");
    expect(inspectStudioFreeLayerEditLauncherTarget(image(), { ...state, collaborationLocked: true })).toBe("collabLocked");
    expect(inspectStudioFreeLayerEditLauncherTarget(image(), { ...state, masterEditMode: true })).toBe("masterEdit");
  });

  it("팀 에셋 원본과 연결된 3D 원본은 각자의 사유로 거절한다", () => {
    expect(inspectStudioFreeLayerEditTarget(image({ src: "work-asset://image/layer-1" }), context())).toBe("teamAsset");
    expect(inspectStudioFreeLayerEditTarget(image({ src: "bg3d-lt-artifact:bundle/line" }), context())).toBe("linked3d");
    expect(inspectStudioFreeLayerEditTarget(image({ src: "studio-opfs-cas:sha256:" + "b".repeat(64) }), context())).toBe("linked3d");
  });

  it("아래로 클리핑한 그림은 백업을 남길 때만 거절하고, 번들 크레딧이 있으면 백업을 꺼도 거절한다", () => {
    const clipped = image({ clipBelow: true });
    expect(inspectStudioFreeLayerEditTarget(clipped, context({ keepBackup: true }))).toBe("clipped");
    expect(inspectStudioFreeLayerEditTarget(clipped, context({ keepBackup: false }))).toBeNull();
    const credited = image({ clipBelow: true, bundleSourceCredit: studioBundleCreditFixture() });
    expect(studioFreeLayerEditBackupRequired(credited)).toBe(true);
    expect(studioFreeLayerEditBackupRequired(image())).toBe(false);
    expect(inspectStudioFreeLayerEditTarget(credited, context({ keepBackup: false }))).toBe("clipped");
  });

  it("마스크·기울이기는 넓히기에서만 거절한다(꺼 둔 레이어 마스크도 크기가 바뀌면 어긋난다)", () => {
    const masks: Partial<ImageLayer>[] = [
      { maskSrc: "data:image/png;base64,AAAA", maskEnabled: false },
      { filterMaskSrc: "data:image/png;base64,AAAA" },
      { colorizeMask: createColorizeMaskState() },
    ];
    for (const mask of masks) {
      expect(inspectStudioFreeLayerEditTarget(image(mask), context({ mode: "expand" }))).toBe("masked");
      expect(inspectStudioFreeLayerEditTarget(image(mask), context({ mode: "fill" }))).toBeNull();
    }
    expect(inspectStudioFreeLayerEditTarget(image({ skewX: 8 }), context({ mode: "expand" }))).toBe("skewed");
    expect(inspectStudioFreeLayerEditTarget(image({ skewY: -2 }), context({ mode: "remove" }))).toBeNull();
  });

  it("src·크기가 없거나 자연 크기가 상한을 넘으면 알린다", () => {
    expect(inspectStudioFreeLayerEditTarget(image({ src: " " }), context())).toBe("unreadable");
    expect(inspectStudioFreeLayerEditTarget(image({ width: 0 }), context())).toBe("unreadable");
    expect(inspectStudioFreeLayerEditTarget(image(), context({ natural: { width: 0, height: 10 } }))).toBe("unreadable");
    expect(inspectStudioFreeLayerEditTarget(image(), context({ natural: { width: 4096, height: 4096 } }))).toBeNull();
    expect(inspectStudioFreeLayerEditTarget(image(), context({ natural: { width: 4096, height: 4097 } }))).toBe("tooLarge");
    expect(inspectStudioFreeLayerEditTarget(image(), context({ natural: { width: 3000, height: 3000 }, pixelLimit: STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS })))
      .toBe("tooLarge");
  });

  it("픽셀 상한은 엔진 상한(4096²)과 이 기기의 디코드 상한 중 작은 값이다", () => {
    expect(studioFreeLayerEditPixelLimit(STUDIO_UPLOAD_DESKTOP_MAX_DECODED_PIXELS)).toBe(STUDIO_FREE_LAYER_EDIT_MAX_PIXELS);
    expect(studioFreeLayerEditPixelLimit(STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS)).toBe(8_388_608);
    expect(studioFreeLayerEditPixelLimit(Number.NaN)).toBe(STUDIO_FREE_LAYER_EDIT_MAX_PIXELS);
  });

  it("거절 사유마다 키와 한국어 문구가 있고, 크기 사유만 자리표시를 쓴다", () => {
    for (const [code, [key, ko]] of Object.entries(STUDIO_FREE_LAYER_EDIT_TARGET_COPY)) {
      expect(key).toBe(`studio.freeImageLayerEdit.error.${code}`);
      expect(ko.trim()).not.toBe("");
      expect(/\{[a-z]+\}/u.test(ko), code).toBe(code === "tooLarge");
    }
  });
});
