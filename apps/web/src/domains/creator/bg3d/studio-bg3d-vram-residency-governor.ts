/**
 * `glbforge` 4대 성능 프로필 연동 VRAM 레지던시 거버너 및
 * Zero-Copy 4K 헤일로 타일 리드백 슬랩 아레나 풀 · 무이음새 스티칭 모듈.
 *
 * - 4대 프로필 예산(`desktop-hero` 256MiB, `mobile-hero` 128MiB,
 *   `product-configurator` 128MiB, `webtoon-scene-cluster` 32MiB)에 맞춰
 *   `kernel.planVramResidencyActions(...)`로 텍스처별 `KeepFull | CompressBc1 | DownsampleMip | Evict`를 산출한다.
 * - 4K/고해상도 타일 캡처 시 RGBA 슬랩 버퍼를 재사용하고 `kernel.stitchHaloTileRgba(...)`로 무이음새 합성한다.
 */

import {
  SCENE3D_VRAM_ACTION,
  getReadyScene3dWasmKernel,
  type Scene3dRgbaBytes,
  type Scene3dWasmBackend,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

export type StudioBg3dGlbForgeProfileId =
  | "desktop-hero"
  | "mobile-hero"
  | "product-configurator"
  | "webtoon-scene-cluster";

export type StudioBg3dVramActionName = "KeepFull" | "CompressBc1" | "DownsampleMip" | "Evict";
export type StudioBg3dVramGovernorBackend = Scene3dWasmBackend | "ts-reference";

export interface StudioBg3dGlbForgeVramProfile {
  readonly id: StudioBg3dGlbForgeProfileId;
  readonly labelKo: string;
  readonly maxTriangles: number;
  readonly maxDrawCalls: number;
  readonly maxTextureDimension: number;
  readonly maxTextureBytes: number;
  readonly maxTextureVramBytes: number;
  readonly maxFileBytes: number;
  readonly maxMaterials: number;
}

const MIB = 1024 * 1024;
const FAR_MIP_DISTANCE_M = 15;

/** `glbforge` 4대 공식 성능 프로필(텍스처 VRAM 예산 포함). */
export const STUDIO_BG3D_GLBFORGE_VRAM_PROFILES: Readonly<
  Record<StudioBg3dGlbForgeProfileId, StudioBg3dGlbForgeVramProfile>
> = Object.freeze({
  "desktop-hero": Object.freeze({
    id: "desktop-hero",
    labelKo: "데스크톱 히어로 (VRAM 256MiB · 4K 텍스처)",
    maxTriangles: 500_000,
    maxDrawCalls: 8,
    maxTextureDimension: 4096,
    maxTextureBytes: 12 * MIB,
    maxTextureVramBytes: 256 * MIB,
    maxFileBytes: 20 * MIB,
    maxMaterials: 4,
  }),
  "mobile-hero": Object.freeze({
    id: "mobile-hero",
    labelKo: "모바일 히어로 (VRAM 128MiB · 2K 텍스처)",
    maxTriangles: 150_000,
    maxDrawCalls: 4,
    maxTextureDimension: 2048,
    maxTextureBytes: 4 * MIB,
    maxTextureVramBytes: 128 * MIB,
    maxFileBytes: 6 * MIB,
    maxMaterials: 2,
  }),
  "product-configurator": Object.freeze({
    id: "product-configurator",
    labelKo: "소품 컨피규레이터 (VRAM 128MiB · 2K 텍스처)",
    maxTriangles: 250_000,
    maxDrawCalls: 12,
    maxTextureDimension: 2048,
    maxTextureBytes: 8 * MIB,
    maxTextureVramBytes: 128 * MIB,
    maxFileBytes: 12 * MIB,
    maxMaterials: 8,
  }),
  "webtoon-scene-cluster": Object.freeze({
    id: "webtoon-scene-cluster",
    labelKo: "웹툰 배경 클러스터 (VRAM 32MiB · 1K 텍스처)",
    maxTriangles: 40_000,
    maxDrawCalls: 2,
    maxTextureDimension: 1024,
    maxTextureBytes: 2 * MIB,
    maxTextureVramBytes: 32 * MIB,
    maxFileBytes: 2 * MIB,
    maxMaterials: 3,
  }),
});

export interface StudioBg3dVramTextureEntry {
  readonly id: string;
  readonly bytes: number;
  readonly distanceMeters: number;
  readonly visible: boolean;
  readonly lastUsedTick: number;
  readonly pinned?: boolean;
}

export interface StudioBg3dVramTextureDecision {
  readonly id: string;
  readonly actionCode: number;
  readonly action: StudioBg3dVramActionName;
  readonly originalBytes: number;
  readonly savedBytes: number;
  readonly retainedBytes: number;
}

export interface StudioBg3dVramResidencyPlanOptions {
  readonly profileId: StudioBg3dGlbForgeProfileId;
  readonly currentTick: number;
  readonly budgetOverrideBytes?: number;
  readonly requestedBackend?: "wasm64" | "ts-reference" | "auto";
  readonly kernel?: Scene3dWasmKernel | null;
}

export interface StudioBg3dVramResidencyPlan {
  readonly backend: StudioBg3dVramGovernorBackend;
  readonly wasmAddressBits: 64 | 32 | null;
  readonly profile: StudioBg3dGlbForgeVramProfile;
  readonly budgetBytes: number;
  readonly initialBytes: number;
  readonly finalResidentBytes: number;
  readonly totalSavedBytes: number;
  readonly withinBudget: boolean;
  readonly downgradedCount: number;
  readonly actionCounts: Readonly<Record<StudioBg3dVramActionName, number>>;
  readonly decisions: readonly StudioBg3dVramTextureDecision[];
  readonly evictIds: readonly string[];
}

export function vramActionCodeToName(code: number): StudioBg3dVramActionName {
  switch (code) {
    case SCENE3D_VRAM_ACTION.CompressBc1:
      return "CompressBc1";
    case SCENE3D_VRAM_ACTION.DownsampleMip:
      return "DownsampleMip";
    case SCENE3D_VRAM_ACTION.Evict:
      return "Evict";
    default:
      return "KeepFull";
  }
}

function retainedBytesForAction(bytes: number, actionCode: number): number {
  if (bytes <= 0) return 0;
  if (actionCode === SCENE3D_VRAM_ACTION.KeepFull) return bytes;
  if (actionCode === SCENE3D_VRAM_ACTION.CompressBc1) {
    const b = Math.ceil(bytes / 8);
    return b < 8 && bytes >= 8 ? 8 : b;
  }
  if (actionCode === SCENE3D_VRAM_ACTION.DownsampleMip) {
    const b = Math.ceil(bytes / 4);
    return b < 4 && bytes >= 4 ? 4 : b;
  }
  return 0;
}

function planVramResidencyTsReference(
  texBytes: Uint32Array,
  distancesM: Float32Array,
  visibleFlags: Uint8Array,
  lastUsedTicks: Uint32Array,
  pinnedFlags: Uint8Array,
  currentTick: number,
  budgetBytes: number,
): {
  readonly actions: Uint8Array;
  readonly savedBytes: Uint32Array;
  readonly initialBytes: number;
  readonly finalResidentBytes: number;
  readonly totalSavedBytes: number;
  readonly downgradedCount: number;
} {
  const n = texBytes.length;
  const actions = new Uint8Array(n);
  const savedBytes = new Uint32Array(n);
  let initialBytes = 0;
  for (let i = 0; i < n; i += 1) initialBytes += texBytes[i]!;
  if (initialBytes <= budgetBytes) {
    return {
      actions,
      savedBytes,
      initialBytes,
      finalResidentBytes: initialBytes,
      totalSavedBytes: 0,
      downgradedCount: 0,
    };
  }

  let resident = initialBytes;
  const invisible: number[] = [];
  const farVisible: number[] = [];
  const nearVisible: number[] = [];

  for (let i = 0; i < n; i += 1) {
    if (pinnedFlags[i]! !== 0 || texBytes[i]! === 0) continue;
    if (visibleFlags[i]! === 0) {
      invisible.push(i);
    } else {
      const d = Number.isFinite(distancesM[i]!) ? Math.max(0, distancesM[i]!) : 0;
      if (d >= FAR_MIP_DISTANCE_M) farVisible.push(i);
      else nearVisible.push(i);
    }
  }

  const ageOf = (idx: number): number => Math.max(0, (currentTick >>> 0) - (lastUsedTicks[idx]! >>> 0));
  const distOf = (idx: number): number => (Number.isFinite(distancesM[idx]!) ? distancesM[idx]! : 0);

  invisible.sort(
    (a, b) => ageOf(b) - ageOf(a) || distOf(b) - distOf(a) || texBytes[b]! - texBytes[a]! || a - b,
  );
  const sortFarthest = (list: number[]) => {
    list.sort(
      (a, b) => distOf(b) - distOf(a) || ageOf(b) - ageOf(a) || texBytes[b]! - texBytes[a]! || a - b,
    );
  };
  sortFarthest(farVisible);
  sortFarthest(nearVisible);

  const applyAction = (idx: number, nextAction: number) => {
    const curRet = retainedBytesForAction(texBytes[idx]!, actions[idx]!);
    const nextRet = retainedBytesForAction(texBytes[idx]!, nextAction);
    if (nextRet < curRet) {
      resident = Math.max(0, resident - (curRet - nextRet));
      actions[idx] = nextAction;
      savedBytes[idx] = Math.max(0, texBytes[idx]! - nextRet);
    }
  };

  for (const idx of invisible) {
    if (resident <= budgetBytes) break;
    applyAction(idx, SCENE3D_VRAM_ACTION.Evict);
  }
  for (const idx of farVisible) {
    if (resident <= budgetBytes) break;
    applyAction(idx, SCENE3D_VRAM_ACTION.DownsampleMip);
  }
  for (const idx of nearVisible) {
    if (resident <= budgetBytes) break;
    applyAction(idx, SCENE3D_VRAM_ACTION.CompressBc1);
  }
  for (const idx of farVisible) {
    if (resident <= budgetBytes) break;
    applyAction(idx, SCENE3D_VRAM_ACTION.CompressBc1);
  }
  for (const idx of [...farVisible, ...nearVisible]) {
    if (resident <= budgetBytes) break;
    applyAction(idx, SCENE3D_VRAM_ACTION.Evict);
  }

  let totalSavedBytes = 0;
  let downgradedCount = 0;
  for (let i = 0; i < n; i += 1) {
    totalSavedBytes += savedBytes[i]!;
    if (actions[i]! !== SCENE3D_VRAM_ACTION.KeepFull) downgradedCount += 1;
  }
  return {
    actions,
    savedBytes,
    initialBytes,
    finalResidentBytes: resident,
    totalSavedBytes,
    downgradedCount,
  };
}

/** `glbforge` 프로필 예산 기반 Zero-GC VRAM 레지던시 스케줄러. */
export class StudioBg3dVramResidencyGovernor {
  private capacity = 0;
  private texBytes = new Uint32Array(0);
  private distancesM = new Float32Array(0);
  private visibleFlags = new Uint8Array(0);
  private lastUsedTicks = new Uint32Array(0);
  private pinnedFlags = new Uint8Array(0);

  private ensureCapacity(count: number): void {
    if (count <= this.capacity) return;
    const next = Math.max(64, count);
    this.capacity = next;
    this.texBytes = new Uint32Array(next);
    this.distancesM = new Float32Array(next);
    this.visibleFlags = new Uint8Array(next);
    this.lastUsedTicks = new Uint32Array(next);
    this.pinnedFlags = new Uint8Array(next);
  }

  public plan(
    textures: readonly StudioBg3dVramTextureEntry[],
    options: StudioBg3dVramResidencyPlanOptions,
  ): StudioBg3dVramResidencyPlan {
    const profile = STUDIO_BG3D_GLBFORGE_VRAM_PROFILES[options.profileId];
    const budgetBytes = options.budgetOverrideBytes ?? profile.maxTextureVramBytes;
    if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 0) {
      throw new RangeError("VRAM 레지던시 예산은 0 이상의 안전한 정수여야 합니다.");
    }

    const n = textures.length;
    this.ensureCapacity(n);
    for (let i = 0; i < n; i += 1) {
      const tex = textures[i]!;
      this.texBytes[i] = Math.max(0, Math.min(0xffff_ffff, Math.trunc(tex.bytes))) >>> 0;
      this.distancesM[i] = Number.isFinite(tex.distanceMeters) ? Math.max(0, tex.distanceMeters) : 0;
      this.visibleFlags[i] = tex.visible ? 1 : 0;
      this.lastUsedTicks[i] = Math.max(0, Math.trunc(tex.lastUsedTick)) >>> 0;
      this.pinnedFlags[i] = tex.pinned ? 1 : 0;
    }

    const tb = this.texBytes.subarray(0, n);
    const dm = this.distancesM.subarray(0, n);
    const vf = this.visibleFlags.subarray(0, n);
    const lt = this.lastUsedTicks.subarray(0, n);
    const pf = this.pinnedFlags.subarray(0, n);

    const kernel = options.kernel ?? getReadyScene3dWasmKernel();
    const requested = options.requestedBackend ?? "auto";
    const useWasm = requested === "wasm64" || (requested === "auto" && kernel !== null);

    let backend: StudioBg3dVramGovernorBackend;
    let wasmAddressBits: 64 | 32 | null = null;
    let actions: Uint8Array;
    let savedBytes: Uint32Array;
    let initialBytes: number;
    let finalResidentBytes: number;
    let totalSavedBytes: number;
    let downgradedCount: number;

    if (useWasm) {
      if (!kernel) {
        throw new Error("scene3d WASM 커널이 준비되지 않아 wasm64 VRAM 레지던시 플래너를 실행할 수 없습니다.");
      }
      const res = kernel.planVramResidencyActions({
        texBytes: tb,
        distancesM: dm,
        visibleFlags: vf,
        lastUsedTicks: lt,
        pinnedFlags: pf,
        currentTick: options.currentTick,
        budgetBytes: BigInt(budgetBytes),
      });
      backend = kernel.backend;
      wasmAddressBits = kernel.addressBits;
      actions = res.actions;
      savedBytes = res.savedBytes;
      initialBytes = Number(res.initialBytes);
      finalResidentBytes = Number(res.finalResidentBytes);
      totalSavedBytes = Number(res.totalSavedBytes);
      downgradedCount = res.downgradedCount;
    } else {
      const res = planVramResidencyTsReference(tb, dm, vf, lt, pf, options.currentTick, budgetBytes);
      backend = "ts-reference";
      actions = res.actions;
      savedBytes = res.savedBytes;
      initialBytes = res.initialBytes;
      finalResidentBytes = res.finalResidentBytes;
      totalSavedBytes = res.totalSavedBytes;
      downgradedCount = res.downgradedCount;
    }

    const counts: Record<StudioBg3dVramActionName, number> = {
      KeepFull: 0,
      CompressBc1: 0,
      DownsampleMip: 0,
      Evict: 0,
    };
    const decisions: StudioBg3dVramTextureDecision[] = [];
    const evictIds: string[] = [];

    for (let i = 0; i < n; i += 1) {
      const code = actions[i]!;
      const action = vramActionCodeToName(code);
      counts[action] += 1;
      const originalBytes = tb[i]!;
      const saved = savedBytes[i]!;
      decisions.push({
        id: textures[i]!.id,
        actionCode: code,
        action,
        originalBytes,
        savedBytes: saved,
        retainedBytes: Math.max(0, originalBytes - saved),
      });
      if (action === "Evict") evictIds.push(textures[i]!.id);
    }

    return {
      backend,
      wasmAddressBits,
      profile,
      budgetBytes,
      initialBytes,
      finalResidentBytes,
      totalSavedBytes,
      withinBudget: finalResidentBytes <= budgetBytes,
      downgradedCount,
      actionCounts: Object.freeze(counts),
      decisions,
      evictIds,
    };
  }
}

