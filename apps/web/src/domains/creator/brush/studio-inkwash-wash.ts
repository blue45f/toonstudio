/**
 * Shared InkWash wash — the document of record for `inkwash-pen` / `inkwash-water-brush`.
 *
 * Live overlay and committed `planStudioWetInkBrushReplay` deposit into the same field so a
 * water stroke can wash unfixed pen ink. Konva/DrawNode reconstruction uses the stroke journal.
 */

import {
  STUDIO_INKWASH_FLUID_MAX_DIMENSION,
  createStudioInkwashFluidSession,
  disposeStudioInkwashFluidSession,
  fixStudioInkwashFluid,
  readStudioInkwashFluidCell,
  resizeStudioInkwashFluidSession,
  resolveStudioInkwashFluidDisplay,
  stepStudioInkwashFluid,
  studioInkwashFluidDigest,
  studioInkwashFluidStepParams,
  type StudioInkwashFluidSession,
} from "./studio-inkwash-fluid";

import type { DrawEl } from "../studio-element-model";


export const STUDIO_INKWASH_WASH_KEY = "studio-inkwash-wash" as const;
const INKWASH_WASH_GROW_TILE = 256;
const SIG_F64 = new Float64Array(1);
const SIG_U32 = new Uint32Array(SIG_F64.buffer);

/** 캔버스·문서·레이어별로 수묵 워시 키를 분리한다. 범위가 없으면 기본 키를 유지한다. */
export function resolveStudioInkwashWashScopeKey(scope?: Readonly<{
  documentId?: string | null;
  layerId?: string | null;
  canvasId?: string | null;
}>): string {
  if (!scope) return STUDIO_INKWASH_WASH_KEY;
  const parts = [scope.canvasId, scope.documentId, scope.layerId]
    .filter((part): part is string => typeof part === "string" && part.length > 0);
  return parts.length > 0 ? `${STUDIO_INKWASH_WASH_KEY}:${parts.join("\u001e")}` : STUDIO_INKWASH_WASH_KEY;
}

/** Maximum concurrent wash records kept in memory across page/key epochs (LRU). */
export const STUDIO_INKWASH_WASH_MAX_RECORDS = 8;
/** Maximum total fluid cells (`width * height`) in a single shared wash session (`4096 * 4096`). */
export const STUDIO_INKWASH_WASH_MAX_CELLS =
  STUDIO_INKWASH_FLUID_MAX_DIMENSION * STUDIO_INKWASH_FLUID_MAX_DIMENSION;
/** Maximum stroke journal entries retained per wash record. */
export const STUDIO_INKWASH_WASH_MAX_JOURNAL_ENTRIES = 256;
/** Maximum applied stroke signatures retained per wash record. */
export const STUDIO_INKWASH_WASH_MAX_APPLIED_ENTRIES = 512;

export interface StudioInkwashWash {
  readonly key: string;
  readonly pageEpoch: string | number | null;
  readonly session: StudioInkwashFluidSession;
  /** Document-space origin of field cell (0, 0). */
  readonly originX: number;
  readonly originY: number;
  readonly fieldScale: number;
  readonly journal: readonly DrawEl[];
}

interface StudioInkwashWashRecord {
  key: string;
  pageEpoch: string | number | null;
  session: StudioInkwashFluidSession;
  originX: number;
  originY: number;
  fieldScale: number;
  journal: DrawEl[];
  applied: Map<string, string>;
  displayCache: { revision: number; upload: ReturnType<typeof resolveStudioInkwashFluidDisplay> } | null;
  digestCache: { revision: number; step: number; digest: string } | null;
  lastFixedRevision: number | null;
}

const washes = new Map<string, StudioInkwashWashRecord>();

/**
 * 문서에 한 번이라도 존재했던 수묵 획 id. 오버레이가 pointer-up 에서 정착시킨 획은 지연 커밋이 끝날
 * 때까지 문서에 없으므로, "본 적 없는 id" 는 아직 오지 않은 획이지 지워진 획이 아니다.
 */
export const studioInkwashDocument: { seenIds: ReadonlySet<string> } = { seenIds: new Set() };

/**
 * 지금 원고의 워시를 통째로 빼 둔다. 다른 페이지를 화면 밖에서 그리는 동안 두 페이지의 안료가 섞이지 않게 한다.
 * 돌려준 함수를 부르면 그동안 생긴 워시를 버리고 빼 둔 것을 되돌린다.
 */
