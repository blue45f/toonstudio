import { normalizeStudioBg3dOutput } from "../contracts/studio-bg3d-output-settings";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dToneOutputSettings } from "./studio-bg3d-scene-document-types";

export function serializeStudioBg3dToneClipboard(tone: StudioBg3dToneOutputSettings): string {
  return JSON.stringify({ kind: "toonstudio.bg3d.tone", version: 1, tone });
}

export function parseStudioBg3dToneClipboard(text: string): StudioBg3dToneOutputSettings | null {
  if (text.length > 32_768) return null;
  let decoded: unknown;
  try { decoded = JSON.parse(text); } catch { return null; }
  if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)
    || !("kind" in decoded) || decoded.kind !== "toonstudio.bg3d.tone"
    || !("version" in decoded) || decoded.version !== 1 || !("tone" in decoded)
    || Object.keys(decoded).length !== 3) return null;
  const tone = normalizeStudioBg3dOutput({ tone: decoded.tone }, () => DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line).tone;
  return jsonStructuresEqual(decoded.tone, tone) ? tone : null;
}

/** 누락 필드가 붙여넣기 대상의 이전 값을 상속하지 않도록 끔·기본값도 명시한다. */
export function studioBg3dTonePastePatch(tone: StudioBg3dToneOutputSettings): StudioBg3dToneOutputSettings {
  return { ...tone, distanceDensity: tone.distanceDensity ?? null, waveAmount: tone.waveAmount ?? 0, inkStrength: tone.inkStrength ?? 1 };
}
