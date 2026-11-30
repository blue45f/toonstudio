/**
 * 생성형 VRM 의 **헤어 흔들림(스프링본) 조율**.
 *
 * 헤어 리그(studio-vrm-hair-rig)는 체인 길이에서 흔들림 세기를 자동으로 뽑는다 — 짧은 가닥은 굳게,
 * 긴 머리는 느슨하게. 이 모듈은 그 자동 값 위에 작가가 얹는 **배율**을 다룬다.
 *
 * VRoid Studio 공개 가이드의 흔들림 설정(헤어 묶음마다 단단함·중력·충돌 반경을 조정)과 같은
 * 작업 흐름을 따르되, 값은 절대값이 아니라 자동 조율에 곱하는 배율이다. VRoid Studio 제품 소개가
 * 밝히듯 흔들림은 헤어 덩어리마다 따로 정할 수 있어야 하므로, 전체 → 묶음 → 가닥(스프링 체인) 세 단계로
 * 곱한다. 그래야 같은 "찰랑찰랑" 설정에서도 앞머리는 앞머리답게, 롱헤어는 롱헤어답게 흔들린다.
 * 배율이 전부 1 이면 아무것도 바꾸지 않으므로 조정하지 않은 생성 VRM 은 이전과 같다.
 *
 * **본 수**(가닥 하나에서 흔들리며 휘는 마디 수)만은 배율이 아니라 덮어쓰는 값이다. 곱할 수 있는 양이
 * 아니므로 가닥 → 묶음 → 전체 순으로 가장 가까운 범위의 값을 쓰고, 어디에도 없으면 자동(3)이다.
 * 땋은 머리는 구슬 하나에 본이 하나라 이 값을 받지 않는다(studio-vrm-hair-rig).
 */

import type { AvatarForgeHairPart } from "./studio-vrm-avatar-forge";

export const STUDIO_VRM_HAIR_SWAY_PARAM_KEYS = ["stiffness", "gravity", "drag", "hitRadius"] as const;
export type StudioVrmHairSwayParamKey = (typeof STUDIO_VRM_HAIR_SWAY_PARAM_KEYS)[number];
/**
 * 움직임의 성격을 정하는 배율. 프리셋은 이것만 정한다 — 충돌 반경은 가닥 굵기 보정이라 흔들림의
 * 성격과 따로 움직이고, 프리셋을 골라도 작가가 정한 충돌 반경은 남는다.
 */
export const STUDIO_VRM_HAIR_SWAY_MOTION_KEYS = ["stiffness", "gravity", "drag"] as const;
export type StudioVrmHairSwayMotionKey = (typeof STUDIO_VRM_HAIR_SWAY_MOTION_KEYS)[number];

/** 자동 조율 값에 곱하는 배율. 1 = 자동 그대로. */
export type StudioVrmHairSwayParams = Readonly<Record<StudioVrmHairSwayParamKey, number>>;
export type StudioVrmHairSwayMotionParams = Readonly<Record<StudioVrmHairSwayMotionKey, number>>;
/** 범위 하나의 조정. 배율 키는 1 이 아닌 것만, `bones` 는 그 범위가 덮어쓸 때만 남는다. */
export type StudioVrmHairSwayPatch = Readonly<Partial<Record<StudioVrmHairSwayParamKey, number>> & { bones?: number }>;

export type StudioVrmHairSwayLimit = {
  readonly label: string;
  readonly hint: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
};

export const STUDIO_VRM_HAIR_SWAY_LIMITS: Readonly<Record<StudioVrmHairSwayParamKey, StudioVrmHairSwayLimit>> =
  Object.freeze({
    stiffness: { label: "단단함", hint: "높을수록 원래 모양으로 빨리 돌아옵니다", min: 0.3, max: 3, step: 0.05 },
    gravity: { label: "처짐", hint: "높을수록 아래로 늘어집니다", min: 0, max: 3, step: 0.05 },
    drag: { label: "공기 저항", hint: "높을수록 흔들림이 빨리 멎습니다", min: 0.4, max: 1.6, step: 0.05 },
    hitRadius: { label: "충돌 반경", hint: "높을수록 머리·몸을 더 넉넉히 피합니다", min: 0, max: 2, step: 0.05 },
  });