export function setAsideStudioInkwashWash(): () => void {
  const kept = [...washes];
  const { seenIds } = studioInkwashDocument;
  washes.clear();
  studioInkwashDocument.seenIds = new Set();
  return () => {
    for (const record of washes.values()) disposeStudioInkwashFluidSession(record.session);
    washes.clear();
    for (const [key, record] of kept) washes.set(key, record);
    studioInkwashDocument.seenIds = seenIds;
  };
}

function snapshot(record: StudioInkwashWashRecord): StudioInkwashWash {
  return {
    key: record.key,
    pageEpoch: record.pageEpoch,
    session: record.session,
    originX: record.originX,
    originY: record.originY,
    fieldScale: record.fieldScale,
    journal: record.journal,
  };
}

export function resetStudioInkwashWash(key: string = STUDIO_INKWASH_WASH_KEY): void {
  const existingRaw = washes.get(key);
  let existing = existingRaw;
  if (existingRaw?.session.wasmSession?.isDisposed()) {
    washes.delete(key);
    disposeStudioInkwashFluidSession(existingRaw.session);
    existing = undefined;
  }
  if (existing) {
    washes.delete(key);
    disposeStudioInkwashFluidSession(existing.session);
  }
}

export function studioInkwashWashRecordCountForTests(): number {
  return washes.size;
}

export function getStudioInkwashWash(
  key: string = STUDIO_INKWASH_WASH_KEY,
): StudioInkwashWash | null {
  const record = washes.get(key);
  if (!record) return null;
  washes.delete(key);
  washes.set(key, record);
  return snapshot(record);
}

