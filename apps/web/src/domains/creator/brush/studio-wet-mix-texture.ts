/**
 * 혼색 브러시의 물감 다루기 선택 — Procreate Brush Studio › Wet Mix 의 공개 설명 중 Dilution(붓 물감에 섞이는 물, 높이면
 * 투명해짐)·Charge(획을 시작할 때 붓에 묻는 물감 양, 길게 끌수록 옅어지고 펜을 떼면 다시 채워짐)·Grade(붓 결의 거칠기·대비)·
 * Blur(캔버스 위 물감을 흐리는 양)·Blur Jitter·Wetness Jitter. Attack(물감이 붙는 양)·Pull(이미 칠한 물감을 끄는 세기)은
 * 패널의 기존 도포량·묻힘율이 맡는다.
 *
 * "섞는 방식"(`studio-wet-mix-model`)처럼 탭 안 메모리 상태 하나이고 문서·브러시 스냅샷에 저장하지 않는다. 패널이 바꾸고,
 * 호스트는 획을 Worker 로 보낼 때 `getStudioWetMixTextureSettings()` 로 `WetMixSettings` 필드를 만들어 담는다. 기본값은
 * 기존 혼색(물감 소모 0.06, 희석·결·흐림 0)과 바이트가 같다. React 를 가져오지 않으므로 Worker 번들에 섞여도 가볍다.
 */
import type { WetMixSettings } from "./studio-wet-mix";
import { getPhysicalMediaBridgeRuntime, preloadPhysicalMediaBridgeRuntime, resolveRecommendedEnhancementsForBrushId } from "./studio-watercolor-and-bristle-enhancements";

export interface StudioWetMixTexture {
  /** 0..1 — 붓 물감에 물을 섞어 투명하게 하는 양(Dilution → 코어 `solventDilution`). */
  readonly dilution: number;
  /** 0..1 — 획 시작 때 붓에 묻는 물감 양(Charge). 높을수록 오래 진하다(코어 `loadDepletion` 을 줄임). 기본 0.5. */
  readonly charge: number;
  /** 0..1 — 붓 결(캔버스 짜임)을 드러내는 대비(Grade → 코어 `paperGrainDepth`). */
  readonly grade: number;
  /** 0..1 — 도장 발자국 안 물감을 흐리는 양. */
  readonly blur: number;
  /** 0..1 — 도장마다 흐림 양을 무작위로 줄이는 폭. */
  readonly blurJitter: number;
  /** 0..1 — 도장마다 바닥색 섞기(혼색율)를 무작위로 흔드는 폭. */
  readonly wetnessJitter: number;
}

const KEYS = ["dilution", "charge", "grade", "blur", "blurJitter", "wetnessJitter"] as const;

export const STUDIO_WET_MIX_TEXTURE_DEFAULT: StudioWetMixTexture = Object.freeze({
  dilution: 0, charge: 0.5, grade: 0, blur: 0, blurJitter: 0, wetnessJitter: 0,
});

/** 물감 양 기본값(0.5)에서의 도장당 물감 소모 — 이 선택을 넣기 전 호스트가 고정으로 넘기던 값이다. */
export const STUDIO_WET_MIX_DEFAULT_LOAD_DEPLETION = 0.06;

const unit = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

let current: StudioWetMixTexture = STUDIO_WET_MIX_TEXTURE_DEFAULT;
const listeners = new Set<() => void>();

/** 지금 선택(안정 스냅샷 — useSyncExternalStore 의 getSnapshot 으로 쓴다). */
export function getStudioWetMixTexturePreference(): StudioWetMixTexture {
  return current;
}

/** 일부만 바꾼다. 값은 0..1 로 자르고, 숫자가 아니면 그 항목은 그대로 둔다. 바뀐 경우에만 구독자에게 알린다. */
export function setStudioWetMixTexturePreference(patch: Partial<StudioWetMixTexture>): StudioWetMixTexture {
  const next: StudioWetMixTexture = Object.freeze({
    dilution: unit(patch.dilution, current.dilution),
    charge: unit(patch.charge, current.charge),
    grade: unit(patch.grade, current.grade),
    blur: unit(patch.blur, current.blur),
    blurJitter: unit(patch.blurJitter, current.blurJitter),
    wetnessJitter: unit(patch.wetnessJitter, current.wetnessJitter),
  });
  if (KEYS.every((key) => next[key] === current[key])) return current;
  current = next;
  for (const listener of listeners) listener();
  return current;
}

export function subscribeStudioWetMixTexturePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 시험·세션 초기화용: 기본값으로 되돌린다. */
export function resetStudioWetMixTexturePreference(): void {
  if (current === STUDIO_WET_MIX_TEXTURE_DEFAULT) return;
  current = STUDIO_WET_MIX_TEXTURE_DEFAULT;
  for (const listener of listeners) listener();
}

type StudioWetMixTextureSettings = Required<
  Pick<WetMixSettings, "loadDepletion" | "solventDilution" | "paperGrainDepth" | "blur" | "blurJitter" | "wetnessJitter">
>;

/**
 * 선택을 혼색 코어 설정으로 옮긴다. 물감 양 c 는 도장당 소모 0.06 × ((1 − c) ÷ 0.5)² 이다 — 기본 0.5 에서 예전 고정값 0.06,
 * 1 이면 소모 없음(끝까지 진함), 0 이면 0.24(금방 옅어짐). 펜을 떼고 다시 그리면 코어가 붓을 가득 채운 채(초기 로드 1) 시작한다.
 */
export function studioWetMixTextureSettings(texture: StudioWetMixTexture): StudioWetMixTextureSettings {
  return {
    loadDepletion: STUDIO_WET_MIX_DEFAULT_LOAD_DEPLETION * ((1 - texture.charge) / 0.5) ** 2,
    solventDilution: texture.dilution,
    paperGrainDepth: texture.grade,
    blur: texture.blur,
    blurJitter: texture.blurJitter,
    wetnessJitter: texture.wetnessJitter,
  };
}

/** 호스트용: 지금 선택을 혼색 코어 설정으로. */
export function getStudioWetMixTextureSettings(): StudioWetMixTextureSettings {
  return studioWetMixTextureSettings(current);
}

/**
 * 추천/기본 브러시 ID에 맞춰 KM 감산 혼색·선명 수채 경계·모별 변주·알파 임계값 옵션을 파생한다.
 * 기본 `studioWetMixTextureSettings()` 바이트는 100% 보존된다.
 */
export function resolveStudioWetMixPhysicalProfile(brushId: string): Pick<
  WetMixSettings,
  "kubelkaMunkFast" | "vividEdgeStrength" | "perBristleColorJitter" | "alphaThreshold"
> {
  const physical = getPhysicalMediaBridgeRuntime()?.resolveRecommendedPhysicalMediaProfile(brushId);
  if (!physical) void preloadPhysicalMediaBridgeRuntime();
  const enhancements = resolveRecommendedEnhancementsForBrushId(brushId);
  const kmHint = /oil|impasto|watercolor|wash|sumi|marker|stump|blender/u.test(brushId.toLowerCase());
  return Object.freeze({
    kubelkaMunkFast: physical?.enableKubelkaMunkMix ?? kmHint,
    vividEdgeStrength: enhancements.vividEdgeStrength01,
    perBristleColorJitter: enhancements.perBristleColorJitter01,
    alphaThreshold: enhancements.alphaThreshold01,
  });
}
