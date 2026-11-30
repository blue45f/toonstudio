import { describe, expect, it, vi } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { buildStudioVrmGenerateAuthoringSnapshot, createStudioVrmGenerateRecipe } from "./studio-vrm-generate-recipe";
import {
  canRenderStudioVrmThumbnail,
  renderStudioVrmGenerateThumbnail,
  STUDIO_VRM_THUMBNAIL_FOV,
  studioVrmThumbnailFraming,
} from "./studio-vrm-generate-render-thumbnail";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { createStudioVrmProportions, STUDIO_VRM_PROPORTION_PRESETS } from "./studio-vrm-proportion-core";

type Vec = readonly [number, number, number];

/** 썸네일이 재는 값: 모델 맨 위, 머리 본·눈 높이, 머리 본의 x·z. */
function measure(state: AvatarForgeState) {
  const mesh = buildStudioVrmHumanoidMesh(state);
  let top = Number.NEGATIVE_INFINITY;
  for (const part of mesh.parts) {
    for (const primitive of part.primitives) {
      for (let index = 1; index < primitive.positions.length; index += 3) top = Math.max(top, primitive.positions[index]!);
    }
  }
  const snapshot = buildStudioVrmGenerateAuthoringSnapshot(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }));
  const head = mesh.rig.worldRest.head;
  const offset = snapshot.lookAt?.offsetFromHeadBone ?? [0, 0, 0];
  return { top, headY: head[1], eyeY: head[1] + offset[1], head };
}

/** 카메라에서 본 점의 세로 각(°, 위가 +). */
function verticalAngle(position: Vec, target: Vec, point: Vec): number {
  const forward = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
  const length = Math.hypot(forward[0]!, forward[1]!, forward[2]!);
  const f = forward.map((value) => value / length);
  // 화면 위 방향 = 월드 위를 시선에 수직으로 만든 것.
  const dot = f[1]!;
  const up = [-dot * f[0]!, 1 - dot * f[1]!, -dot * f[2]!];
  const upLength = Math.hypot(up[0]!, up[1]!, up[2]!);
  const u = up.map((value) => value / upLength);
  const rel = [point[0] - position[0], point[1] - position[1], point[2] - position[2]];
  const along = rel[0]! * f[0]! + rel[1]! * f[1]! + rel[2]! * f[2]!;
  const above = rel[0]! * u[0]! + rel[1]! * u[1]! + rel[2]! * u[2]!;
  return (Math.atan2(above, along) * 180) / Math.PI;
}

describe("generated VRM thumbnail: framing", () => {
  const bodies: readonly (readonly [string, Record<string, unknown>])[] = [
    ["neutral", {}],
    ...STUDIO_VRM_PROPORTION_PRESETS.map((preset) => [preset.id, { ...createStudioVrmProportions(preset.id) }] as const),
    ["overallHeight 0.55", { overallHeight: 0.55 }],
    ["overallHeight 1.6", { overallHeight: 1.6 }],
  ];

  it("keeps the whole head with a margin on top and the chest at the bottom for every style and body", () => {
    for (const preset of AVATAR_FORGE_PRESETS) {
      for (const [label, patch] of bodies) {
        const base = createAvatarForgeState(preset.id);
        const state = sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
        const { top, headY, eyeY, head } = measure(state);
        const framing = studioVrmThumbnailFraming({ top, headY, eyeY, centerX: head[0], centerZ: head[2] });
        const where = `${preset.id} ${label}`;
        const half = STUDIO_VRM_THUMBNAIL_FOV / 2;
        // 카메라는 +Z 에서 −Z 를 보고, 눈높이 이상에서 내려다본다.
        expect(framing.position[2], where).toBeGreaterThan(framing.target[2]);
        expect(framing.position[1], where).toBeGreaterThanOrEqual(framing.target[1]);
        expect(framing.fov).toBe(STUDIO_VRM_THUMBNAIL_FOV);
        const headHeight = top - headY;
        const topAngle = verticalAngle(framing.position, framing.target, [head[0], top, head[2]]);
        const chestAngle = verticalAngle(framing.position, framing.target, [head[0], headY - headHeight, head[2]]);
        const eyeAngle = verticalAngle(framing.position, framing.target, [head[0], eyeY, head[2]]);
        // 머리 맨 위는 화면 안이고 위 가장자리에 붙지 않는다. 가슴 위쪽(머리 본 아래 머리 높이만큼)도 화면 안이다.
        expect(topAngle, where).toBeLessThan(half);
        expect(topAngle, where).toBeGreaterThan(half * 0.75);
        expect(chestAngle, where).toBeGreaterThan(-half);
        // 눈은 화면 위쪽 절반에 있다.
        expect(eyeAngle, where).toBeGreaterThan(0);
        expect(framing.near).toBeGreaterThan(0);
        expect(framing.far).toBeGreaterThan(Math.hypot(framing.position[2] - framing.target[2], framing.position[1] - framing.target[1]));
      }
    }
  });
});

describe("generated VRM thumbnail: environment", () => {
  it("returns null without touching the model when WebGL is not available", async () => {
    expect(canRenderStudioVrmThumbnail()).toBe(false);
    const source = vi.fn(() => new Uint8Array(0));
    await expect(renderStudioVrmGenerateThumbnail(source)).resolves.toBeNull();
    expect(source).not.toHaveBeenCalled();
  });
});