export function planStudioBg3dVramResidency(
  textures: readonly StudioBg3dVramTextureEntry[],
  options: StudioBg3dVramResidencyPlanOptions,
): StudioBg3dVramResidencyPlan {
  return new StudioBg3dVramResidencyGovernor().plan(textures, options);
}

/* ── 4K 타일 캡처용 Zero-Copy 재사용 슬랩 아레나 풀 & 무이음새 헤일로 스티칭 ── */

export interface StudioBg3dHaloTileRect {
  readonly tileIndex: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly copyWidth: number;
  readonly copyHeight: number;
  readonly dstX: number;
  readonly dstY: number;
}

export interface StudioBg3dTiledReadbackSlabLease {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly byteLength: number;
  release(discard?: boolean): void;
}

export interface StudioBg3dTiledReadbackSlabPoolSnapshot {
  readonly maxBytes: number;
  readonly activeBytes: number;
  readonly idleBytes: number;
  readonly activeCount: number;
  readonly idleCount: number;
  readonly allocations: number;
  readonly reuseHits: number;
  readonly closed: boolean;
}

export interface StudioBg3dHaloStitchResult {
  readonly backend: StudioBg3dVramGovernorBackend;
  readonly wasmAddressBits: 64 | 32 | null;
  readonly stitchedPixels: number;
}

