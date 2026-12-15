import {
  VROID_VRM1_EXPRESSION_PRESETS,
  type VroidArkitVisemeName,
  type VroidVrm1ExpressionName,
} from "../../vrm/studio-vroid-atelier-presets";

// 구형 모델이 원래 이름을 노출할 때만 별칭을 쓴다. 원고에는 모델에 실제로 있는 키를 기록한다.
const LEGACY_NAMES: Partial<Record<VroidVrm1ExpressionName, string>> = {
  happy: "joy", sad: "sorrow", relaxed: "fun", blinkLeft: "blink_l", blinkRight: "blink_r",
  aa: "a", ih: "i", ou: "u", ee: "e", oh: "o",
};
const VISEMES: readonly VroidArkitVisemeName[] = ["aa", "ih", "ou", "ee", "oh"];
const EMOTIONS = VROID_VRM1_EXPRESSION_PRESETS.filter(spec => spec.group === "emotion" && spec.name !== "neutral");
const PRESET_WEIGHT = 0.85;

/** 선택 표시와 다음 클릭을 같은 가중치에서 계산한다. 눈·감정·입 모양·시선은 서로 바꾸지 않는다. */
export function characterExpressionControls(
  names: readonly string[] = [], current: Readonly<Record<string, number>> = {}, allowLegacyNames = true,
) {
  const keys = new Map<VroidVrm1ExpressionName, string>();
  const weights: Partial<Record<VroidVrm1ExpressionName, number>> = {};
  const legacy = allowLegacyNames ? new Map(names.map(name => [name.toLowerCase(), name] as const)) : null;
  for (const { name } of VROID_VRM1_EXPRESSION_PRESETS) {
    const alias = LEGACY_NAMES[name];
    const key = names.includes(name) ? name : legacy?.get(name.toLowerCase()) ?? (alias && legacy?.get(alias));
    if (!key) continue;
    keys.set(name, key);
    const value = current[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) weights[name] = value;
  }
  const neutral = !EMOTIONS.some(({ name }) => weights[name]);
  const supported = (name: VroidVrm1ExpressionName) => keys.has(name)
    || (name === "neutral" && EMOTIONS.some(spec => keys.has(spec.name)));
  const selected = (name: VroidVrm1ExpressionName) => name === "neutral" ? neutral : Boolean(weights[name]);
  const activeViseme = VISEMES.filter(selected).sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0))[0] ?? null;

  const changes = (name: VroidVrm1ExpressionName): Readonly<Record<string, number>> => {
    const group = VROID_VRM1_EXPRESSION_PRESETS.find(spec => spec.name === name)?.group;
    if (!supported(name) || !group || group === "lookat") return {};
    const target = keys.get(name);
    // 믹서에서 여러 발음이나 눈 모양을 섞었다면 다시 누른 항목만 해제한다.
    if (target && group !== "emotion" && selected(name)) return { [target]: 0 };
    const patch: Record<string, number> = {};
    for (const spec of VROID_VRM1_EXPRESSION_PRESETS) {
      if (spec.group !== group || !weights[spec.name]) continue;
      const key = keys.get(spec.name);
      if (key && (key !== target || name === "neutral")) patch[key] = 0;
    }
    if (target && name !== "neutral" && weights[name] !== PRESET_WEIGHT) patch[target] = PRESET_WEIGHT;
    return patch;
  };
  return { weights, activeViseme, supported, selected, changes };
}

export type CharacterExpressionControls = ReturnType<typeof characterExpressionControls>;