/**
 * 본 수 — 가닥·덩어리 체인 하나에서 흔들리며 휘는 마디 수(체인 뿌리는 세지 않는다). 포저의 "흔들림 뼈"와
 * 같은 단위다. 자동은 헤어 리그의 기본 배치(`STUDIO_VRM_HAIR_CHAIN_JOINTS − 1`)와 같아야 하고 시험이 지킨다.
 *
 * 범위 2~8 은 스타일 프리셋 21종을 three-vrm 으로 돌려 정했다. VRoid Studio 는 1~16 을 받지만 그 값을 그대로
 * 넣어도 이 범위로 자른다.
 *  - 하한 2: 본 1 이면 가닥이 곧은 막대 하나가 되고 콜라이더는 끝만 시험한다. 긴 머리에서 고개를 35° 젖히면
 *    가닥 가운데가 몸을 뚫었다(hime-noble 61mm, wave-diva 38mm. 본 2 는 6·8mm, 자동 7mm).
 *  - 상한 8: 본이 늘수록 흔들림이 프레임 속도를 탄다. 고개를 1초 흔든 뒤 30fps 와 60fps 의 가닥 끝 차이가
 *    자동 6mm, 본 8 17mm, 본 12 28mm, 본 16 37mm 다. 본마다 2~3mm 씩 고르게 늘어, 8 은 문턱이 아니라 판단이다.
 *    가만히 있을 때 콜라이더가 미는 거리도 본 16 에서 12mm 를 넘는다. 메시 행도 모자란다 — 가닥(18행)은 본 13,
 *    뒷머리 시트(16행)는 본 12 를 넘기면 제 행이 없는 마디가 생기고, 구로 그린 덩어리(12행)는 본 7~8 에서 이미 그렇다.
 */
export const STUDIO_VRM_HAIR_SWAY_BONES = Object.freeze({
  label: "본 수",
  hint: "흔들리며 휘는 마디 수예요. 많을수록 부드럽게 휘고, 적을수록 곧게 움직여요. 가만히 있을 때 처지는 정도는 비슷하게 맞춥니다.",
  min: 2,
  max: 8,
  step: 1,
  auto: 3,
});

export const STUDIO_VRM_HAIR_SWAY_GROUP_IDS = ["bang", "side", "back", "tail", "ahoge"] as const;
export type StudioVrmHairSwayGroupId = (typeof STUDIO_VRM_HAIR_SWAY_GROUP_IDS)[number];

export const STUDIO_VRM_HAIR_SWAY_GROUPS: readonly {
  readonly id: StudioVrmHairSwayGroupId;
  readonly label: string;
}[] = Object.freeze([
  { id: "bang", label: "앞머리" },
  { id: "side", label: "옆머리" },
  { id: "back", label: "뒷머리" },
  { id: "tail", label: "묶음·땋은 머리" },
  { id: "ahoge", label: "삐침머리" },
]);

export type StudioVrmHairSwayPresetId = "auto" | "still" | "calm" | "bouncy" | "heavy";

export const STUDIO_VRM_HAIR_SWAY_PRESETS: readonly {
  readonly id: StudioVrmHairSwayPresetId;
  readonly label: string;
  readonly hint: string;
  readonly params: StudioVrmHairSwayMotionParams;
}[] = Object.freeze([
  { id: "auto", label: "자동", hint: "가닥 길이에 맞춘 기본 흔들림", params: { stiffness: 1, gravity: 1, drag: 1 } },
  { id: "still", label: "거의 고정", hint: "정지 컷에서 머리가 흐트러지지 않게", params: { stiffness: 3, gravity: 0.4, drag: 1.6 } },
  { id: "calm", label: "차분하게", hint: "천천히 따라오는 묵직한 결", params: { stiffness: 1.5, gravity: 0.8, drag: 1.3 } },
  { id: "bouncy", label: "찰랑찰랑", hint: "가볍게 튀는 생기 있는 움직임", params: { stiffness: 0.6, gravity: 0.7, drag: 0.6 } },
  { id: "heavy", label: "무겁게", hint: "긴 생머리처럼 아래로 늘어짐", params: { stiffness: 0.8, gravity: 2.4, drag: 1.1 } },
]);

export type StudioVrmHairSwayAuthoring = {
  /** 모든 헤어 체인에 거는 배율. */
  readonly global?: StudioVrmHairSwayPatch;
  /** 묶음별 추가 배율. 전체 배율과 곱해진다. */
  readonly groups?: Readonly<Partial<Record<StudioVrmHairSwayGroupId, StudioVrmHairSwayPatch>>>;
  /** 가닥(헤어 리그 체인 id)별 추가 배율. 전체·묶음 배율 위에 한 번 더 곱해진다. */
  readonly chains?: Readonly<Record<string, StudioVrmHairSwayPatch>>;
};

