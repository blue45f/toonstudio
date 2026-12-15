import { GRADIENT_MAP_PRESETS, MAX_GRADIENT_STOPS, normalizeGradientMap, type GradientMap, type GradientStop } from "../workspace/gradient-map";

type FilterParams = Record<string, number | string | boolean>;

/** 공동 편집 스택은 키 16개·값당 128자를 허용한다. 정지점을 둘씩 묶으면 16색 작업이 10개 키에 들어간다. */
export function gradientMapToFilterParams(map: GradientMap): FilterParams {
  const { stops } = normalizeGradientMap(map);
  const params: FilterParams = { preset: "custom", stopCount: stops.length };
  for (let i = 0; i < stops.length; i += 2) {
    params[`pair${i / 2}`] = stops.slice(i, i + 2).map(({ pos, color }) => `${pos}:${color}`).join(",");
  }
  return params;
}

export function gradientMapFromFilterParams(params: Readonly<Record<string, unknown>>): GradientMap | undefined {
  if (params.preset !== "custom") {
    const preset = GRADIENT_MAP_PRESETS.find((candidate) => candidate.id === params.preset);
    return preset && normalizeGradientMap(preset.map);
  }
  const count = params.stopCount;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 2 || count > MAX_GRADIENT_STOPS) {
    return undefined;
  }
  const stops: GradientStop[] = [];
  for (let i = 0; i < count; i += 2) {
    const pair = params[`pair${i / 2}`];
    if (typeof pair !== "string" || pair.length > 128) return undefined;
    const entries = pair.split(",");
    if (entries.length !== Math.min(2, count - i)) return undefined;
    for (const entry of entries) {
      const [position, color, extra] = entry.split(":");
      const pos = Number(position);
      if (!position || !Number.isFinite(pos) || pos < 0 || pos > 1 || !color || !/^#[0-9a-f]{6}$/iu.test(color) || extra !== undefined) {
        return undefined;
      }
      stops.push({ pos, color });
    }
  }
  return normalizeGradientMap({ stops });
}
