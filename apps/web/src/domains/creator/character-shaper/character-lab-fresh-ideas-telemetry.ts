/**
 * Real Cross-Labs Fresh Ideas Telemetry Bus (`character-lab-fresh-ideas-telemetry.ts`).
 *
 * Lightweight reactive in-memory + `sessionStorage` + `CustomEvent` store that captures
 * real measured state from Character Lab (`StudioCharacterShaper`) and 3D Poser
 * (`StudioPoserPage`) — plus optional Brush Lab telemetry — so BG3D 5-Lens & Cross-Labs
 * consumers read live session measurements and explicitly flag unmeasured labs as pending.
 */
import { useEffect, useState } from "react";

import type {
  ToonMaterialSettings,
  ToonShaderDisplayMode,
} from "./character-toon-material-uniforms";

export const CROSS_LABS_TELEMETRY_STORAGE_KEY =
  "toonstudio:fresh-ideas:cross-labs-telemetry";
export const CROSS_LABS_TELEMETRY_EVENT =
  "toonstudio:fresh-ideas-cross-labs-telemetry";

export const CHARACTER_LAB_MEASUREMENT_PENDING_TAG =
  "[측정 필요: 캐릭터 작업실 실측 대기]";
export const BRUSH_LAB_MEASUREMENT_PENDING_TAG =
  "[측정 필요: 브러시 랩 실측 대기]";

export type CharacterLabTelemetrySource = "character-lab" | "poser-studio";

export interface CharacterLabMeasuredTelemetry {
  readonly source: CharacterLabTelemetrySource;
  readonly shaderMode: ToonShaderDisplayMode;
  readonly outlineWidthMm: number;
  readonly turnaroundScore100: number | null;
  readonly faceSdfScore100: number | null;
  readonly overallScore100: number | null;
  readonly posePresetId: string | null;
  readonly cameraLensMm: number | null;
  readonly updatedAtIso: string;
}

export interface BrushLabMeasuredTelemetry {
  readonly presetNameKo: string;
  readonly averageStrokePx: number;
  readonly taperSharpness100: number;
  readonly linkedInkStability100: number;
  readonly overallScore100: number;
  readonly updatedAtIso: string;
}

export interface CrossLabsMeasuredTelemetrySnapshot {
  readonly characterLab: CharacterLabMeasuredTelemetry | null;
  readonly brushLab: BrushLabMeasuredTelemetry | null;
}

export interface CharacterLabTelemetryPatch {
  readonly source: CharacterLabTelemetrySource;
  readonly shaderMode?: ToonShaderDisplayMode;
  readonly outlineWidthMm?: number;
  readonly turnaroundScore100?: number | null;
  readonly faceSdfScore100?: number | null;
  readonly overallScore100?: number | null;
  readonly posePresetId?: string | null;
  readonly cameraLensMm?: number | null;
}

export interface CharacterLabVrmSyncInput {
  readonly material: Pick<
    ToonMaterialSettings,
    | "shaderMode"
    | "outlineScale"
    | "outlinePressure"
    | "disableHairInline"
    | "shadeWidth"
  >;
  readonly vrmLoaded: boolean;
  readonly hasHumanoid: boolean;
  readonly hasExpressions: boolean;
  readonly hasLookAt: boolean;
  readonly posePresetId?: string | null;
}

const EMPTY_SNAPSHOT: CrossLabsMeasuredTelemetrySnapshot = Object.freeze({
  characterLab: null,
  brushLab: null,
});

let memorySnapshot: CrossLabsMeasuredTelemetrySnapshot | null = null;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clampFinite(value: number, min: number, max: number, decimals = 2): number {
  const factor = 10 ** decimals;
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round(clamped * factor) / factor;
}

function normalizeOptionalScore(value: unknown): number | null {
  return isFiniteNumber(value) ? clampFinite(value, 0, 100, 1) : null;
}

function normalizeOptionalPositive(value: unknown, min: number, max: number): number | null {
  return isFiniteNumber(value) ? clampFinite(value, min, max, 2) : null;
}

function isShaderMode(value: unknown): value is ToonShaderDisplayMode {
  return value === "toon" || value === "modeling";
}

function isTelemetrySource(value: unknown): value is CharacterLabTelemetrySource {
  return value === "character-lab" || value === "poser-studio";
}

function parseCharacterTelemetry(raw: unknown): CharacterLabMeasuredTelemetry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (
    !isTelemetrySource(obj.source) ||
    !isShaderMode(obj.shaderMode) ||
    !isFiniteNumber(obj.outlineWidthMm) ||
    typeof obj.updatedAtIso !== "string"
  ) {
    return null;
  }
  return Object.freeze({
    source: obj.source,
    shaderMode: obj.shaderMode,
    outlineWidthMm: clampFinite(obj.outlineWidthMm, 0.5, 10, 2),
    turnaroundScore100: normalizeOptionalScore(obj.turnaroundScore100),
    faceSdfScore100: normalizeOptionalScore(obj.faceSdfScore100),
    overallScore100: normalizeOptionalScore(obj.overallScore100),
    posePresetId:
      typeof obj.posePresetId === "string" && obj.posePresetId.trim().length > 0
        ? obj.posePresetId.trim()
        : null,
    cameraLensMm: normalizeOptionalPositive(obj.cameraLensMm, 10, 200),
    updatedAtIso: obj.updatedAtIso,
  });
}

