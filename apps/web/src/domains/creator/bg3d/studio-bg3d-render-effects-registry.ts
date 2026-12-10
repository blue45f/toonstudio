import { hasStudioBg3dRenderEffects, parseStudioBg3dRenderEffects, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";

interface Entry { readonly settings: StudioBg3dRenderEffects | null; readonly active: () => boolean }
const scenes = new WeakMap<object, Entry>();
export class StudioBg3dRenderEffectsError extends Error {
  constructor(message: string) { super(message); this.name = "StudioBg3dRenderEffectsError"; }
}

/** 정본 producer만 등록한다. 외부 모델 userData/extras는 실행 설정을 만들 수 없다. */
export function registerStudioBg3dRenderEffects(scene: object, value: StudioBg3dRenderEffects | null): { readonly isCurrent: () => boolean; readonly dispose: () => void } {
  let disposed = false;
  const entry: Entry = { settings: parseStudioBg3dRenderEffects(value), active: () => !disposed };
  scenes.set(scene, entry);
  return { isCurrent: () => !disposed && scenes.get(scene) === entry, dispose() { disposed = true; if (scenes.get(scene) === entry) scenes.delete(scene); } };
}
export function readStudioBg3dRenderEffects(scene: object): StudioBg3dRenderEffects | null {
  const entry = scenes.get(scene);
  return entry?.active() ? entry.settings : null;
}
export function assertStudioBg3dRenderEffectsUnsupported(scene: object, context: string): void {
  if (hasStudioBg3dRenderEffects(readStudioBg3dRenderEffects(scene))) throw new StudioBg3dRenderEffectsError(`${context}에서는 심도·블룸·색 보정을 지원하지 않아요. 효과를 끄거나 WebGL 일반 출력을 선택해 주세요.`);
}
