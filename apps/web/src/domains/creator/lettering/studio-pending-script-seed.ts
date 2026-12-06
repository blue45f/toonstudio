/**
 * Fresh Ideas · 콘티 디렉터 -> 스토리 에디터(`[컷 N]` 캔버스 말풍선·연출선·조명 분위기·사선 프레임 시드) 세션 핸드오프 브리지.
 */
import type { BubbleReflowLocale } from "./multilingual-bubble-reflow-solver";
import type { SpeakerAnchorPreset } from "./studio-bubble-viewport-tail-snap";
import {
  isValidLightingPresetId,
  type CutLightingAtmospherePresetId,
} from "./studio-cut-lighting-atmosphere-seed";
import {
  isValidGutterTransitionPresetId,
  type CutGutterTransitionPresetId,
} from "./studio-cut-gutter-transition-seed";
import {
  isValidSlantPresetId,
  type CutPanelSlantPresetId,
} from "./studio-cut-panel-slant-gutter-seed";
import {
  isValidKineticPresetId,
  type CutKineticPresetId,
} from "./studio-kinetic-lines-seed";
import { isValidSfxPresetId } from "./studio-sfx-shot-curve-seed";
import { TEXT_PATH_SHAPES, type TextPathShape } from "./studio-text-path";

export const STUDIO_PENDING_SCRIPT_SEED_KEY = "toonstudio:pending-script-seed";
export const STUDIO_PENDING_SCRIPT_SEED_EVENT = "toonstudio:pending-script-seed-updated";

export interface PendingStudioScriptSeedPayload {
  readonly targetWorkId?: string;
  readonly publicTemplate?: true;
  readonly packetId: string;
  readonly sourceLabelKo: string;
  readonly scriptText: string;
  readonly cutCount: number;
  readonly dialogueCount: number;
  readonly stagedAtIso: string;
  readonly sfxPresetByCut?: Readonly<Record<number, string>>;
  readonly sfxShapeByCut?: Readonly<Record<number, TextPathShape>>;
  readonly kineticPresetByCut?: Readonly<Record<number, CutKineticPresetId>>;
  readonly autoKineticLines?: boolean;
  readonly lightingPresetByCut?: Readonly<Record<number, CutLightingAtmospherePresetId>>;
  readonly autoLightingAtmosphere?: boolean;
  readonly slantPresetByCut?: Readonly<Record<number, CutPanelSlantPresetId>>;
  readonly autoPanelSlantGutter?: boolean;
  readonly gutterTransitionByCut?: Readonly<Record<number, CutGutterTransitionPresetId>>;
  readonly autoGutterTransition?: boolean;
  readonly speakerAnchorPresetByCut?: Readonly<Record<number, SpeakerAnchorPreset>>;
  readonly locale?: BubbleReflowLocale;
  readonly jaTategaki?: boolean;
  readonly cutCountOption?: 3 | 4;
}

let memoryFallbackSeed: PendingStudioScriptSeedPayload | null = null;
const scopedFallbackSeeds = new Map<string, PendingStudioScriptSeedPayload>();
const SCOPED_KEY_PREFIX = `${STUDIO_PENDING_SCRIPT_SEED_KEY}:scope:`;
const publicSeedKey = `${SCOPED_KEY_PREFIX}public`;
const workSeedKey = (workId: string) => `${SCOPED_KEY_PREFIX}work:${encodeURIComponent(workId)}`;
const documentTarget = (workId?: string) => {
  const target = workId?.trim();
  return target && target !== "active-studio-workspace" ? target : undefined;
};
const isExplicitPublic = (seed: PendingStudioScriptSeedPayload) =>
  !seed.targetWorkId && seed.publicTemplate === true;

const VALID_LOCALES = new Set<string>(["ko", "en", "ja", "es"]);

const VALID_PRESETS = new Set<string>([
  "dialogue-alternating",
  "left",
  "center-closeup",
  "right",
  "chorus-dual",
]);

function sanitizeLocale(raw: unknown): BubbleReflowLocale | undefined {
  return typeof raw === "string" && VALID_LOCALES.has(raw) ? (raw as BubbleReflowLocale) : undefined;
}

function sanitizeCutCountOption(raw: unknown): 3 | 4 | undefined {
  return raw === 3 || raw === 4 ? raw : undefined;
}

