import { normalizeStudioBg3dMaterialOverride, type StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document";

/** 현재 앱 안에서만 공유한다. 원본 파일·이미지·URL·원격 저장소 접근은 포함하지 않는다. */
let materialClipboard: StudioBg3dMaterialOverride | null = null;
const listeners = new Set<() => void>();
export const readStudioBg3dMaterialClipboard = () => materialClipboard;
export function subscribeStudioBg3dMaterialClipboard(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
export function copyStudioBg3dMaterialSettings(override: StudioBg3dMaterialOverride): boolean {
  const normalized = normalizeStudioBg3dMaterialOverride(override);
  if (!normalized) return false;
  materialClipboard = normalized;
  for (const listener of listeners) listener();
  return true;
}
