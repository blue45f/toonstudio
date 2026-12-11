export interface StudioBg3dRenderEffects {
  readonly dof: { readonly enabled: boolean; readonly focusDistance: number; readonly fStop: number; readonly maxBlurPx: number };
  readonly bloom: { readonly enabled: boolean; readonly emissiveOnly?: boolean; readonly threshold: number; readonly intensity: number; readonly radiusPx: number };
  readonly color: { readonly enabled: boolean; readonly brightness: number; readonly contrast: number; readonly saturation: number };
}

/** px 반경은 세로 1080px 전체 프레임 기준이며 출력 크기와 crop에 맞춰 환산한다. */
export const DEFAULT_STUDIO_BG3D_RENDER_EFFECTS: StudioBg3dRenderEffects = Object.freeze({
  dof: Object.freeze({ enabled: false, focusDistance: 5, fStop: 2.8, maxBlurPx: 16 }),
  bloom: Object.freeze({ enabled: false, threshold: 1, intensity: 0.5, radiusPx: 12 }),
  color: Object.freeze({ enabled: false, brightness: 0, contrast: 1, saturation: 1 }),
});

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("화면 효과 설정이 올바르지 않아요.");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("화면 효과 설정은 일반 객체여야 해요.");
  const ownKeys = Reflect.ownKeys(value), result: Record<string, unknown> = {};
  if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) throw new TypeError("화면 효과의 필드가 다르거나 빠져 있어요.");
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) throw new TypeError("화면 효과에 지원하지 않는 필드가 있어요.");
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new TypeError("화면 효과 숫자가 허용 범위를 벗어났어요.");
  return Object.is(value, -0) ? 0 : value;
}
function enabled(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("화면 효과의 켜기 설정을 확인해 주세요.");
  return value;
}
export function parseStudioBg3dRenderEffects(value: unknown): StudioBg3dRenderEffects | null {
  if (value === null) return null;
  const r = record(value, ["dof", "bloom", "color"]);
  const dof = record(r.dof, ["enabled", "focusDistance", "fStop", "maxBlurPx"]);
  const hasEmissiveOnly = typeof r.bloom === "object" && r.bloom !== null && Object.hasOwn(r.bloom, "emissiveOnly");
  const bloom = record(r.bloom, ["enabled", "threshold", "intensity", "radiusPx", ...(hasEmissiveOnly ? ["emissiveOnly"] : [])]);
  const color = record(r.color, ["enabled", "brightness", "contrast", "saturation"]);
  return Object.freeze({
    dof: Object.freeze({ enabled: enabled(dof.enabled), focusDistance: number(dof.focusDistance, 0.1, 1000), fStop: number(dof.fStop, 0.7, 64), maxBlurPx: number(dof.maxBlurPx, 0, 32) }),
    bloom: Object.freeze({ enabled: enabled(bloom.enabled), threshold: number(bloom.threshold, 0, 10), intensity: number(bloom.intensity, 0, 3), radiusPx: number(bloom.radiusPx, 1, 32),
      ...(hasEmissiveOnly && enabled(bloom.emissiveOnly) ? { emissiveOnly: true } : {}) }),
    color: Object.freeze({ enabled: enabled(color.enabled), brightness: number(color.brightness, -2, 2), contrast: number(color.contrast, 0, 2), saturation: number(color.saturation, 0, 2) }),
  });
}
export function hasStudioBg3dRenderEffects(value: StudioBg3dRenderEffects | null | undefined): value is StudioBg3dRenderEffects {
  return Boolean(value && ((value.dof.enabled && value.dof.maxBlurPx > 0) || (value.bloom.enabled && value.bloom.intensity > 0)
    || (value.color.enabled && (value.color.brightness !== 0 || value.color.contrast !== 1 || value.color.saturation !== 1))));
}