function sanitizePresetMap(
  raw: unknown,
): Readonly<Record<number, SpeakerAnchorPreset>> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<number, SpeakerAnchorPreset> = {};
  let hasAny = false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cutNum = Number.parseInt(k, 10);
    if (Number.isInteger(cutNum) && cutNum > 0 && typeof v === "string" && VALID_PRESETS.has(v)) {
      out[cutNum] = v as SpeakerAnchorPreset;
      hasAny = true;
    }
  }
  return hasAny ? Object.freeze(out) : undefined;
}

const ALLOWED_SFX_SHAPES = new Set<string>(TEXT_PATH_SHAPES.map(({ id }) => id));

function sanitizeCutMap<T extends string>(raw: unknown, isAllowed: (value: unknown) => value is T) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const result: Record<number, T> = {};
  for (const [key, value] of Object.entries(raw)) {
    const cut = Number(key);
    if (Number.isSafeInteger(cut) && cut > 0 && String(cut) === key && isAllowed(value)) result[cut] = value;
  }
  return Object.keys(result).length > 0 ? Object.freeze(result) : undefined;
}

function sanitizeSfxShape(value: unknown): value is TextPathShape {
  return typeof value === "string" && ALLOWED_SFX_SHAPES.has(value);
}

function isValidPayload(value: unknown): value is PendingStudioScriptSeedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.packetId === "string" &&
    typeof rec.sourceLabelKo === "string" &&
    typeof rec.scriptText === "string" &&
    rec.scriptText.trim().length > 0 &&
    typeof rec.cutCount === "number" &&
    typeof rec.dialogueCount === "number" &&
    typeof rec.stagedAtIso === "string"
  );
}

function getSafeSessionStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function stagePendingStudioScriptSeed(
  input: Omit<PendingStudioScriptSeedPayload, "stagedAtIso"> & { readonly stagedAtIso?: string },
  storage?: Storage | null,
): PendingStudioScriptSeedPayload {
  const sanitizedPresets = sanitizePresetMap(input.speakerAnchorPresetByCut);
  const sanitizedKinetic = sanitizeCutMap(input.kineticPresetByCut, isValidKineticPresetId);
  const sanitizedLighting = sanitizeCutMap(input.lightingPresetByCut, isValidLightingPresetId);
  const sanitizedSlant = sanitizeCutMap(input.slantPresetByCut, isValidSlantPresetId);
  const sanitizedTransition = sanitizeCutMap(input.gutterTransitionByCut, isValidGutterTransitionPresetId);
  const sanitizedLocale = sanitizeLocale(input.locale);
  const sanitizedCutCountOption = sanitizeCutCountOption(input.cutCountOption);
  const sanitizedJaTategaki =
    typeof input.jaTategaki === "boolean"
      ? input.jaTategaki
      : sanitizedLocale === "ja"
        ? true
        : undefined;
  const targetWorkId = input.targetWorkId?.trim();
  const payload: PendingStudioScriptSeedPayload = Object.freeze({
    ...(targetWorkId ? { targetWorkId } : input.publicTemplate ? { publicTemplate: true } : {}),
    packetId: input.packetId.trim() || "conti-seed",
    sourceLabelKo: input.sourceLabelKo.trim() || "리믹스 콘티 시드",
    scriptText: input.scriptText,
    sfxPresetByCut: sanitizeCutMap(input.sfxPresetByCut, isValidSfxPresetId),
    sfxShapeByCut: sanitizeCutMap(input.sfxShapeByCut, sanitizeSfxShape),
    ...(sanitizedKinetic ? { kineticPresetByCut: sanitizedKinetic } : {}),
    ...(typeof input.autoKineticLines === "boolean" ? { autoKineticLines: input.autoKineticLines } : {}),
    ...(sanitizedLighting ? { lightingPresetByCut: sanitizedLighting } : {}),
    ...(typeof input.autoLightingAtmosphere === "boolean"
      ? { autoLightingAtmosphere: input.autoLightingAtmosphere }
      : {}),
    ...(sanitizedSlant ? { slantPresetByCut: sanitizedSlant } : {}),
    ...(typeof input.autoPanelSlantGutter === "boolean"
      ? { autoPanelSlantGutter: input.autoPanelSlantGutter }
      : {}),
    ...(sanitizedTransition ? { gutterTransitionByCut: sanitizedTransition } : {}),
    ...(typeof input.autoGutterTransition === "boolean"
      ? { autoGutterTransition: input.autoGutterTransition }
      : {}),
    cutCount: Math.max(1, Math.floor(input.cutCount)),
    dialogueCount: Math.max(0, Math.floor(input.dialogueCount)),
    stagedAtIso: input.stagedAtIso ?? new Date().toISOString(),
    ...(sanitizedPresets ? { speakerAnchorPresetByCut: sanitizedPresets } : {}),
    ...(sanitizedLocale ? { locale: sanitizedLocale } : {}),
    ...(sanitizedJaTategaki !== undefined ? { jaTategaki: sanitizedJaTategaki } : {}),
    ...(sanitizedCutCountOption ? { cutCountOption: sanitizedCutCountOption } : {}),
  });

  memoryFallbackSeed = payload;
  const targetStorage = getSafeSessionStorage(storage);
  const scopedKey = targetWorkId && documentTarget(targetWorkId)
    ? workSeedKey(targetWorkId) : isExplicitPublic(payload) ? publicSeedKey : undefined;
  const serialized = JSON.stringify(payload);
  if (scopedKey) {
    scopedFallbackSeeds.set(scopedKey, payload);
    try {
      if (targetStorage) {
        targetStorage.setItem(scopedKey, serialized);
        scopedFallbackSeeds.delete(scopedKey);
      }
    } catch {
      // A storage quota error still preserves this work's seed in memory.
    }
  }
  try {
    targetStorage?.setItem(STUDIO_PENDING_SCRIPT_SEED_KEY, serialized);
  } catch {
    // 저장 용량 제한 시 메모리 폴백으로 유지
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(STUDIO_PENDING_SCRIPT_SEED_EVENT, { detail: payload }));
  }

  return payload;
}

