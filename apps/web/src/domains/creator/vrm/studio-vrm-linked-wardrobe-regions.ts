import {
  isGarmentColorRegionId, sanitizeGarmentRegionStyles, type GarmentRegionStyles,
} from "../contracts/character-document/character-garment-look";
import { listWardrobeItemRegions } from "./studio-vrm-wardrobe-regions";

type InvalidRegion = { readonly code: "partial-document" | "malformed-document"; readonly path: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 편집기가 보정하거나 버릴 값을 장면에서는 그대로 지원한다고 표시하지 않는다.
// 부위·무늬의 키 순서와 HEX 대소문자만 달라도 같은 값이다. 배열은 순서까지 일치해야 한다.
function matchesRegionValue(raw: unknown, normalized: unknown): boolean {
  if (raw === normalized) return true;
  if (typeof raw === "string" && typeof normalized === "string" && /^#[0-9a-f]{6}$/u.test(normalized)) {
    return raw.toLowerCase() === normalized;
  }
  if (Array.isArray(normalized)) {
    return Array.isArray(raw) && raw.length === normalized.length && Reflect.ownKeys(raw).length === raw.length + 1
      && normalized.every((value, index) => Object.hasOwn(raw, index) && matchesRegionValue(raw[index], value));
  }
  if (!isRecord(raw) || !isRecord(normalized)) return false;
  const fields = Object.keys(normalized);
  return Reflect.ownKeys(raw).length === fields.length
    && fields.every(field => Object.hasOwn(raw, field) && matchesRegionValue(raw[field], normalized[field]));
}

/** 현재 옷의 재단에 있는 부위만 허용한다. 사용자 이미지 무늬는 원고·프로젝트 전용이다. */
export function inspectLinkedWardrobeRegions(itemId: string, raw: unknown, path: string): InvalidRegion | null {
  if (!isRecord(raw)) return { code: "malformed-document", path };
  const keys = Object.keys(raw).sort();
  if (!keys.length || keys.length !== Reflect.ownKeys(raw).length) return { code: "malformed-document", path };
  const supported = new Set(listWardrobeItemRegions(itemId).map(item => item.region));
  for (const key of keys) {
    if (!isGarmentColorRegionId(key) || !supported.has(key)) return { code: "partial-document", path: `${path}.${key}` };
  }
  const styles = sanitizeGarmentRegionStyles(raw, { images: false });
  for (const key of keys) {
    const style = isGarmentColorRegionId(key) ? styles?.[key] : undefined;
    if (!style || !matchesRegionValue(raw[key], style)) return { code: "malformed-document", path: `${path}.${key}` };
  }
  if (!styles || Object.keys(styles).length !== keys.length) return { code: "malformed-document", path };
  return null;
}

/** parseWardrobeDocument가 새로 만든 부위만 동결한다. 원고에 담긴 입력 객체는 변경하지 않는다. */
export function freezeLinkedWardrobeRegions(styles: GarmentRegionStyles): GarmentRegionStyles {
  for (const style of Object.values(styles)) {
    if (!style) continue;
    if (style.pattern) {
      Object.freeze(style.pattern.colors);
      Object.freeze(style.pattern.offset);
      Object.freeze(style.pattern);
    }
    Object.freeze(style);
  }
  return Object.freeze(styles);
}