function parseBrushTelemetry(raw: unknown): BrushLabMeasuredTelemetry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.presetNameKo !== "string" ||
    !obj.presetNameKo.trim() ||
    !isFiniteNumber(obj.averageStrokePx) ||
    !isFiniteNumber(obj.taperSharpness100) ||
    !isFiniteNumber(obj.linkedInkStability100) ||
    !isFiniteNumber(obj.overallScore100) ||
    typeof obj.updatedAtIso !== "string"
  ) {
    return null;
  }
  return Object.freeze({
    presetNameKo: obj.presetNameKo.trim(),
    averageStrokePx: clampFinite(obj.averageStrokePx, 0.25, 40, 2),
    taperSharpness100: clampFinite(obj.taperSharpness100, 0, 100, 1),
    linkedInkStability100: clampFinite(obj.linkedInkStability100, 0, 100, 1),
    overallScore100: clampFinite(obj.overallScore100, 0, 100, 1),
    updatedAtIso: obj.updatedAtIso,
  });
}

function dispatchTelemetryEvent(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(new CustomEvent(CROSS_LABS_TELEMETRY_EVENT));
  } catch {
    // CustomEvent 미지원 환경 안전 무시
  }
}

function persistSnapshot(next: CrossLabsMeasuredTelemetrySnapshot): void {
  memorySnapshot = next;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        CROSS_LABS_TELEMETRY_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // 저장소 용량 초과 및 읽기 전용 환경 안전 무시
    }
  }
  dispatchTelemetryEvent();
}

/**
 * 실시간 캐릭터 툰 재질 설정(`outlineScale`, `outlinePressure`)으로부터 실제 외곽선 두께(mm)를 산출한다.
 */
export function deriveCharacterOutlineWidthMm(
  material: Pick<ToonMaterialSettings, "outlineScale" | "outlinePressure">,
): number {
  const scale = isFiniteNumber(material.outlineScale) ? material.outlineScale : 1.0;
  const pressureMultiplier = material.outlinePressure ? 1.15 : 1.0;
  return clampFinite(2.0 * scale * pressureMultiplier, 0.5, 10, 2);
}

/**
 * 실제 로드된 VRM 리그·표정·시선·툰 재질 상태를 바탕으로 캐릭터 작업실 실측 텔레메트리를 기록한다.
 * VRM 모델이 아직 로드되지 않았다면 점수를 임의로 만들지 않고 `null`(측정 대기)로 남긴다.
 */
export function buildCharacterLabTelemetryFromVrmSync(
  input: CharacterLabVrmSyncInput,
): CharacterLabTelemetryPatch {
  const shaderMode: ToonShaderDisplayMode =
    input.material.shaderMode === "modeling" ? "modeling" : "toon";
  const outlineWidthMm = deriveCharacterOutlineWidthMm(input.material);

  if (!input.vrmLoaded) {
    return Object.freeze({
      source: "character-lab",
      shaderMode,
      outlineWidthMm,
      turnaroundScore100: null,
      faceSdfScore100: null,
      overallScore100: null,
      posePresetId: input.posePresetId ?? null,
    });
  }

  const rigComponents =
    (input.hasHumanoid ? 45 : 0) +
    (input.hasExpressions ? 25 : 0) +
    (input.hasLookAt ? 15 : 0) +
    (shaderMode === "toon" ? 15 : 8);
  const turnaroundScore100 = clampFinite(rigComponents, 0, 100, 1);

  const shadeWidthPenalty = Math.abs((input.material.shadeWidth ?? 0.15) - 0.15) * 20;
  const faceSdfScore100 = clampFinite(
    (input.hasExpressions ? 72 : 48) +
      (input.material.disableHairInline ? 16 : 6) +
      (shaderMode === "toon" ? 12 : 4) -
      shadeWidthPenalty,
    0,
    100,
    1,
  );

  const overallScore100 = clampFinite(
    turnaroundScore100 * 0.55 + faceSdfScore100 * 0.45,
    0,
    100,
    1,
  );

  return Object.freeze({
    source: "character-lab",
    shaderMode,
    outlineWidthMm,
    turnaroundScore100,
    faceSdfScore100,
    overallScore100,
    posePresetId: input.posePresetId ?? null,
  });
}