function readPendingSeed(key: string, targetStorage: Storage | null): PendingStudioScriptSeedPayload | null {
  try {
    const raw = targetStorage?.getItem(key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidPayload(parsed)) {
        const rawRec = parsed as {
          speakerAnchorPresetByCut?: unknown;
          locale?: unknown;
          jaTategaki?: unknown;
          sfxPresetByCut?: unknown;
          sfxShapeByCut?: unknown;
          kineticPresetByCut?: unknown;
          autoKineticLines?: unknown;
          lightingPresetByCut?: unknown;
          autoLightingAtmosphere?: unknown;
          slantPresetByCut?: unknown;
          autoPanelSlantGutter?: unknown;
          gutterTransitionByCut?: unknown;
          autoGutterTransition?: unknown;
          cutCountOption?: unknown;
        };
        const sanitizedPresets = sanitizePresetMap(rawRec.speakerAnchorPresetByCut);
        const sanitizedKinetic = sanitizeCutMap(rawRec.kineticPresetByCut, isValidKineticPresetId);
        const sanitizedLighting = sanitizeCutMap(
          rawRec.lightingPresetByCut,
          isValidLightingPresetId,
        );
        const sanitizedSlant = sanitizeCutMap(rawRec.slantPresetByCut, isValidSlantPresetId);
        const sanitizedTransition = sanitizeCutMap(
          rawRec.gutterTransitionByCut,
          isValidGutterTransitionPresetId,
        );
        const sanitizedLocale = sanitizeLocale(rawRec.locale);
        const sanitizedCutCountOption = sanitizeCutCountOption(rawRec.cutCountOption);
        const sanitizedJaTategaki =
          typeof rawRec.jaTategaki === "boolean" ? rawRec.jaTategaki : undefined;
        return {
          ...(typeof parsed.targetWorkId === "string" && parsed.targetWorkId.trim()
            ? { targetWorkId: parsed.targetWorkId.trim() }
            : parsed.publicTemplate === true ? { publicTemplate: true as const } : {}),
          packetId: parsed.packetId,
          sourceLabelKo: parsed.sourceLabelKo,
          scriptText: parsed.scriptText,
          cutCount: parsed.cutCount,
          dialogueCount: parsed.dialogueCount,
          stagedAtIso: parsed.stagedAtIso,
          ...(sanitizedPresets ? { speakerAnchorPresetByCut: sanitizedPresets } : {}),
          sfxPresetByCut: sanitizeCutMap(rawRec.sfxPresetByCut, isValidSfxPresetId),
          sfxShapeByCut: sanitizeCutMap(rawRec.sfxShapeByCut, sanitizeSfxShape),
          ...(sanitizedKinetic ? { kineticPresetByCut: sanitizedKinetic } : {}),
          ...(typeof rawRec.autoKineticLines === "boolean"
            ? { autoKineticLines: rawRec.autoKineticLines }
            : {}),
          ...(sanitizedLighting ? { lightingPresetByCut: sanitizedLighting } : {}),
          ...(typeof rawRec.autoLightingAtmosphere === "boolean"
            ? { autoLightingAtmosphere: rawRec.autoLightingAtmosphere }
            : {}),
          ...(sanitizedSlant ? { slantPresetByCut: sanitizedSlant } : {}),
          ...(typeof rawRec.autoPanelSlantGutter === "boolean"
            ? { autoPanelSlantGutter: rawRec.autoPanelSlantGutter }
            : {}),
          ...(sanitizedTransition ? { gutterTransitionByCut: sanitizedTransition } : {}),
          ...(typeof rawRec.autoGutterTransition === "boolean"
            ? { autoGutterTransition: rawRec.autoGutterTransition }
            : {}),
          ...(sanitizedLocale ? { locale: sanitizedLocale } : {}),
          ...(sanitizedJaTategaki !== undefined ? { jaTategaki: sanitizedJaTategaki } : {}),
          ...(sanitizedCutCountOption ? { cutCountOption: sanitizedCutCountOption } : {}),
        };
      }
    }
  } catch {
    // 손상된 세션 항목은 무시하고 메모리 폴백 확인
  }
  return null;
}