export function studioInkwashStrokeSignature(element: DrawEl): string {
  // 문자열 join(",") 대신 IEEE-754 비트 기준 이중 FNV-1a로 O(N)·무할당 해시를 만든다.
  let h1 = 0x811c_9dc5;
  let h2 = 0x0100_0193;
  const feedWord = (word: number): void => {
    const w = word >>> 0;
    h1 = Math.imul(h1 ^ (w & 0xff), 0x0100_0193) >>> 0;
    h1 = Math.imul(h1 ^ ((w >>> 8) & 0xff), 0x0100_0193) >>> 0;
    h1 = Math.imul(h1 ^ ((w >>> 16) & 0xff), 0x0100_0193) >>> 0;
    h1 = Math.imul(h1 ^ (w >>> 24), 0x0100_0193) >>> 0;
    h2 = Math.imul(h2 ^ w, 0x85eb_ca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
    h2 = (Math.imul(h2, 0xc2b2_ae35) + 0x9e37_79b1) >>> 0;
  };
  const feedNumber = (value: number): void => {
    if (Number.isNaN(value)) {
      feedWord(0x7ff8_0000);
      feedWord(0x0000_0000);
      return;
    }
    SIG_F64[0] = value === 0 ? 0 : value;
    feedWord(SIG_U32[0]!);
    feedWord(SIG_U32[1]!);
  };
  const points = element.points;
  const pressures = element.pressures;
  const pressureCount = pressures?.length ?? 0;
  feedWord(points.length);
  for (let i = 0; i < points.length; i += 1) feedNumber(points[i]!);
  feedWord(0xdead_beef);
  feedWord(pressureCount);
  if (pressures) {
    for (let i = 0; i < pressureCount; i += 1) feedNumber(pressures[i]!);
  }
  const digest = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
  return `${element.id}\u001f${element.brush}\u001f${points.length}:${pressureCount}\u001f${digest}`;
}

function alignGrowDimension(current: number, required: number): number {
  const geometric = current > 0 ? Math.ceil((current * 1.5) / INKWASH_WASH_GROW_TILE) * INKWASH_WASH_GROW_TILE : required;
  const aligned = Math.ceil(required / INKWASH_WASH_GROW_TILE) * INKWASH_WASH_GROW_TILE;
  return Math.min(STUDIO_INKWASH_FLUID_MAX_DIMENSION, Math.max(aligned, geometric));
}

function copySession(
  source: StudioInkwashFluidSession,
  target: StudioInkwashFluidSession,
  offsetX: number,
  offsetY: number,
): void {
  const { fluid: src, fixed: srcFixed } = source;
  const { fluid: dst, fixed: dstFixed } = target;
  const dx = Math.round(offsetX);
  const dy = Math.round(offsetY);
  const srcStartX = Math.max(0, -dx);
  const srcStartY = Math.max(0, -dy);
  const copyWidth = Math.min(src.width - srcStartX, dst.width - (srcStartX + dx));
  const copyHeight = Math.min(src.height - srcStartY, dst.height - (srcStartY + dy));
  if (copyWidth > 0 && copyHeight > 0) {
    const dstStartX = srcStartX + dx;
    const len4 = copyWidth * 4;
    for (let row = 0; row < copyHeight; row += 1) {
      const srcRow = (srcStartY + row) * src.width + srcStartX;
      const dstRow = (srcStartY + row + dy) * dst.width + dstStartX;
      dst.wet.set(src.wet.subarray(srcRow, srcRow + copyWidth), dstRow);
      const src4 = srcRow * 4;
      const dst4 = dstRow * 4;
      dst.pigment.set(src.pigment.subarray(src4, src4 + len4), dst4);
      dstFixed.set(srcFixed.subarray(src4, src4 + len4), dst4);
    }
  }
  target.simulationStep = source.simulationStep;
  target.revision = source.revision + 1;
}

export function ensureStudioInkwashWash(input: Readonly<{
  key?: string;
  pageEpoch?: string | number | null;
  originX: number;
  originY: number;
  width: number;
  height: number;
  fieldScale: number;
}>): StudioInkwashWash {
  const key = input.key ?? STUDIO_INKWASH_WASH_KEY;
  const fieldScale = Number.isFinite(input.fieldScale) && input.fieldScale > 0 ? input.fieldScale : 4;
  const inOriginX = Number.isFinite(input.originX) ? input.originX : 0;
  const inOriginY = Number.isFinite(input.originY) ? input.originY : 0;
  let inWidth = Number.isFinite(input.width)
    ? Math.min(STUDIO_INKWASH_FLUID_MAX_DIMENSION, Math.max(8, Math.ceil(input.width)))
    : 8;
  let inHeight = Number.isFinite(input.height)
    ? Math.min(STUDIO_INKWASH_FLUID_MAX_DIMENSION, Math.max(8, Math.ceil(input.height)))
    : 8;
  if (inWidth * inHeight > STUDIO_INKWASH_WASH_MAX_CELLS) {
    const ratio = Math.sqrt(STUDIO_INKWASH_WASH_MAX_CELLS / (inWidth * inHeight));
    inWidth = Math.max(8, Math.floor(inWidth * ratio));
    inHeight = Math.max(8, Math.floor(inHeight * ratio));
  }

  const existingRaw = washes.get(key);
  let existing = existingRaw;
  if (existingRaw?.session.wasmSession?.isDisposed()) {
    washes.delete(key);
    disposeStudioInkwashFluidSession(existingRaw.session);
    existing = undefined;
  }
  if (
    existing
    && (input.pageEpoch === undefined || Object.is(existing.pageEpoch, input.pageEpoch))
    && existing.fieldScale === fieldScale
    && existing.originX <= inOriginX + 1e-9
    && existing.originY <= inOriginY + 1e-9
    && existing.originX + existing.session.fluid.width / existing.fieldScale
      >= inOriginX + inWidth / fieldScale - 1e-9
    && existing.originY + existing.session.fluid.height / existing.fieldScale
      >= inOriginY + inHeight / fieldScale - 1e-9
  ) {
    washes.delete(key);
    washes.set(key, existing);
    return snapshot(existing);
  }

  let originX = inOriginX;
  let originY = inOriginY;
  let width = inWidth;
  let height = inHeight;
  if (existing && Object.is(existing.pageEpoch, input.pageEpoch ?? existing.pageEpoch)
    && existing.fieldScale === fieldScale) {
    const inEndX = inOriginX + inWidth / fieldScale;
    const inEndY = inOriginY + inHeight / fieldScale;
    const unionOriginX = Math.min(existing.originX, inOriginX);
    const unionOriginY = Math.min(existing.originY, inOriginY);
    const unionEndX = Math.max(
      existing.originX + existing.session.fluid.width / fieldScale,
      inEndX,
    );
    const unionEndY = Math.max(
      existing.originY + existing.session.fluid.height / fieldScale,
      inEndY,
    );
    const neededWidth = Math.max(inWidth, Math.ceil((unionEndX - unionOriginX) * fieldScale));
    const neededHeight = Math.max(inHeight, Math.ceil((unionEndY - unionOriginY) * fieldScale));
    let unionWidth = neededWidth > existing.session.fluid.width
      ? alignGrowDimension(existing.session.fluid.width, neededWidth)
      : Math.min(STUDIO_INKWASH_FLUID_MAX_DIMENSION, Math.max(existing.session.fluid.width, neededWidth));
    let unionHeight = neededHeight > existing.session.fluid.height
      ? alignGrowDimension(existing.session.fluid.height, neededHeight)
      : Math.min(STUDIO_INKWASH_FLUID_MAX_DIMENSION, Math.max(existing.session.fluid.height, neededHeight));
    if (unionWidth * unionHeight > STUDIO_INKWASH_WASH_MAX_CELLS) {
      const ratio = Math.sqrt(STUDIO_INKWASH_WASH_MAX_CELLS / (unionWidth * unionHeight));
      unionWidth = Math.max(inWidth, Math.floor(unionWidth * ratio));
      unionHeight = Math.max(inHeight, Math.floor(unionHeight * ratio));
      if (unionWidth * unionHeight > STUDIO_INKWASH_WASH_MAX_CELLS) {
        if (unionWidth > inWidth) {
          unionWidth = Math.max(inWidth, Math.floor(STUDIO_INKWASH_WASH_MAX_CELLS / unionHeight));
        }
        if (unionWidth * unionHeight > STUDIO_INKWASH_WASH_MAX_CELLS && unionHeight > inHeight) {
          unionHeight = Math.max(inHeight, Math.floor(STUDIO_INKWASH_WASH_MAX_CELLS / unionWidth));
        }
      }
    }
    width = unionWidth;
    height = unionHeight;
    originX = unionOriginX;
    originY = unionOriginY;
    // If the capped field cannot span from unionOrigin to the far edge of the active stroke,
    // slide the origin on the integer cell lattice so the active stroke is 100% contained.
    if (originX + width / fieldScale < inEndX - 1e-9) {
      originX = inOriginX - (width - inWidth) / fieldScale;
    }
    if (originY + height / fieldScale < inEndY - 1e-9) {
      originY = inOriginY - (height - inHeight) / fieldScale;
    }
  }

  let session: StudioInkwashFluidSession;
  if (
    existing
    && Object.is(existing.pageEpoch, input.pageEpoch ?? existing.pageEpoch)
    && existing.fieldScale === fieldScale
    && existing.session.wasmSession != null
    && !existing.session.wasmSession.isDisposed()
  ) {
    const offsetX = (existing.originX - originX) * fieldScale;
    const offsetY = (existing.originY - originY) * fieldScale;
    session = resizeStudioInkwashFluidSession(existing.session, width, height, offsetX, offsetY)
      ?? createStudioInkwashFluidSession({ width, height });
    if (session !== existing.session && session.wasmSession !== existing.session.wasmSession) {
      try {
        copySession(existing.session, session, offsetX, offsetY);
      } catch (error) {
        disposeStudioInkwashFluidSession(session);
        throw error;
      }
      disposeStudioInkwashFluidSession(existing.session);
    }
  } else {
    session = createStudioInkwashFluidSession({ width, height });
    if (existing && Object.is(existing.pageEpoch, input.pageEpoch ?? existing.pageEpoch) && existing.fieldScale === fieldScale) {
      const offsetX = (existing.originX - originX) * fieldScale;
      const offsetY = (existing.originY - originY) * fieldScale;
      try {
        copySession(existing.session, session, offsetX, offsetY);
      } catch (error) {
        disposeStudioInkwashFluidSession(session);
        throw error;
      }
    }
    if (existing) disposeStudioInkwashFluidSession(existing.session);
  }

  const sameEpoch = existing != null && Object.is(existing.pageEpoch, input.pageEpoch ?? existing.pageEpoch);
  const record: StudioInkwashWashRecord = {
    key,
    pageEpoch: input.pageEpoch ?? existing?.pageEpoch ?? null,
    session,
    originX,
    originY,
    fieldScale,
    journal: sameEpoch && existing ? existing.journal : [],
    applied: sameEpoch && existing ? existing.applied : new Map(),
    displayCache: null,
    digestCache: null,
    lastFixedRevision: null,
  };
  if (washes.has(key)) {
    washes.delete(key);
  } else if (washes.size >= STUDIO_INKWASH_WASH_MAX_RECORDS) {
    const oldestKey = washes.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = washes.get(oldestKey);
      washes.delete(oldestKey);
      disposeStudioInkwashFluidSession(oldest?.session);
    }
  }
  washes.set(key, record);
  return snapshot(record);
}