/** 조율 범위: 전체, 묶음 하나, 또는 가닥 하나(`chain:<체인 id>`). */
export type StudioVrmHairSwayScope = "global" | StudioVrmHairSwayGroupId | `chain:${string}`;

/** 가닥별 조정을 둘 수 있는 최대 개수. 생성 헤어는 캐릭터당 체인이 10개 안팎이다. */
export const STUDIO_VRM_HAIR_SWAY_MAX_CHAINS = 32;
/** 헤어 리그 체인 id 모양(`bang-blunt-0`, `wolf-nape-center`). 장면 문서의 안전 키 규칙 안쪽이다. */
const CHAIN_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/u;

export function studioVrmHairSwayChainScope(chainId: string): `chain:${string}` {
  return `chain:${chainId}`;
}

function chainIdOf(scope: StudioVrmHairSwayScope): string | null {
  return scope.startsWith("chain:") ? scope.slice("chain:".length) : null;
}

const NEUTRAL: StudioVrmHairSwayParams = Object.freeze({ stiffness: 1, gravity: 1, drag: 1, hitRadius: 1 });
const VALUE_PRECISION = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 본 수를 정수 범위로 맞춘다. 숫자가 아니면 `undefined`. */
function sanitizeBones(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(STUDIO_VRM_HAIR_SWAY_BONES.max, Math.max(STUDIO_VRM_HAIR_SWAY_BONES.min, Math.round(value)));
}

/**
 * 범위 하나의 조정을 정규화한다. 배율은 1(자동)이면 버린다. 본 수는 덮어쓰는 값이라 묶음·가닥에서는 자동과
 * 같은 3 도 남긴다 — 전체가 5 일 때 앞머리만 3 으로 두는 조정이다. 전체 범위의 자동값만은 덮어쓸 것이 없어 버린다.
 */
function sanitizePatch(raw: unknown, isGlobal: boolean): StudioVrmHairSwayPatch | undefined {
  if (!isRecord(raw)) return undefined;
  const patch: Partial<Record<StudioVrmHairSwayParamKey, number>> & { bones?: number } = {};
  for (const key of STUDIO_VRM_HAIR_SWAY_PARAM_KEYS) {
    const value = raw[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const limit = STUDIO_VRM_HAIR_SWAY_LIMITS[key];
    const bounded = Math.round(Math.min(limit.max, Math.max(limit.min, value)) * VALUE_PRECISION) / VALUE_PRECISION;
    if (bounded !== 1) patch[key] = bounded;
  }
  const bones = sanitizeBones(raw.bones);
  if (bones !== undefined && !(isGlobal && bones === STUDIO_VRM_HAIR_SWAY_BONES.auto)) patch.bones = bones;
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/** 저장본을 정규화한다. 전부 기본값이면 `undefined`(조형 상태에 키를 만들지 않는다). */
export function sanitizeStudioVrmHairSwayAuthoring(raw: unknown): StudioVrmHairSwayAuthoring | undefined {
  if (!isRecord(raw)) return undefined;
  const global = sanitizePatch(raw.global, true);
  const groups: Partial<Record<StudioVrmHairSwayGroupId, StudioVrmHairSwayPatch>> = {};
  if (isRecord(raw.groups)) {
    for (const id of STUDIO_VRM_HAIR_SWAY_GROUP_IDS) {
      const patch = sanitizePatch(raw.groups[id], false);
      if (patch) groups[id] = patch;
    }
  }
  const hasGroups = Object.keys(groups).length > 0;
  const chains: Record<string, StudioVrmHairSwayPatch> = {};
  if (isRecord(raw.chains)) {
    // 키를 정렬해 저장 순서와 무관하게 같은 문서가 된다.
    for (const id of Object.keys(raw.chains).sort()) {
      if (Object.keys(chains).length >= STUDIO_VRM_HAIR_SWAY_MAX_CHAINS || !CHAIN_ID_PATTERN.test(id)) continue;
      const patch = sanitizePatch(raw.chains[id], false);
      if (patch) chains[id] = patch;
    }
  }
  const hasChains = Object.keys(chains).length > 0;
  if (!global && !hasGroups && !hasChains) return undefined;
  return {
    ...(global ? { global } : {}),
    ...(hasGroups ? { groups } : {}),
    ...(hasChains ? { chains } : {}),
  };
}

function scopePatch(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
): StudioVrmHairSwayPatch | undefined {
  const chainId = chainIdOf(scope);
  if (chainId !== null) return authoring?.chains?.[chainId];
  return scope === "global" ? authoring?.global : authoring?.groups?.[scope as StudioVrmHairSwayGroupId];
}

function withScopePatch(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
  next: Record<string, number | undefined>,
): StudioVrmHairSwayAuthoring | undefined {
  const chainId = chainIdOf(scope);
  if (chainId !== null) return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, chains: { ...authoring?.chains, [chainId]: next } });
  if (scope === "global") return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, global: next });
  return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, groups: { ...authoring?.groups, [scope]: next } });
}