export function peekPendingStudioScriptSeed(storage?: Storage | null): PendingStudioScriptSeedPayload | null {
  return readPendingSeed(STUDIO_PENDING_SCRIPT_SEED_KEY, getSafeSessionStorage(storage)) ?? memoryFallbackSeed;
}

function notifySeedCleared(): void {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(STUDIO_PENDING_SCRIPT_SEED_EVENT, { detail: null }));
  }
}

export function clearPendingStudioScriptSeed(storage?: Storage | null): void {
  memoryFallbackSeed = null;
  scopedFallbackSeeds.clear();
  const targetStorage = getSafeSessionStorage(storage);
  try {
    if (targetStorage) {
      for (let index = targetStorage.length - 1; index >= 0; index--) {
        const key = targetStorage.key(index);
        if (key?.startsWith(SCOPED_KEY_PREFIX)) targetStorage.removeItem(key);
      }
      targetStorage.removeItem(STUDIO_PENDING_SCRIPT_SEED_KEY);
    }
  } catch {
    // Storage may be disabled.
  }
  notifySeedCleared();
}

export function consumePendingStudioScriptSeed(
  storage?: Storage | null,
): PendingStudioScriptSeedPayload | null {
  const current = peekPendingStudioScriptSeed(storage);
  if (current) {
    clearPendingStudioScriptSeed(storage);
  }
  return current;
}

/** Open-document consumers must use the scoped API; only explicitly public templates are portable. */
export function peekPendingStudioScriptSeedForWork(
  workId?: string,
  storage?: Storage | null,
): PendingStudioScriptSeedPayload | null {
  const target = documentTarget(workId);
  const targetStorage = getSafeSessionStorage(storage);
  const readScoped = (key: string) => scopedFallbackSeeds.get(key) ?? readPendingSeed(key, targetStorage);
  const own = target ? readScoped(workSeedKey(target)) : null;
  if (own && own.targetWorkId === target) return own;
  const legacy = peekPendingStudioScriptSeed(storage);
  if (target && legacy?.targetWorkId === target) return legacy;
  const publicSeed = readScoped(publicSeedKey);
  if (publicSeed && isExplicitPublic(publicSeed)) return publicSeed;
  return legacy && isExplicitPublic(legacy) ? legacy : null;
}

export function consumePendingStudioScriptSeedForWork(
  workId?: string,
  storage?: Storage | null,
): PendingStudioScriptSeedPayload | null {
  const seed = peekPendingStudioScriptSeedForWork(workId, storage);
  if (!seed) return null;
  const key = seed.targetWorkId ? workSeedKey(seed.targetWorkId) : publicSeedKey;
  scopedFallbackSeeds.delete(key);
  // Consuming a replacement must also discard any older legacy copy of this same queue.
  const isSameQueue = (other: PendingStudioScriptSeedPayload | null) =>
    other !== null && (seed.targetWorkId ? other.targetWorkId === seed.targetWorkId : isExplicitPublic(other));
  if (isSameQueue(memoryFallbackSeed)) memoryFallbackSeed = null;
  const targetStorage = getSafeSessionStorage(storage);
  try {
    targetStorage?.removeItem(key);
    if (isSameQueue(readPendingSeed(STUDIO_PENDING_SCRIPT_SEED_KEY, targetStorage))) {
      targetStorage?.removeItem(STUDIO_PENDING_SCRIPT_SEED_KEY);
    }
  } catch {
    // In-memory consumption also works when storage is unavailable.
  }
  notifySeedCleared();
  return seed;
}