/** 4K/고해상도 타일 캡처의 헤일로 오버랩 타일 격자를 계산한다. */
export function computeStudioBg3dHaloTileRects(input: {
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly tileSize: number;
  readonly haloPx?: number;
}): readonly StudioBg3dHaloTileRect[] {
  const fullW = Math.floor(input.fullWidth);
  const fullH = Math.floor(input.fullHeight);
  const inner = Math.floor(input.tileSize);
  const halo = Math.max(0, Math.floor(input.haloPx ?? 0));
  if (fullW <= 0 || fullH <= 0 || inner <= 0) {
    throw new RangeError("타일 스티칭 해상도와 타일 크기는 양수여야 합니다.");
  }

  const rects: StudioBg3dHaloTileRect[] = [];
  let idx = 0;
  for (let dstY = 0; dstY < fullH; dstY += inner) {
    const copyHeight = Math.min(inner, fullH - dstY);
    const padTop = Math.min(halo, dstY);
    const padBottom = Math.min(halo, fullH - (dstY + copyHeight));
    const tileHeight = copyHeight + padTop + padBottom;
    for (let dstX = 0; dstX < fullW; dstX += inner) {
      const copyWidth = Math.min(inner, fullW - dstX);
      const padLeft = Math.min(halo, dstX);
      const padRight = Math.min(halo, fullW - (dstX + copyWidth));
      const tileWidth = copyWidth + padLeft + padRight;
      rects.push({
        tileIndex: idx,
        tileWidth,
        tileHeight,
        cropX: padLeft,
        cropY: padTop,
        copyWidth,
        copyHeight,
        dstX,
        dstY,
      });
      idx += 1;
    }
  }
  return rects;
}