/** 한 범위(전체·묶음·가닥)의 현재 배율. 저장되지 않은 값은 1 이다. */
export function resolveStudioVrmHairSwayScope(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
): StudioVrmHairSwayParams {
  const patch = scopePatch(authoring, scope);
  return {
    stiffness: patch?.stiffness ?? NEUTRAL.stiffness,
    gravity: patch?.gravity ?? NEUTRAL.gravity,
    drag: patch?.drag ?? NEUTRAL.drag,
    hitRadius: patch?.hitRadius ?? NEUTRAL.hitRadius,
  };
}

/** 범위 하나의 배율 하나를 바꾼다. 그 범위의 본 수는 그대로 둔다. */
export function setStudioVrmHairSwayParam(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
  key: StudioVrmHairSwayParamKey,
  value: number,
): StudioVrmHairSwayAuthoring | undefined {
  return withScopePatch(authoring, scope, { ...scopePatch(authoring, scope), [key]: value });
}

/**
 * 범위가 본 수를 정하지 않았을 때 받는 값 — 가닥은 묶음 → 전체, 묶음은 전체, 전체는 자동. 가닥 범위면
 * 그 가닥의 묶음(`group`)을 함께 줘야 한다.
 */
export function inheritedStudioVrmHairSwayBones(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
  group?: StudioVrmHairSwayGroupId,
): number {
  if (scope === "global") return STUDIO_VRM_HAIR_SWAY_BONES.auto;
  const fromGlobal = authoring?.global?.bones ?? STUDIO_VRM_HAIR_SWAY_BONES.auto;
  if (chainIdOf(scope) === null) return fromGlobal;
  return (group ? authoring?.groups?.[group]?.bones : undefined) ?? fromGlobal;
}

/** 범위 하나에서 실제로 쓰이는 본 수 — 그 범위가 정한 값, 없으면 물려받은 값. */
export function resolveStudioVrmHairSwayScopeBones(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
  group?: StudioVrmHairSwayGroupId,
): number {
  return scopePatch(authoring, scope)?.bones ?? inheritedStudioVrmHairSwayBones(authoring, scope, group);
}

/** 체인 하나의 본 수(가닥 > 묶음 > 전체 > 자동). 곱하지 않고 가장 가까운 범위의 값을 쓴다. */
export function resolveStudioVrmHairSwayBones(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  group: StudioVrmHairSwayGroupId,
  chainId: string,
): number {
  return resolveStudioVrmHairSwayScopeBones(authoring, studioVrmHairSwayChainScope(chainId), group);
}

/**
 * 범위 하나의 본 수를 바꾼다. 물려받는 값과 같으면 그 범위의 값을 지운다 — 그래야 상위 범위를 나중에 바꿨을 때
 * 따라간다. 가닥 범위면 그 가닥의 묶음을 함께 준다.
 */
export function setStudioVrmHairSwayBones(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
  value: number,
  group?: StudioVrmHairSwayGroupId,
): StudioVrmHairSwayAuthoring | undefined {
  const bones = sanitizeBones(value);
  const inherited = inheritedStudioVrmHairSwayBones(authoring, scope, group);
  return withScopePatch(authoring, scope, {
    ...scopePatch(authoring, scope),
    bones: bones === undefined || bones === inherited ? undefined : bones,
  });
}

/** 어느 범위든 본 수를 정했는가. 아니면 헤어 리그는 자동 배치 하나만 세운다. */
export function hasStudioVrmHairSwayBones(authoring: StudioVrmHairSwayAuthoring | undefined): boolean {
  if (!authoring) return false;
  return authoring.global?.bones !== undefined
    || Object.values(authoring.groups ?? {}).some((patch) => patch?.bones !== undefined)
    || Object.values(authoring.chains ?? {}).some((patch) => patch.bones !== undefined);
}