export function studioInkwashDocumentToField(
  wash: StudioInkwashWash,
  x: number,
  y: number,
): { readonly x: number; readonly y: number } {
  return {
    x: (x - wash.originX) * wash.fieldScale,
    y: (y - wash.originY) * wash.fieldScale,
  };
}

export function readStudioInkwashWashDocumentCell(
  wash: StudioInkwashWash,
  documentX: number,
  documentY: number,
): ReturnType<typeof readStudioInkwashFluidCell> {
  const field = studioInkwashDocumentToField(wash, documentX, documentY);
  return readStudioInkwashFluidCell(
    wash.session,
    Math.round(field.x),
    Math.round(field.y),
  );
}

export function upsertStudioInkwashWashStroke(
  element: DrawEl,
  key: string = STUDIO_INKWASH_WASH_KEY,
): void {
  const record = washes.get(key);
  if (!record) return;
  const index = record.journal.findIndex((entry) => entry.id === element.id);
  const copy = { ...element, points: [...element.points], pressures: element.pressures ? [...element.pressures] : undefined };
  if (index >= 0) {
    record.journal[index] = copy as DrawEl;
  } else {
    if (record.journal.length >= STUDIO_INKWASH_WASH_MAX_JOURNAL_ENTRIES) {
      record.journal.shift();
    }
    record.journal.push(copy as DrawEl);
  }
}

