/** 3D 표면의 색과 재질을 이름으로 저장하고 다시 고른다. 문서 파일에는 넣지 않는다. */

export interface StudioBg3dSurfaceLook {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly materialId: string | null;
}

export const STUDIO_BG3D_SURFACE_LOOK_LIMIT = 12;

const listeners = new Set<() => void>();
let looks: readonly StudioBg3dSurfaceLook[] = [];
let sequence = 0;

export function readStudioBg3dSurfaceLooks(): readonly StudioBg3dSurfaceLook[] {
  return looks;
}

export function subscribeStudioBg3dSurfaceLooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function replaceStudioBg3dSurfaceLooks(next: readonly StudioBg3dSurfaceLook[]): void {
  looks = next;
  for (const listener of listeners) listener();
}

export function resetStudioBg3dSurfaceLooks(): void {
  sequence = 0;
  replaceStudioBg3dSurfaceLooks([]);
}

export function createStudioBg3dSurfaceLookId(): string {
  sequence += 1;
  return `surface-look-${sequence}`;
}

function visibleLabel(value: string): string {
  let label = "";
  for (const char of value.trim()) {
    if (char.charCodeAt(0) >= 32) label += char;
  }
  return label.slice(0, 24);
}

export function normalizeStudioBg3dSurfaceLookColor(value: string): string | null {
  const hex = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/u.test(hex) ? hex : null;
}

/** 같은 이름은 그 칸을 갱신하고, 새 이름은 뒤에 붙인다. 상한을 넘으면 가장 오래된 조합을 뺀다. */
export function saveStudioBg3dSurfaceLook(
  current: readonly StudioBg3dSurfaceLook[],
  input: { readonly label: string; readonly color: string; readonly materialId: string | null },
  createId: () => string,
): readonly StudioBg3dSurfaceLook[] {
  const color = normalizeStudioBg3dSurfaceLookColor(input.color);
  const label = visibleLabel(input.label);
  if (!color || label.length === 0) return current;
  const materialId = input.materialId && input.materialId.trim().length > 0
    ? input.materialId.trim().slice(0, 80)
    : null;
  const nextLook: StudioBg3dSurfaceLook = { id: createId(), label, color, materialId };
  const withoutSameName = current.filter((look) => look.label !== label);
  const appended = [...withoutSameName, nextLook];
  return appended.slice(-STUDIO_BG3D_SURFACE_LOOK_LIMIT);
}