/**
 * 프리셋을 전체 배율로 적용한다. 묶음·가닥별 조정과 전체 충돌 반경·본 수는 작가가 따로 만든 것이라 남긴다 —
 * 프리셋은 움직임의 성격만 정한다.
 */
export function applyStudioVrmHairSwayPreset(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  presetId: StudioVrmHairSwayPresetId,
): StudioVrmHairSwayAuthoring | undefined {
  const preset = STUDIO_VRM_HAIR_SWAY_PRESETS.find((entry) => entry.id === presetId);
  if (!preset) return sanitizeStudioVrmHairSwayAuthoring(authoring);
  return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, global: { ...authoring?.global, ...preset.params } });
}

/** 범위 하나를 자동으로 되돌린다 — 배율은 1, 본 수는 물려받는 값. */
export function resetStudioVrmHairSwayScope(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  scope: StudioVrmHairSwayScope,
): StudioVrmHairSwayAuthoring | undefined {
  const chainId = chainIdOf(scope);
  if (chainId !== null) {
    const chains = { ...authoring?.chains };
    delete chains[chainId];
    return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, chains });
  }
  if (scope === "global") return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, global: undefined });
  const groups = { ...authoring?.groups };
  delete groups[scope as StudioVrmHairSwayGroupId];
  return sanitizeStudioVrmHairSwayAuthoring({ ...authoring, groups });
}

/**
 * 지금 헤어에 있는 가닥의 조정만 남긴다. 가닥 id 는 헤어 파츠마다 달라서 헤어를 바꾸면 이전 헤어의 가닥
 * 조정이 보이지도 않고 효과도 없이 남는다. 헤어 스타일 전체의 가닥은 상한보다 많으므로, 그대로 쌓이면
 * 정렬 순서에 밀린 새 조정이 저장되지 않는다. 걷어 낼 것이 없으면 받은 객체를 그대로 돌려준다.
 */
export function keepStudioVrmHairSwayChains(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  chainIds: Iterable<string>,
): StudioVrmHairSwayAuthoring | undefined {
  const chains = authoring?.chains;
  if (!chains) return authoring;
  const keep = new Set(chainIds);
  const ids = Object.keys(chains);
  if (ids.every((id) => keep.has(id))) return authoring;
  return sanitizeStudioVrmHairSwayAuthoring({
    ...authoring,
    chains: Object.fromEntries(ids.filter((id) => keep.has(id)).map((id) => [id, chains[id]])),
  });
}

/** 전체 움직임 배율이 프리셋과 같으면 그 프리셋 id. 직접 조정했다면 `null`. 충돌 반경·본 수는 보지 않는다. */
export function matchStudioVrmHairSwayPreset(
  authoring: StudioVrmHairSwayAuthoring | undefined,
): StudioVrmHairSwayPresetId | null {
  const global = resolveStudioVrmHairSwayScope(authoring, "global");
  const match = STUDIO_VRM_HAIR_SWAY_PRESETS.find((preset) =>
    STUDIO_VRM_HAIR_SWAY_MOTION_KEYS.every((key) => Math.abs(preset.params[key] - global[key]) < 1e-6));
  return match?.id ?? null;
}

/**
 * 헤어 파츠 역할 → 흔들림 묶음. 땋은 머리 체인은 파츠 id 가 아니라 접두사로 이름이 붙으므로
 * (`braid`, `braid-left`) 파츠 표에 없는 체인은 땋은 머리로 본다.
 */
export function studioVrmHairSwayGroupForRole(
  role: AvatarForgeHairPart["role"] | undefined,
): StudioVrmHairSwayGroupId {
  switch (role) {
    case "bang":
      return "bang";
    case "side":
      return "side";
    case "back":
    case "cap":
      return "back";
    case "ahoge":
      return "ahoge";
    default:
      return "tail";
  }
}

export type StudioVrmSpringTuning = {
  readonly stiffness: number;
  readonly gravityPower: number;
  readonly dragForce: number;
};

/**
 * 체인 하나의 자동 조율 값에 전체·묶음·가닥 배율을 곱한다. VRM 1.0 `dragForce` 는 0~1 이고
 * 다른 둘은 음수가 될 수 없으므로 범위를 지킨다.
 */