function stitchHaloTileTsReference(input: {
  readonly tileRgba: Scene3dRgbaBytes;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly copyWidth: number;
  readonly copyHeight: number;
  readonly dstRgba: Scene3dRgbaBytes;
  readonly fullWidth: number;
  readonly fullHeight: number;
  readonly dstX: number;
  readonly dstY: number;
}): number {
  const { tileRgba, tileWidth, tileHeight, cropX, cropY, copyWidth, copyHeight, dstRgba, fullWidth, fullHeight, dstX, dstY } = input;
  if (tileWidth <= 0 || tileHeight <= 0 || fullWidth <= 0 || fullHeight <= 0) {
    throw new RangeError("타일 및 출력 캔버스 치수가 유효하지 않습니다.");
  }
  if (tileRgba.byteLength !== tileWidth * tileHeight * 4 || dstRgba.byteLength !== fullWidth * fullHeight * 4) {
    throw new RangeError("RGBA 버퍼 길이가 치수와 일치하지 않습니다.");
  }
  if (cropX + copyWidth > tileWidth || cropY + copyHeight > tileHeight || dstX + copyWidth > fullWidth || dstY + copyHeight > fullHeight) {
    throw new RangeError("타일 크롭 또는 출력 좌표가 버퍼 경계를 벗어납니다.");
  }
  const rowBytes = copyWidth * 4;
  const srcStride = tileWidth * 4;
  const dstStride = fullWidth * 4;
  const srcXOff = cropX * 4;
  const dstXOff = dstX * 4;
  for (let row = 0; row < copyHeight; row += 1) {
    const srcStart = (cropY + row) * srcStride + srcXOff;
    const dstStart = (dstY + row) * dstStride + dstXOff;
    dstRgba.set(tileRgba.subarray(srcStart, srcStart + rowBytes), dstStart);
  }
  return copyWidth * copyHeight;
}

