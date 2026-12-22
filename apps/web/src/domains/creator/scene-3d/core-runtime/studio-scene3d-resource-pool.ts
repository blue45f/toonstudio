/** Runtime-only, bounded GPU resource reuse. Never persisted in a Scene3D document. */
import {
  STUDIO_BG3D_GLBFORGE_VRAM_PROFILES,
  StudioBg3dTiledReadbackSlabPool,
  StudioBg3dVramResidencyGovernor,
  type StudioBg3dGlbForgeProfileId,
  type StudioBg3dVramResidencyPlan,
  type StudioBg3dVramResidencyPlanOptions,
  type StudioBg3dVramTextureEntry,
} from "../../bg3d/studio-bg3d-vram-residency-governor";

export type {
  StudioBg3dGlbForgeProfileId,
  StudioBg3dVramResidencyPlan,
  StudioBg3dVramResidencyPlanOptions,
  StudioBg3dVramTextureEntry,
};

export interface StudioScene3dResourceLease<T> {
  readonly value: T;
  /** Discard a failed resource; otherwise return it only after the GPU fence has settled. */
  release(discard?: boolean): void;
}

export interface StudioScene3dResourcePoolSnapshot {
  readonly activeBytes: number;
  readonly idleBytes: number;
  readonly activeCount: number;
  readonly idleCount: number;
  readonly closed: boolean;
  readonly disposalFailures: number;
}

interface Entry<T> {
  readonly key: string;
  readonly bytes: number;
  readonly value: T;
}

export function createStudioScene3dResourcePool<T>(options: {
  readonly maxBytes: number;
  readonly maxIdleBytes: number;
  readonly maxIdleEntries: number;
  readonly dispose: (value: T) => void;
  readonly profileId?: StudioBg3dGlbForgeProfileId;
}) {
  const validCount = (value: number) => Number.isSafeInteger(value) && value >= 0;
  if (!validCount(options.maxBytes) || options.maxBytes === 0
    || !validCount(options.maxIdleBytes) || options.maxIdleBytes > options.maxBytes
    || !validCount(options.maxIdleEntries)) {
    throw new RangeError("Invalid Scene3D resource pool budget.");
  }
  const active = new Set<Entry<T>>();
  const idle: Entry<T>[] = [];
  const vramGovernor = new StudioBg3dVramResidencyGovernor();
  let activeBytes = 0;
  let idleBytes = 0;
  let closed = false;
  let disposalFailures = 0;

  const destroy = (entry: Entry<T>) => {
    try { options.dispose(entry.value); } catch { disposalFailures += 1; }
  };
  const evictOldest = () => {
    const entry = idle.shift();
    if (!entry) return;
    idleBytes -= entry.bytes;
    destroy(entry);
  };
  const evictIdleKeys = (keys: ReadonlySet<string>): number => {
    if (keys.size === 0 || idle.length === 0) return 0;
    let evicted = 0;
    for (let i = idle.length - 1; i >= 0; i -= 1) {
      const entry = idle[i]!;
      if (!keys.has(entry.key)) continue;
      idle.splice(i, 1);
      idleBytes -= entry.bytes;
      destroy(entry);
      evicted += 1;
    }
    return evicted;
  };

  return Object.freeze({
    acquire(key: string, bytes: number, create: () => T): StudioScene3dResourceLease<T> {
      if (closed) throw new Error("Scene3D resource pool is disposed.");
      if (!key || key.length > 240 || !validCount(bytes) || bytes === 0) {
        throw new RangeError("Invalid Scene3D resource request.");
      }
      // Compare by subtraction: do not overflow before refusing a hostile allocation.
      if (bytes > options.maxBytes - activeBytes) {
        throw new RangeError("Scene3D capture GPU memory budget exceeded.");
      }
      const index = idle.findIndex((entry) => entry.key === key && entry.bytes === bytes);
      let entry: Entry<T>;
      if (index >= 0) {
        entry = idle.splice(index, 1)[0]!;
        idleBytes -= entry.bytes;
      } else {
        while (idle.length && bytes > options.maxBytes - activeBytes - idleBytes) evictOldest();
        activeBytes += bytes; // Reserve before the allocator runs (including reentrant allocators).
        try {
          entry = { key, bytes, value: create() };
        } catch (error) {
          activeBytes -= bytes;
          throw error;
        }
        activeBytes -= bytes;
        if (closed) {
          destroy(entry);
          throw new Error("Scene3D resource pool was disposed during allocation.");
        }
      }
      active.add(entry);
      activeBytes += entry.bytes;
      let released = false;
      return Object.freeze({
        value: entry.value,
        release(discard = false) {
          if (released) return;
          released = true;
          active.delete(entry);
          activeBytes -= entry.bytes;
          if (closed || discard || entry.bytes > options.maxIdleBytes || !options.maxIdleEntries) {
            destroy(entry);
            return;
          }
          while (idle.length && (idle.length >= options.maxIdleEntries
            || entry.bytes > options.maxIdleBytes - idleBytes)) evictOldest();
          // Disposal events can synchronously close the pool while an older idle entry is evicted.
          if (closed) { destroy(entry); return; }
          idle.push(entry);
          idleBytes += entry.bytes;
        },
      });
    },
    evictIdleKeys,
    /** `glbforge` 프로필 기반 VRAM 레지던시 계획을 수립하고, 요청 시 유휴 풀 항목을 즉시 퇴거한다. */
    planVramResidency(
      textures: readonly StudioBg3dVramTextureEntry[],
      planOptions: Omit<StudioBg3dVramResidencyPlanOptions, "profileId"> & {
        readonly profileId?: StudioBg3dGlbForgeProfileId;
        readonly evictIdleOnPlan?: boolean;
      },
    ): StudioBg3dVramResidencyPlan {
      const profileId = planOptions.profileId ?? options.profileId ?? "desktop-hero";
      const budgetOverrideBytes = planOptions.budgetOverrideBytes
        ?? Math.min(options.maxBytes, STUDIO_BG3D_GLBFORGE_VRAM_PROFILES[profileId].maxTextureVramBytes);
      const plan = vramGovernor.plan(textures, {
        ...planOptions,
        profileId,
        budgetOverrideBytes,
      });
      if (planOptions.evictIdleOnPlan && plan.evictIds.length > 0) {
        evictIdleKeys(new Set(plan.evictIds));
      }
      return plan;
    },
    snapshot(): StudioScene3dResourcePoolSnapshot {
      return Object.freeze({ activeBytes, idleBytes, activeCount: active.size,
        idleCount: idle.length, closed, disposalFailures });
    },
    dispose() {
      if (closed) return;
      closed = true;
      while (idle.length) evictOldest();
      // In-flight GPU copies own active leases. They are destroyed by release(), not here.
    },
  });
}