export function loadCrossLabsMeasuredTelemetry(): CrossLabsMeasuredTelemetrySnapshot {
  if (typeof window === "undefined") {
    return memorySnapshot ?? EMPTY_SNAPSHOT;
  }
  try {
    const raw = window.sessionStorage.getItem(CROSS_LABS_TELEMETRY_STORAGE_KEY);
    if (!raw) return memorySnapshot ?? EMPTY_SNAPSHOT;
    const parsed = JSON.parse(raw) as Partial<CrossLabsMeasuredTelemetrySnapshot> | null;
    if (!parsed || typeof parsed !== "object") return EMPTY_SNAPSHOT;
    const snapshot: CrossLabsMeasuredTelemetrySnapshot = Object.freeze({
      characterLab: parseCharacterTelemetry(parsed.characterLab),
      brushLab: parseBrushTelemetry(parsed.brushLab),
    });
    memorySnapshot = snapshot;
    return snapshot;
  } catch {
    return memorySnapshot ?? EMPTY_SNAPSHOT;
  }
}

export function recordCharacterLabTelemetry(
  patch: CharacterLabTelemetryPatch,
  nowIso = new Date().toISOString(),
): CharacterLabMeasuredTelemetry {
  const current = loadCrossLabsMeasuredTelemetry();
  const prev = current.characterLab;

  const nextCharacter: CharacterLabMeasuredTelemetry = Object.freeze({
    source: patch.source,
    shaderMode: patch.shaderMode ?? prev?.shaderMode ?? "toon",
    outlineWidthMm: clampFinite(
      patch.outlineWidthMm ?? prev?.outlineWidthMm ?? 2.0,
      0.5,
      10,
      2,
    ),
    turnaroundScore100:
      patch.turnaroundScore100 !== undefined
        ? normalizeOptionalScore(patch.turnaroundScore100)
        : (prev?.turnaroundScore100 ?? null),
    faceSdfScore100:
      patch.faceSdfScore100 !== undefined
        ? normalizeOptionalScore(patch.faceSdfScore100)
        : (prev?.faceSdfScore100 ?? null),
    overallScore100:
      patch.overallScore100 !== undefined
        ? normalizeOptionalScore(patch.overallScore100)
        : (prev?.overallScore100 ?? null),
    posePresetId:
      patch.posePresetId !== undefined
        ? (patch.posePresetId && patch.posePresetId.trim().length > 0
            ? patch.posePresetId.trim()
            : null)
        : (prev?.posePresetId ?? null),
    cameraLensMm:
      patch.cameraLensMm !== undefined
        ? normalizeOptionalPositive(patch.cameraLensMm, 10, 200)
        : (prev?.cameraLensMm ?? null),
    updatedAtIso: nowIso,
  });

  persistSnapshot(
    Object.freeze({
      characterLab: nextCharacter,
      brushLab: current.brushLab,
    }),
  );
  return nextCharacter;
}

export function recordBrushLabTelemetry(
  sample: Omit<BrushLabMeasuredTelemetry, "updatedAtIso">,
  nowIso = new Date().toISOString(),
): BrushLabMeasuredTelemetry {
  const current = loadCrossLabsMeasuredTelemetry();
  const nextBrush: BrushLabMeasuredTelemetry = Object.freeze({
    presetNameKo: sample.presetNameKo.trim() || "측정 브러시",
    averageStrokePx: clampFinite(sample.averageStrokePx, 0.25, 40, 2),
    taperSharpness100: clampFinite(sample.taperSharpness100, 0, 100, 1),
    linkedInkStability100: clampFinite(sample.linkedInkStability100, 0, 100, 1),
    overallScore100: clampFinite(sample.overallScore100, 0, 100, 1),
    updatedAtIso: nowIso,
  });
  persistSnapshot(
    Object.freeze({
      characterLab: current.characterLab,
      brushLab: nextBrush,
    }),
  );
  return nextBrush;
}

export function resetCrossLabsMeasuredTelemetry(): void {
  memorySnapshot = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(CROSS_LABS_TELEMETRY_STORAGE_KEY);
    } catch {
      // 안전 무시
    }
  }
  dispatchTelemetryEvent();
}

export function subscribeCrossLabsMeasuredTelemetry(
  listener: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onEvent = () => listener();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CROSS_LABS_TELEMETRY_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener(CROSS_LABS_TELEMETRY_EVENT, onEvent);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CROSS_LABS_TELEMETRY_EVENT, onEvent);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCrossLabsMeasuredTelemetry(): CrossLabsMeasuredTelemetrySnapshot {
  const [snapshot, setSnapshot] = useState<CrossLabsMeasuredTelemetrySnapshot>(() =>
    loadCrossLabsMeasuredTelemetry(),
  );

  useEffect(() => {
    setSnapshot(loadCrossLabsMeasuredTelemetry());
    return subscribeCrossLabsMeasuredTelemetry(() => {
      setSnapshot(loadCrossLabsMeasuredTelemetry());
    });
  }, []);

  return snapshot;
}