interface SlabEntry {
  readonly key: string;
  readonly bytes: Uint8Array;
}

/**
 * 4K/8K 타일 캡처용 Zero-Copy 재사용 RGBA 슬랩 아레나 풀 + WASM64 헤일로 타일 스티처.
 */
export class StudioBg3dTiledReadbackSlabPool {
  private readonly maxBytes: number;
  private readonly maxIdleEntries: number;
  private readonly active = new Set<SlabEntry>();
  private readonly idle: SlabEntry[] = [];
  private activeBytes = 0;
  private idleBytes = 0;
  private allocations = 0;
  private reuseHits = 0;
  private closed = false;

  constructor(options: { readonly maxBytes?: number; readonly maxIdleEntries?: number } = {}) {
    const maxBytes = options.maxBytes ?? 128 * MIB;
    const maxIdleEntries = options.maxIdleEntries ?? 8;
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || !Number.isSafeInteger(maxIdleEntries) || maxIdleEntries < 0) {
      throw new RangeError("타일 슬랩 풀 예산 설정이 유효하지 않습니다.");
    }
    this.maxBytes = maxBytes;
    this.maxIdleEntries = maxIdleEntries;
  }

  public acquireRgbaSlab(width: number, height: number, tag = "tile"): StudioBg3dTiledReadbackSlabLease {
    if (this.closed) throw new Error("해제된 타일 슬랩 풀에서는 버퍼를 대여할 수 없습니다.");
    const w = Math.floor(width);
    const h = Math.floor(height);
    if (w <= 0 || h <= 0) throw new RangeError("슬랩 해상도는 양수여야 합니다.");
    const byteLength = w * h * 4;
    if (!Number.isSafeInteger(byteLength) || byteLength > this.maxBytes - this.activeBytes) {
      throw new RangeError("4K 타일 리드백 슬랩 풀 메모리 예산을 초과했습니다.");
    }
    const key = `${tag}:${w}x${h}`;
    const idleIdx = this.idle.findIndex((entry) => entry.key === key && entry.bytes.byteLength === byteLength);
    let entry: SlabEntry;
    if (idleIdx >= 0) {
      entry = this.idle.splice(idleIdx, 1)[0]!;
      this.idleBytes -= entry.bytes.byteLength;
      this.reuseHits += 1;
    } else {
      while (this.idle.length > 0 && byteLength > this.maxBytes - this.activeBytes - this.idleBytes) {
        const evicted = this.idle.shift()!;
        this.idleBytes -= evicted.bytes.byteLength;
      }
      entry = { key, bytes: new Uint8Array(byteLength) };
      this.allocations += 1;
    }

    this.active.add(entry);
    this.activeBytes += byteLength;
    let released = false;
    return Object.freeze({
      key,
      bytes: entry.bytes,
      byteLength,
      release: (discard = false) => {
        if (released) return;
        released = true;
        this.active.delete(entry);
        this.activeBytes -= byteLength;
        if (this.closed || discard || this.maxIdleEntries === 0 || byteLength > this.maxBytes) return;
        while (this.idle.length > 0 && (this.idle.length >= this.maxIdleEntries || byteLength > this.maxBytes - this.activeBytes - this.idleBytes)) {
          const evicted = this.idle.shift()!;
          this.idleBytes -= evicted.bytes.byteLength;
        }
        this.idle.push(entry);
        this.idleBytes += byteLength;
      },
    });
  }

  /** 헤일로 오버랩 타일을 최종 RGBA 슬랩에 무이음새 스티칭한다(`stitchHaloTileRgba` 가속). */
  public stitchHaloTile(input: {
    readonly tileRgba: Scene3dRgbaBytes;
    readonly rect: StudioBg3dHaloTileRect;
    readonly dstRgba: Scene3dRgbaBytes;
    readonly fullWidth: number;
    readonly fullHeight: number;
    readonly requestedBackend?: "wasm64" | "ts-reference" | "auto";
    readonly kernel?: Scene3dWasmKernel | null;
  }): StudioBg3dHaloStitchResult {
    const kernel = input.kernel ?? getReadyScene3dWasmKernel();
    const requested = input.requestedBackend ?? "auto";
    const useWasm = requested === "wasm64" || (requested === "auto" && kernel !== null);
    const { rect } = input;

    if (useWasm) {
      if (!kernel) {
        throw new Error("scene3d WASM 커널이 준비되지 않아 wasm64 타일 스티칭을 실행할 수 없습니다.");
      }
      const stitchedPixels = kernel.stitchHaloTileRgba({
        tileRgba: input.tileRgba,
        tileWidth: rect.tileWidth,
        tileHeight: rect.tileHeight,
        cropX: rect.cropX,
        cropY: rect.cropY,
        copyWidth: rect.copyWidth,
        copyHeight: rect.copyHeight,
        dstRgba: input.dstRgba,
        fullWidth: input.fullWidth,
        fullHeight: input.fullHeight,
        dstX: rect.dstX,
        dstY: rect.dstY,
      });
      return { backend: kernel.backend, wasmAddressBits: kernel.addressBits, stitchedPixels };
    }

    const stitchedPixels = stitchHaloTileTsReference({
      tileRgba: input.tileRgba,
      tileWidth: rect.tileWidth,
      tileHeight: rect.tileHeight,
      cropX: rect.cropX,
      cropY: rect.cropY,
      copyWidth: rect.copyWidth,
      copyHeight: rect.copyHeight,
      dstRgba: input.dstRgba,
      fullWidth: input.fullWidth,
      fullHeight: input.fullHeight,
      dstX: rect.dstX,
      dstY: rect.dstY,
    });
    return { backend: "ts-reference", wasmAddressBits: null, stitchedPixels };
  }

  public snapshot(): StudioBg3dTiledReadbackSlabPoolSnapshot {
    return Object.freeze({
      maxBytes: this.maxBytes,
      activeBytes: this.activeBytes,
      idleBytes: this.idleBytes,
      activeCount: this.active.size,
      idleCount: this.idle.length,
      allocations: this.allocations,
      reuseHits: this.reuseHits,
      closed: this.closed,
    });
  }

  public dispose(): void {
    this.closed = true;
    this.idle.length = 0;
    this.idleBytes = 0;
  }
}