export function applyStudioVrmHairSway(
  base: StudioVrmSpringTuning,
  authoring: StudioVrmHairSwayAuthoring | undefined,
  group: StudioVrmHairSwayGroupId,
  chainId?: string,
): StudioVrmSpringTuning {
  if (!authoring) return base;
  const global = resolveStudioVrmHairSwayScope(authoring, "global");
  const local = resolveStudioVrmHairSwayScope(authoring, group);
  const own = chainId === undefined ? NEUTRAL : resolveStudioVrmHairSwayScope(authoring, studioVrmHairSwayChainScope(chainId));
  const stiffness = global.stiffness * local.stiffness * own.stiffness;
  const gravity = global.gravity * local.gravity * own.gravity;
  const drag = global.drag * local.drag * own.drag;
  if (stiffness === 1 && gravity === 1 && drag === 1) return base;
  return {
    stiffness: Math.min(8, Math.max(0, base.stiffness * stiffness)),
    gravityPower: Math.min(4, Math.max(0, base.gravityPower * gravity)),
    dragForce: Math.min(1, Math.max(0, base.dragForce * drag)),
  };
}

/**
 * 체인 하나의 충돌 반경 배율(전체 × 묶음 × 가닥). 조정하지 않았으면 1 이다. 이 배율을 마디 반경에 어떻게
 * 거는지는 내보내기가 정한다 — 정지 자세에서 이미 콜라이더에 닿은 마디는 그 거리까지만 굵어진다.
 */
export function resolveStudioVrmHairSwayHitRadiusScale(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  group: StudioVrmHairSwayGroupId,
  chainId?: string,
): number {
  if (!authoring) return 1;
  const own = chainId === undefined ? NEUTRAL : resolveStudioVrmHairSwayScope(authoring, studioVrmHairSwayChainScope(chainId));
  return (
    resolveStudioVrmHairSwayScope(authoring, "global").hitRadius
    * resolveStudioVrmHairSwayScope(authoring, group).hitRadius
    * own.hitRadius
  );
}

/**
 * 범위 하나의 조정이 그 범위의 가닥에 실제로 닿는가. 땋은 머리만 있는 범위에는 본 수가 닿지 않는다 — 땋은
 * 머리는 구슬 하나에 본 하나다. 묶은 머리에서 본 수를 정한 뒤 땋은 머리로 바꾸면 그 값은 효과도 표시도
 * 없으므로 조정으로 세지 않는다(다시 묶은 머리로 바꾸면 다시 쓰인다).
 */
export function studioVrmHairSwayPatchApplies(
  patch: StudioVrmHairSwayPatch | undefined,
  takesBones: boolean,
): boolean {
  if (!patch) return false;
  return Object.keys(patch).some((key) => takesBones || key !== "bones");
}

/** 흔들림 가닥 목록의 한 항목. `kind` 가 없으면 본 수를 받는 가닥으로 본다. */
export type StudioVrmHairSwayPresentChain = {
  readonly id: string;
  readonly group: StudioVrmHairSwayGroupId;
  readonly kind?: "strand" | "blob" | "braid";
};

/** 가닥 목록 안에 본 수를 받는(땋은 머리가 아닌) 가닥이 있는가. */
export function studioVrmHairSwayTakesBones(chains: readonly StudioVrmHairSwayPresentChain[]): boolean {
  return chains.some((chain) => chain.kind !== "braid");
}

/**
 * 조정한 범위 수(전체 + 묶음 + 가닥). 패널 요약 배지에 쓴다. 생성 VRM 의 가닥 목록을 주면 그 헤어에 있는
 * 묶음·가닥만 센다 — 헤어를 바꾸면 이전 헤어에만 있던 묶음·가닥의 조정은 효과 없이 남는다. 땋은 머리만 있는
 * 범위의 본 수도 같은 이유로 세지 않는다.
 */
export function countStudioVrmHairSwayScopes(
  authoring: StudioVrmHairSwayAuthoring | undefined,
  present?: readonly StudioVrmHairSwayPresentChain[],
): number {
  const global = authoring?.global ? 1 : 0;
  if (!present) return global + Object.keys(authoring?.groups ?? {}).length + Object.keys(authoring?.chains ?? {}).length;
  const groups = new Set(present.map((chain) => chain.group));
  return global
    + [...groups].filter((group) => studioVrmHairSwayPatchApplies(
      authoring?.groups?.[group],
      studioVrmHairSwayTakesBones(present.filter((chain) => chain.group === group)),
    )).length
    + present.filter((chain) => studioVrmHairSwayPatchApplies(authoring?.chains?.[chain.id], chain.kind !== "braid")).length;
}
