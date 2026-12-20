// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { deriveStudioVrmAvatarForgeFaceScale } from "../../vrm/studio-vrm-avatar-forge-face-controller";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { planCharacterHeadMix } from "./character-head-mix";
import { LoomisHeadDiagram, Studio3dHeadMixerPanel } from "./Studio3dHeadMixerPanel";
import {
  HEAD_PART_SLIDER_SPECS,
  WEBTOON_HEAD_STYLE_IDS,
  buildLoomisHeadGuide3D,
  createDefaultHeadMixerState,
  createZeroHeadStyleWeights,
  normalizeHeadStyleWeights,
  projectLoomisGuideTo2D,
  resolveHeadMixerMorphTargets,
  setSingleHeadStylePreset,
  toAvatarForgeSemanticFaceMorphs,
  toggleHeadSymmetryMode,
  updateHeadPartSlider,
  updateHeadStyleWeight,
} from "./studio-3d-head-mixer";

afterEach(() => {
  cleanup();
});

describe("원고 두상 비율", () => {
  const original = {
    forgeFace: { headWidth: 1.1, headHeight: 0.95, headDepth: 1.12, cheekVolume: 0.68, chinLength: 1.05 },
    semanticMorphs: { eyeSize: 0.21, eyeTilt: 0.2, irisSize: 0.14, lipFullness: -0.45 },
  };
  const profile = {
    semanticMorphs: {
      ...EMPTY_CHARACTER_CAPABILITY_PROFILE.semanticMorphs, eyeSize: "native-morph",
      eyeTilt: "native-morph", irisSize: "native-morph", lipFullness: "adaptive-mesh",
    },
    semanticMorphLimits: { eyeSize: { minimum: 0, maximum: 1 }, eyeTilt: { minimum: -1, maximum: 0 } },
  } as const;

  it("스타일을 고르기 전에는 원고의 실제 머리 배율을 참고도에 반영한다", () => {
    const plan = planCharacterHeadMix(createZeroHeadStyleWeights(), original, profile);
    expect(plan.selected).toBe(false);
    expect(plan.steps).toEqual([]);
    const [x, y, z] = deriveStudioVrmAvatarForgeFaceScale(original.forgeFace);
    expect(buildLoomisHeadGuide3D(plan.shape).radiiM).toEqual([0.086 * x, 0.108 * y, 0.098 * z]);
  });

  it("9종 단독과 두 스타일 조합은 재적용해도 누적되지 않고 지원하지 않는 방향은 보존한다", () => {
    for (const first of WEBTOON_HEAD_STYLE_IDS) {
      for (const second of WEBTOON_HEAD_STYLE_IDS) {
        const weights = { ...createZeroHeadStyleWeights(), [first]: 1, [second]: 0.45 };
        const plan = planCharacterHeadMix(weights, original, profile);
        const applied = { forgeFace: { ...original.forgeFace }, semanticMorphs: { ...original.semanticMorphs } };
        for (const step of plan.steps) {
          if (step.kind === "forge-face") Object.assign(applied.forgeFace, step.face);
          else {
            expect(step.morphs.eyeSize ?? 0).toBeGreaterThanOrEqual(0);
            expect(step.morphs.eyeTilt ?? 0).toBeLessThanOrEqual(0);
            expect(step.morphs.noseHeight).toBeUndefined();
            Object.assign(applied.semanticMorphs, step.morphs);
          }
        }
        const repeat = planCharacterHeadMix(weights, applied, profile);
        expect(repeat.steps).toEqual([]);
        expect(repeat.shape).toEqual(plan.shape);
      }
    }
  });

  it("가장 넓고 긴 두상도 세 시점의 참고도 안에 들어온다", () => {
    const { shape } = planCharacterHeadMix(createZeroHeadStyleWeights(), {
      ...original, forgeFace: { headWidth: 1.18, headHeight: 1.16, headDepth: 1.14, cheekVolume: 1, chinLength: 1.14 },
    }, profile);
    render(<LoomisHeadDiagram {...shape} />);
    for (const name of ["왼쪽", "정면", "오른쪽"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      const lines = screen.getByRole("img").querySelectorAll("polyline");
      expect(lines.length).toBeGreaterThan(5);
      for (const line of lines) {
        const coords = (line.getAttribute("points") ?? "").split(/[ ,]/u).map(Number);
        expect(coords.every(value => value > 0 && value < 160)).toBe(true);
      }
    }
  });
});

describe("studio-3d-head-mixer", () => {
  it("provides 9 webtoon head styles and 30+ independent part sliders with normalized blending", () => {
    expect(WEBTOON_HEAD_STYLE_IDS).toHaveLength(9);
    expect(HEAD_PART_SLIDER_SPECS.length).toBeGreaterThanOrEqual(30);

    const normalized = normalizeHeadStyleWeights({
      "rofan-noble": 0.6,
      "chibi-sd": 0.6,
    });
    expect(normalized["rofan-noble"]).toBeCloseTo(0.5, 6);
    expect(normalized["chibi-sd"]).toBeCloseTo(0.5, 6);
    const total = WEBTOON_HEAD_STYLE_IDS.reduce((sum, id) => sum + normalized[id], 0);
    expect(total).toBeCloseTo(1, 6);

    const mixedState = updateHeadStyleWeight(
      setSingleHeadStylePreset(createDefaultHeadMixerState(), "rofan-noble"),
      "chibi-sd",
      1,
    );
    const resolved = resolveHeadMixerMorphTargets(mixedState);
    // rofan-noble eyeSize(0.35)와 chibi-sd eyeSize(0.85)의 50:50 평균은 0.60
    expect(resolved.blendedBaseParts.eyeSize).toBeCloseTo(0.6, 5);
    const bridge = toAvatarForgeSemanticFaceMorphs(resolved);
    expect(bridge.eyeSize).toBeCloseTo(0.6, 5);
  });

  it("supports symmetric and independent asymmetric left/right morph targets", () => {
    let state = createDefaultHeadMixerState("modern-drama");
    state = toggleHeadSymmetryMode(state, "asymmetric");
    state = updateHeadPartSlider(state, "eyeTilt", 0.4, "left");
    state = updateHeadPartSlider(state, "eyeTilt", -0.25, "right");

    const resolved = resolveHeadMixerMorphTargets(state);
    expect(resolved.leftParts.eyeTilt).toBeCloseTo(0.4, 5);
    expect(resolved.rightParts.eyeTilt).toBeCloseTo(-0.25, 5);
    expect(resolved.morphTargetWeights.head_eyeTilt_L).toBeCloseTo(0.4, 5);
    expect(resolved.morphTargetWeights.head_eyeTilt_R).toBeCloseTo(-0.25, 5);

    const backToSymmetric = resolveHeadMixerMorphTargets(toggleHeadSymmetryMode(state, "symmetric"));
    expect(backToSymmetric.leftParts.eyeTilt).toBeCloseTo(backToSymmetric.rightParts.eyeTilt, 6);
    expect(backToSymmetric.morphTargetWeights.head_eyeTilt).toBeDefined();
  });

  it("builds 3D Loomis skull/temple/third-plane guides and projects them cleanly to 2D", () => {
    const resolved = resolveHeadMixerMorphTargets(createDefaultHeadMixerState("rofan-noble"));
    const guide = buildLoomisHeadGuide3D(resolved, 16);

    expect(guide.thirdPlanesY.hairlineY).toBeGreaterThan(guide.thirdPlanesY.browY);
    expect(guide.thirdPlanesY.browY).toBeGreaterThan(guide.thirdPlanesY.noseBaseY);
    expect(guide.thirdPlanesY.noseBaseY).toBeGreaterThan(guide.thirdPlanesY.chinY);
    expect(guide.facialCenterline.length).toBeGreaterThanOrEqual(6);
    expect(guide.leftTempleOval.length).toBe(17);
    expect(guide.rightTempleOval.length).toBe(17);

    // 단위 행렬(orthographic NDC)로 투영 시 뷰포트 중앙에 배치되어야 한다.
    const identity4x4 = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const projected = projectLoomisGuideTo2D(guide, identity4x4, { width: 1000, height: 1000 });
    expect(projected.facialCenterline[0][0]).toBeCloseTo(500, 3);
    expect(projected.facialCenterline[0][1]).toBeLessThan(projected.facialCenterline.at(-1)![1]);
  });

  it("renders Studio3dHeadMixerPanel with 9 presets, symmetry switch, and region tabs", () => {
    const onChange = vi.fn();
    render(
      <Studio3dHeadMixerPanel
        state={createDefaultHeadMixerState("modern-drama")}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("button", { name: /로판 귀족/u })).toBeTruthy();
    expect(screen.getByRole("button", { name: /SD 미니/u })).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: /좌우 비대칭 편집/u }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ symmetryMode: "asymmetric" }));

    fireEvent.click(screen.getByRole("tab", { name: "턱" }));
    expect(screen.getByLabelText("턱끝 길이")).toBeTruthy();
  });
});