export function studioInkwashWashNeedsDeposit(
  element: DrawEl,
  key: string = STUDIO_INKWASH_WASH_KEY,
): boolean {
  const record = washes.get(key);
  if (!record) return true;
  return record.applied.get(element.id) !== studioInkwashStrokeSignature(element);
}

export function markStudioInkwashWashDeposited(
  element: DrawEl,
  key: string = STUDIO_INKWASH_WASH_KEY,
): void {
  const record = washes.get(key);
  if (!record) return;
  if (record.applied.has(element.id)) {
    record.applied.delete(element.id);
  } else if (record.applied.size >= STUDIO_INKWASH_WASH_MAX_APPLIED_ENTRIES) {
    const oldestId = record.applied.keys().next().value;
    if (oldestId !== undefined) record.applied.delete(oldestId);
  }
  record.applied.set(element.id, studioInkwashStrokeSignature(element));
}

/**
 * 워시가 지금까지 침착한 획의 (id, 서명) 목록. 문서 대조(reconcile)가 "문서에서 사라졌거나 형태가
 * 바뀐 획이 아직 안료로 남아 있는가"를 판정하는 유일한 입력이다.
 */
export function studioInkwashWashAppliedEntries(
  key: string = STUDIO_INKWASH_WASH_KEY,
): ReadonlyArray<readonly [id: string, signature: string]> {
  const record = washes.get(key);
  if (!record) return [];
  return Array.from(record.applied.entries(), ([id, signature]) => [id, signature] as const);
}

export function stepStudioInkwashWash(
  key: string = STUDIO_INKWASH_WASH_KEY,
  steps: number,
): void {
  const record = washes.get(key);
  if (!record) return;
  stepStudioInkwashFluid(record.session, steps, studioInkwashFluidStepParams());
}

export function commitStudioInkwashWash(
  key: string = STUDIO_INKWASH_WASH_KEY,
): boolean {
  const record = washes.get(key);
  if (!record) return false;
  // 동일한 고정 필드의 committed 재생은 안료/젖음·속도를 바꾸지 않는다.
  // 새 침착·시뮬레이션은 revision을 올리고, 교체/성장한 워시는 기록이 없다.
  if (Number.isSafeInteger(record.session.revision) && record.lastFixedRevision === record.session.revision) return true;
  fixStudioInkwashFluid(record.session);
  record.lastFixedRevision = record.session.revision;
  return true;
}

export function studioInkwashWashDigest(
  key: string = STUDIO_INKWASH_WASH_KEY,
): string | null {
  const record = washes.get(key);
  if (!record) return null;
  const { revision, simulationStep } = record.session;
  if (record.digestCache && record.digestCache.revision === revision && record.digestCache.step === simulationStep) {
    return record.digestCache.digest;
  }
  const digest = studioInkwashFluidDigest(record.session);
  record.digestCache = { revision, step: simulationStep, digest };
  return digest;
}

export function studioInkwashWashDisplay(
  key: string = STUDIO_INKWASH_WASH_KEY,
  clip?: Readonly<{ x: number; y: number; width: number; height: number }>,
) {
  const record = washes.get(key);
  if (!record) return null;
  if (
    !clip
    && record.displayCache
    && record.displayCache.revision === record.session.revision
  ) {
    return record.displayCache.upload;
  }
  const upload = resolveStudioInkwashFluidDisplay(record.session, clip ? { clip } : undefined);
  if (!clip) {
    record.displayCache = { revision: record.session.revision, upload };
  }
  return upload;
}

export function studioInkwashWashVisualOwnerId(
  key: string = STUDIO_INKWASH_WASH_KEY,
): string | null {
  const record = washes.get(key);
  if (!record || record.journal.length === 0) return null;
  return record.journal[record.journal.length - 1]?.id ?? null;
}
