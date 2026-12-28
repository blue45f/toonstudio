import type { Object3D } from "three";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { collectStudioBg3dThreeMorphTargets } from "./studio-background-3d-rig";
import { normalizeStudioBg3dMorphLayer, type StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";
import { resolveStageFaceSupport } from "./studio-stage-character-controls";
import { isStageFaceLayer, STAGE_FACE_CHANNELS, STAGE_HERO_FACE_TARGET_COUNT } from "./studio-stage-face-binding";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { stageRecastActor, type StageRecast } from "./studio-stage-recast-target";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";
import type { StageMorphTargetLike } from "./studio-unified-stage-inspector-types";

type Morph = StudioBg3dMorphLayer;
type Channel = typeof STAGE_FACE_CHANNELS[number];
type SourceExpression =
  | { kind: "blocked"; reason: "unverified" | "surprised" | "manual" | "detail"; resetKeys?: ReadonlySet<string> }
  | { kind: "preset"; id: "joy" | "sorrow" | "angry"; needsBrows: boolean; resetKeys: ReadonlySet<string> }
  | { kind: "features"; values: ReadonlyMap<Channel, number>; needsBrows: boolean; resetKeys: ReadonlySet<string> };

// 기본 인물에서는 머리와 입에 입꼬리가, 머리·속눈썹·양쪽 눈썹에 눈썹 변위가 각각 들어 있다.
// 같은 이름의 타깃이 일부 빠지면 한 메시만 수정한 값을 전체 부위의 값으로 오인할 수 있다.
const copies = new Map<Channel, number>([
  ["facs:mouthSmile", 2], ["facs:mouthFrown", 2], ["facs:browInnerUp", 4], ["facs:browDown", 4],
]);
const presetSizes = { joy: 10, angry: 11, sorrow: 10, surprised: 14 };

/** 검증된 기본 인물의 선택기와 반입 경계에서 같은 원고를 판독한다. 꺼진 레이어의 값도 대조한다. */
export function readStageHeroExpression(morph: Morph, targets: readonly StageMorphTargetLike[]): SourceExpression {
  const invalid: SourceExpression = { kind: "blocked", reason: "unverified" };
  if (targets.length !== STAGE_HERO_FACE_TARGET_COUNT || !Array.isArray(morph.targets) || morph.targets.length > targets.length
    || !jsonStructuresEqual(normalizeStudioBg3dMorphLayer(morph), morph)) return invalid;
  const available = new Set(targets.map(target => target.key));
  if (available.size !== targets.length || morph.targets.some(item => !available.has(item.targetKey))) return invalid;
  const support = resolveStageFaceSupport(targets);
  const saved = new Map(morph.targets.map(item => [item.targetKey, item.weightOffset]));
  const resetKeys = support.keys;
  for (const { preset: { id }, weights } of support.presets) {
    if (id !== "joy" && id !== "angry" && id !== "sorrow" && id !== "surprised") continue;
    if (weights.length !== presetSizes[id]) return invalid;
    if (saved.size !== weights.length || !weights.every(({ key, weight }) => saved.get(key) === weight)) continue;
    if (id === "surprised") return { kind: "blocked", reason: "surprised", resetKeys };
    return { kind: "preset", id, needsBrows: id === "angry", resetKeys };
  }
  if (morph.targets.some(item => !resetKeys.has(item.targetKey))) return { kind: "blocked", reason: "detail" };
  const manual: SourceExpression = { kind: "blocked", reason: "manual", resetKeys };
  const values = new Map<Channel, number>();
  const browKeys = new Set<string>();
  let matched = 0;
  for (const [channel, count] of copies) {
    const keys = targets.filter(target => target.name === channel).map(target => target.key);
    if (keys.length !== count) return invalid;
    if (!keys.some(key => saved.has(key))) continue;
    const value = saved.get(keys[0]);
    if (value === undefined || value < 0 || !keys.every(key => saved.get(key) === value)) return manual;
    if (channel === "facs:browInnerUp" || channel === "facs:browDown") {
      for (const key of keys) browKeys.add(key);
    }
    values.set(channel, value);
    matched += keys.length;
  }
  // 반대 방향의 값을 서로 빼면 조절하기 전의 두 값을 잃는다.
  if (matched !== saved.size || (values.has("facs:mouthSmile") && values.has("facs:mouthFrown"))
    || (values.has("facs:browInnerUp") && values.has("facs:browDown"))) return manual;
  return { kind: "features", values, needsBrows: browKeys.size > 0, resetKeys: browKeys };
}

/** 정점 수와 메시 순번은 같은 배역의 휴대폰용과 데스크톱용 원본에서도 각각 확인한다. */
function stageExpressionTargets(hash: string, root?: Object3D) {
  const fit = stageFaceMeasurements(hash);
  if (!fit) return null;
  const channels = STAGE_FACE_CHANNELS.slice(0, fit.hasBrows ? 4 : 2);
  const targets = channels.map((name, i) => ({ key: "mesh-0:target-" + i, name }));
  if (root) {
    const bound = collectStudioBg3dThreeMorphTargets(root);
    if (root.parent || findStageWebtoonSkin(root)?.body.geometry.getAttribute("position")?.count !== fit.vertices
      || bound.length !== targets.length
      || bound.some((item, i) => item.key !== targets[i].key || item.name !== targets[i].name)) return null;
  }
  return { targets, hasBrows: fit.hasBrows };
}

/** 예산 산정 때는 대상 해시를 확인하고 교체 직전에는 실제로 바인딩된 얼굴까지 다시 확인한다. */
export function transferStageRecastExpression(
  morph: Morph, from: Object3D | undefined, { sourceHash, targetHash }: StageRecast, to?: Object3D,
): Morph | null {
  const actor = stageRecastActor(sourceHash);
  const target = stageExpressionTargets(targetHash, to);
  if (!actor || !target || !from || from.parent || !Array.isArray(morph.targets)) return null;
  const { targets } = target;
  if (actor.kind !== "vrm-character") {
    // 정밀 편집의 ‘전체 모프 초기화’는 빈 레이어도 남긴다. 활성과 강도는 다음 교체에서도 유지한다.
    if (!stageExpressionTargets(sourceHash, from) || morph.targets.length > STAGE_FACE_CHANNELS.length
      || !jsonStructuresEqual(normalizeStudioBg3dMorphLayer(morph), morph)) return null;
    if (!morph.targets.length) return morph;
    if (!isStageFaceLayer(from, morph) || (to && !isStageFaceLayer(to, morph))
      || morph.targets.some(item => !targets.some(target => target.key === item.targetKey))) return null;
    return morph;
  }
  const face = readStageHeroExpression(morph, collectStudioBg3dThreeMorphTargets(from));
  if (face.kind === "blocked" || (face.needsBrows && !target.hasBrows)) return null;
  const weights = face.kind === "preset"
    ? resolveStageFaceSupport(targets, targetHash).presets.find(item => item.preset.id === face.id)?.weights
    : targets.flatMap(({ key, name }) => {
      const weight = face.values.get(name);
      return weight === undefined ? [] : [{ key, weight }];
    });
  if (!weights || (!weights.length && morph.targets.length)) return null;
  const result = { ...morph, targets: weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight })) };
  return to && weights.length > 0 && !isStageFaceLayer(to, result) ? null : result;
}
