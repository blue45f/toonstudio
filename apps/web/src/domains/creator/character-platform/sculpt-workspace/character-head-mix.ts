import { AVATAR_FORGE_FACE_LIMITS, DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { deriveStudioVrmAvatarForgeFaceScale } from "../../vrm/studio-vrm-avatar-forge-face-controller";
import {
  createDefaultHeadMixerState,
  createZeroPartValues,
  resolveHeadMixerMorphTargets,
  toAvatarForgeSemanticFaceMorphs,
  WEBTOON_HEAD_STYLE_IDS,
  type HeadStyleWeightMap,
} from "./studio-3d-head-mixer";

import type { CharacterCapabilityProfile, CharacterHostSnapshot, CharacterSemanticMorphBundle } from "./character-sculpt-contract";
import type { CharacterHeadMixStep } from "./character-sculpt-ui-contract";

// 원고의 실제 제어 단위만 노출한다. 입술은 위아래를 묶은 볼륨 한 값이다.
export const HEAD_FACE_FIELDS = [
  { id: "headWidth", part: "headWidth", gain: 0.14, region: "skull", label: ["두상 너비", "Head width"] },
  { id: "headHeight", part: "headHeight", gain: 0.12, region: "skull", label: ["두상 높이", "Head height"] },
  { id: "headDepth", part: "headDepth", gain: 0.12, region: "skull", label: ["두상 앞뒤 깊이", "Head depth"] },
  { id: "cheekVolume", part: "cheekFullness", gain: 0.45, region: "cheek", label: ["볼살 볼륨", "Cheek fullness"] },
  { id: "chinLength", part: "chinLength", gain: 0.12, region: "jaw", label: ["턱끝 길이", "Chin length"] },
] as const;

export const HEAD_FEATURE_FIELDS = [
  { id: "eyeSize", region: "eyes", label: ["눈 크기", "Eye size"] },
  { id: "eyeSpacing", region: "eyes", label: ["미간 간격", "Eye spacing"] },
  { id: "eyeTilt", region: "eyes", label: ["눈꼬리 각도", "Eye tilt"] },
  { id: "irisSize", region: "eyes", label: ["홍채 크기", "Iris size"] },
  { id: "noseHeight", region: "nose", label: ["콧대 높이", "Nose height"] },
  { id: "noseWidth", region: "nose", label: ["콧볼 너비", "Nose width"] },
  { id: "mouthWidth", region: "mouth", label: ["입 너비", "Mouth width"] },
  { id: "lipFullness", region: "mouth", label: ["입술 볼륨", "Lip fullness"] },
  { id: "earSize", region: "ear", label: ["귀 크기", "Ear size"] },
] as const;

interface HeadMixChange {
  readonly label: readonly [string, string];
  readonly before: number;
  readonly after: number;
}

/** 혼합은 절대 목표값으로 계산한다. 특징이 없거나 지원하지 않는 부위는 원고의 값을 유지한다. */
export function planCharacterHeadMix(
  weights: HeadStyleWeightMap,
  snapshot: Pick<CharacterHostSnapshot, "forgeFace" | "semanticMorphs">,
  profile: Pick<CharacterCapabilityProfile, "semanticMorphs" | "semanticMorphLimits">,
) {
  // 가중치가 모두 0이면 기본 드라마 스타일도 적용하지 않는다.
  const selected = WEBTOON_HEAD_STYLE_IDS.some(id => Number.isFinite(weights[id]) && weights[id] > 0);
  const resolved = selected ? resolveHeadMixerMorphTargets({ ...createDefaultHeadMixerState(), styleWeights: weights }) : null;
  const semantic: CharacterSemanticMorphBundle = resolved ? toAvatarForgeSemanticFaceMorphs(resolved) : {};
  const baseline = DEFAULT_AVATAR_FORGE_STATE.face;
  const face: Partial<CharacterHostSnapshot["forgeFace"]> = {};
  const morphs: CharacterSemanticMorphBundle = {};
  const changes: HeadMixChange[] = [];
  const centerParts = createZeroPartValues();

  for (const { id, part, gain, label } of HEAD_FACE_FIELDS) {
    const { min, max } = AVATAR_FORGE_FACE_LIMITS[id];
    const before = snapshot.forgeFace[id];
    const offset = resolved?.centerParts[part] ?? 0;
    const after = Math.abs(offset) < 0.0001 ? before
      : Number(Math.min(max, Math.max(min, baseline[id] + offset * gain)).toFixed(3));
    centerParts[part] = (after - baseline[id]) / gain;
    if (before === after) continue;
    face[id] = after;
    changes.push({ label, before, after });
  }
  for (const { id, label } of HEAD_FEATURE_FIELDS) {
    const value = semantic[id];
    if (profile.semanticMorphs[id] == null || value === undefined) continue;
    const limits = profile.semanticMorphLimits?.[id];
    if (limits && (value < limits.minimum || value > limits.maximum)) continue;
    const before = snapshot.semanticMorphs[id] ?? 0;
    const after = Number(value.toFixed(3));
    if (before === after) continue;
    morphs[id] = after;
    changes.push({ label, before, after });
  }
  centerParts.noseBridgeHeight = morphs.noseHeight ?? snapshot.semanticMorphs.noseHeight ?? 0;
  const steps: CharacterHeadMixStep[] = [];
  if (Object.keys(face).length > 0) steps.push({ kind: "forge-face", face });
  if (Object.keys(morphs).length > 0) steps.push({ kind: "semantic-morph", morphs });
  const headScale = deriveStudioVrmAvatarForgeFaceScale({ ...snapshot.forgeFace, ...face });
  return { selected, shape: { centerParts, headScale }, changes, steps };
}
