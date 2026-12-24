import { afterEach, describe, expect, it, vi } from "vitest";

import { readStudioBg3dUnappliedDraft, resetStudioBg3dUnappliedDraftsForTests, saveStudioBg3dUnappliedDraft } from "./studio-bg3d-draft-session";
import { resolveStudioBg3dOpening, studioBg3dSceneForCut } from "./studio-bg3d-opening";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as EMPTY, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

import type { FrameEl } from "../studio-element-model";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

afterEach(resetStudioBg3dUnappliedDraftsForTests);

const cut = (width: number, height: number) => ({ x: 60, y: 100, width, height });
const output = (width: number, height: number, scene = EMPTY) => studioBg3dSceneForCut(scene, cut(width, height)).output;

describe("고른 컷에 넣을 3D 장면", () => {
  it("컷의 비율로 열고 나머지 장면은 그대로 둔다", () => {
    const scene = studioBg3dSceneForCut(EMPTY, cut(600, 400));
    expect(scene.output).toEqual({ ...EMPTY.output, exportAspectRatio: 1.5 });
    expect({ ...scene, output: EMPTY.output }).toEqual(EMPTY);
    expect(serializeStudioBg3dSceneDocument(scene)).not.toBeNull();
  });

  it("컷을 고르지 않았으면 그 장면을 그대로 돌려준다", () => {
    expect(studioBg3dSceneForCut(EMPTY, undefined)).toBe(EMPTY);
  });

  it("컷보다 작게 찍어 흐려지지 않을 높이를 고르되, 더 크게 정해 둔 높이는 줄이지 않는다", () => {
    expect([output(600, 400).exportHeight, output(600, 640).exportHeight, output(600, 900).exportHeight, output(700, 1500).exportHeight]).toEqual([640, 640, 1080, 2160]);
    expect(output(600, 400, { ...EMPTY, output: { ...EMPTY.output, exportHeight: 1440 } }).exportHeight).toBe(1440);
  });

  it("비율의 한도보다 길쭉한 컷은 한도의 비율로 열고, 컷을 덮을 만큼 크게 찍는다", () => {
    expect(output(4000, 400)).toMatchObject({ exportAspectRatio: 4, exportHeight: 1080 });
    expect(output(200, 4000)).toMatchObject({ exportAspectRatio: 0.25, exportHeight: 4096 });
  });
});

describe("3D 창을 열 때 정하는 것", () => {
  const frame = (width: number, height: number): FrameEl => ({ id: `${width}`, type: "frame", x: 60, y: 100, width, height, bgColor: "#fff", stroke: "#111", strokeWidth: 4 });
  const SCOPE = "stage";
  const props = (over: Partial<StudioBackground3DProps> = {}): StudioBackground3DProps => ({
    open: true, sharedStageSessionScopeKey: SCOPE, recoveryScope: null, validateRecoveryAccess: async () => true, onClose: vi.fn(), onInsert: vi.fn(), ...over,
  } as StudioBackground3DProps);
  const ratioOf = (opening: ReturnType<typeof resolveStudioBg3dOpening>) => opening.openingScene.output.exportAspectRatio;

  it("고른 컷의 비율로 열고, 열려 있는 동안에는 다른 것을 골라도 처음 컷을 지킨다", () => {
    const first = resolveStudioBg3dOpening(props({ selectedCut: frame(600, 400) }), null);
    expect([ratioOf(first), first.targetCut]).toEqual([1.5, { x: 60, y: 100, width: 600, height: 400 }]);
    expect(resolveStudioBg3dOpening(props({ selectedCut: frame(300, 600) }), first)).toBe(first);
    const closed = resolveStudioBg3dOpening(props({ open: false }), first);
    expect(ratioOf(resolveStudioBg3dOpening(props({ selectedCut: frame(300, 600) }), closed))).toBe(0.5);
    expect(ratioOf(resolveStudioBg3dOpening(props(), closed))).toBeUndefined();
  });

  it("넣지 않고 닫았던 장면을 이어서 만들 때도 지금 고른 컷의 비율로 열고, 보관한 초안은 건드리지 않는다", () => {
    const draft = { ...EMPTY, camera: { ...EMPTY.camera, fovDegrees: 35 }, output: { ...EMPTY.output, exportAspectRatio: 2 } };
    saveStudioBg3dUnappliedDraft(SCOPE, { document: draft, lineArtPreview: false });
    const kept = readStudioBg3dUnappliedDraft(SCOPE);
    const opening = resolveStudioBg3dOpening(props({ selectedCut: frame(600, 400) }), null);
    expect(opening.resolution.restoredDraft).toBe(kept);
    expect(opening.openingScene).toMatchObject({ camera: { fovDegrees: 35 }, output: { exportAspectRatio: 1.5 } });
    expect(kept?.document.output.exportAspectRatio).toBe(2);
    expect(ratioOf(resolveStudioBg3dOpening(props(), null))).toBe(2);
  });

  it("이미 넣은 배경을 고칠 때는 컷을 고르고 있어도 그 장면의 비율을 지킨다", () => {
    for (const over of [{ operation: "update" as const }, { initialScene: EMPTY }, { initialDataUrl: "data:image/png;base64,AA==" }]) {
      expect(resolveStudioBg3dOpening(props({ ...over, selectedCut: frame(600, 400) }), null).targetCut, Object.keys(over)[0]).toBeUndefined();
    }
  });
});
