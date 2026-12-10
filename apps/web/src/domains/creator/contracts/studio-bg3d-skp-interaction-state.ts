/** SKP 구성요소의 클릭 단계. 원본 형상·수식은 불변 GLB에 두고 배치별 상태만 문서에 저장한다. */
export interface StudioBg3dSkpInteractionState {
  readonly version: 1;
  readonly components: readonly { readonly path: string; readonly clicks: number }[];
}

export const STUDIO_BG3D_SKP_INTERACTION_MAX_COMPONENTS = 256;
export const STUDIO_BG3D_SKP_INTERACTION_MAX_CLICKS = 1_000_000;

function record(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function parseStudioBg3dSkpInteractionState(value: unknown): StudioBg3dSkpInteractionState | undefined | null {
  if (value === undefined) return undefined;
  if (!record(value) || value.version !== 1 || Object.keys(value).length !== 2
    || !Array.isArray(value.components) || value.components.length > STUDIO_BG3D_SKP_INTERACTION_MAX_COMPONENTS) return null;
  const items: readonly unknown[] = value.components;
  const components: { path: string; clicks: number }[] = [];
  const paths = new Set<string>();
  for (const item of items) {
    if (!record(item) || Object.keys(item).length !== 2 || typeof item.path !== "string"
      || !/^0(?:\.[0-9]{1,6}){0,128}$/u.test(item.path) || paths.has(item.path)
      || typeof item.clicks !== "number" || !Number.isSafeInteger(item.clicks)
      || item.clicks < 0 || item.clicks > STUDIO_BG3D_SKP_INTERACTION_MAX_CLICKS) return null;
    paths.add(item.path);
    components.push({ path: item.path, clicks: item.clicks });
  }
  return { version: 1, components };
}

export function cloneStudioBg3dSkpInteractionState(state: StudioBg3dSkpInteractionState): StudioBg3dSkpInteractionState {
  return { version: 1, components: state.components.map((component) => ({ ...component })) };
}

export function stepStudioBg3dSkpInteractionState(state: StudioBg3dSkpInteractionState | undefined, path: string,
  reset = false): StudioBg3dSkpInteractionState | undefined {
  if (!/^0(?:\.[0-9]{1,6}){0,128}$/u.test(path)) throw new TypeError("구성요소 경로가 올바르지 않아요.");
  const validated = parseStudioBg3dSkpInteractionState(state);
  if (validated === null) throw new TypeError("구성요소 상태가 올바르지 않아요.");
  const current = validated?.components.find((component) => component.path === path)?.clicks ?? 0;
  if (!reset && current >= STUDIO_BG3D_SKP_INTERACTION_MAX_CLICKS) throw new RangeError("구성요소를 초기화한 뒤 다시 조작해 주세요.");
  const components = (validated?.components ?? []).filter((component) => component.path !== path);
  if (!reset) components.push({ path, clicks: current + 1 });
  if (components.length > STUDIO_BG3D_SKP_INTERACTION_MAX_COMPONENTS) throw new RangeError("조작한 구성요소가 256개를 넘어요.");
  components.sort((left, right) => left.path.localeCompare(right.path, "en"));
  return components.length > 0 ? { version: 1, components } : undefined;
}