/** `glbforge` 4대 공식 프로필의 텍스처 VRAM 상한으로 바운드된 Scene3D 리소스 풀을 생성한다. */
export function createStudioScene3dProfiledResourcePool<T>(
  profileId: StudioBg3dGlbForgeProfileId,
  options: {
    readonly dispose: (value: T) => void;
    readonly maxIdleEntries?: number;
    readonly idleRatio?: number;
  },
) {
  const profile = STUDIO_BG3D_GLBFORGE_VRAM_PROFILES[profileId];
  const ratio = options.idleRatio ?? 0.5;
  const clampedRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0.5;
  const maxBytes = profile.maxTextureVramBytes;
  const maxIdleBytes = Math.floor(maxBytes * clampedRatio);
  return createStudioScene3dResourcePool<T>({
    maxBytes,
    maxIdleBytes,
    maxIdleEntries: options.maxIdleEntries ?? 16,
    dispose: options.dispose,
    profileId,
  });
}

/** `glbforge` 프로필 예산 또는 지정 바이트 상한에 맞춘 4K 타일 리드백 슬랩 아레나 풀을 생성한다. */
export function createStudioScene3dTiledReadbackSlabPool(options: {
  readonly profileId?: StudioBg3dGlbForgeProfileId;
  readonly maxBytes?: number;
  readonly maxIdleEntries?: number;
} = {}): StudioBg3dTiledReadbackSlabPool {
  const profileBytes = options.profileId
    ? STUDIO_BG3D_GLBFORGE_VRAM_PROFILES[options.profileId].maxTextureVramBytes
    : undefined;
  return new StudioBg3dTiledReadbackSlabPool({
    maxBytes: options.maxBytes ?? profileBytes,
    maxIdleEntries: options.maxIdleEntries,
  });
}
