/**
 * PSD 「3D 펜선」 레이어별 래스터(G03) — 펜선 레이어 하나가 PSD 레이어 하나다. 렌더러 · DOM 을 가져오지 않는 순수
 * 모듈이라 작업자도 쓴다.
 *
 * 레이어마다 그 레이어의 획만 그린 프레임을 덮인 픽셀의 경계 상자로 잘라 보낸다(`cropCharacterPsdLayer`). 패스 상한은
 * 그대로이고, 바이트는 패스와 같은 입력 예산(`CHARACTER_PSD_MAX_INPUT_BYTES`)에서 센다. 레이어 불투명도는 픽셀에 굽지
 * 않고 PSD 레이어 불투명도로, 숨긴 레이어는 숨긴 PSD 레이어로 쓴다. 목록은 패널 순서(위가 먼저)다.
 */
import { isCharacterPsdCroppedLayer, type CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";

/** 펜선 문서 하나의 레이어 상한(`CHARACTER_SURFACE_INK_MAX_LAYERS`)과 같다. 영수증 레이어 이름 상한도 이만큼 늘어난다. */
export const CHARACTER_PSD_MAX_INK_LAYERS = 32;
/** 영수증 레이어 이름 한 개의 상한과 같다. */
export const CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH = 128;
const FALLBACK_NAME = "펜선 레이어";

export interface CharacterPsdInkLayer extends CharacterPsdCroppedLayer {
  /** 펜선 레이어 이름(`characterPsdInkLayerName` 로 다듬은 것). */
  readonly name: string;
  /** 펜선 레이어 불투명도(0…1). 픽셀은 획 불투명도만 담는다. */
  readonly opacity: number;
  /** 숨긴 펜선 레이어. PSD 에서도 숨긴 레이어로 둔다. */
  readonly hidden: boolean;
}

const CROP_KEYS = ["left", "top", "width", "height", "rgba"] as const;
const LAYER_KEYS: readonly string[] = [...CROP_KEYS, "name", "opacity", "hidden"];

/** 앞뒤 공백을 덜고, 서로게이트 짝을 반으로 자르지 않으며 이름 상한까지 줄인다. 비면 기본 이름을 쓴다. */
export function characterPsdInkLayerName(name: string): string {
  let bounded = name.trim().slice(0, CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH);
  const last = bounded.charCodeAt(bounded.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) bounded = bounded.slice(0, -1);
  return bounded.length > 0 ? bounded : FALLBACK_NAME;
}

function isInkLayer(value: unknown, frameWidth: number, frameHeight: number): value is CharacterPsdInkLayer {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const layer = value as Record<string, unknown>;
  const keys = Object.keys(layer);
  if (keys.length !== LAYER_KEYS.length || !LAYER_KEYS.every((key) => keys.includes(key))) return false;
  const crop = Object.fromEntries(CROP_KEYS.map((key) => [key, layer[key]]));
  return typeof layer.name === "string" && layer.name.length >= 1 && layer.name.length <= CHARACTER_PSD_INK_LAYER_NAME_MAX_LENGTH
    && typeof layer.opacity === "number" && Number.isFinite(layer.opacity) && layer.opacity >= 0 && layer.opacity <= 1
    && typeof layer.hidden === "boolean" && isCharacterPsdCroppedLayer(crop, frameWidth, frameHeight);
}

/** 프레임 안의 올바른 펜선 레이어 목록인지(0…32개, 키 · 범위 · 길이). 픽셀은 훑지 않는다. 빈 목록은 레이어가 없는 것과 같다. */
export function isCharacterPsdInkLayerList(
  value: unknown, frameWidth: number, frameHeight: number,
): value is readonly CharacterPsdInkLayer[] {
  return Array.isArray(value) && value.length <= CHARACTER_PSD_MAX_INK_LAYERS
    && value.every((layer: unknown) => isInkLayer(layer, frameWidth, frameHeight));
}
