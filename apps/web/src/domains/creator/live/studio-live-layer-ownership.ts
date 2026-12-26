/**
 * Pure projection of live collaboration locks onto layer-navigator ownership UI.
 *
 * Locks use `page:{pageId}` / `layer:{pageId}:{layerId}` / `element:{pageId}:{elementId}`
 * (see `studio-live-mutation-guard`). This module never claims or releases leases —
 * it only describes who currently holds a conflicting lock for display.
 */

import { studioLiveParticipantColor } from "./studio-live-canvas-overlay-model";
import {
  studioLiveElementResource,
  studioLiveLayerResource,
  studioLivePageResource,
  type StudioLiveLockLike,
} from "./studio-live-mutation-guard";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { parseStudioLiveLockResourceScope } from "@toonstudio/contracts/studio-live-lock-resource";


export const STUDIO_LIVE_LAYER_OWNERSHIP_VERSION =
  "live-layer-ownership-v1" as const;

export type StudioLiveLayerOwnershipKind =
  | "self"
  | "peer"
  | "page-peer"
  | "free";

export interface StudioLiveLayerOwnership {
  readonly kind: StudioLiveLayerOwnershipKind;
  /** Resource that produced this ownership (page or element). */
  readonly resource: string;
  readonly ownerSessionId: string | null;
  readonly ownerDisplayName: string | null;
  /** Participant colour used for badges/cursors. */
  readonly ownerColor: string | null;
  /** Human-readable short status for the layer row. */
  readonly statusLabel: string | null;
  /** When true the local editor should treat the layer as read-only for edits. */
  readonly blocksLocalEdit: boolean;
}

export const FREE_STUDIO_LIVE_LAYER_OWNERSHIP: StudioLiveLayerOwnership =
  Object.freeze({
    kind: "free",
    resource: "",
    ownerSessionId: null,
    ownerDisplayName: null,
    ownerColor: null,
    statusLabel: null,
    blocksLocalEdit: false,
  });

function isActiveLock(lock: StudioLiveLockLike, now: number): boolean {
  return Number.isFinite(lock.leaseUntil) && lock.leaseUntil > now;
}

/** 화면이 `useBilingual`을 넘기면 문구를 화면 언어로 만든다. */
type Bilingual = (ko: string, en: string) => string;
const inKorean: Bilingual = (ko) => ko;
const UNNAMED_PARTICIPANT = "참가자";

function displayName(lock: StudioLiveLockLike): string {
  const name = lock.owner.displayName?.trim();
  return name && name.length > 0 ? name : UNNAMED_PARTICIPANT;
}

/** 화면에 적는 편집자 이름. 이름을 정하지 않은 참가자만 화면 언어로 부른다. */
export function studioLiveOwnerName(name: string | null, bt: Bilingual = inKorean): string {
  return name === null || name === UNNAMED_PARTICIPANT ? bt(UNNAMED_PARTICIPANT, "Someone") : name;
}

/** 레이어 행에 적는 편집 상태. */
export function studioLiveOwnershipStatus(
  { kind, resource, ownerDisplayName }: Pick<StudioLiveLayerOwnership, "kind" | "resource" | "ownerDisplayName">,
  bt: Bilingual = inKorean,
): string | null {
  if (kind === "free") return null;
  if (kind === "self") return bt("내가 편집 중", "you're editing");
  const status = kind === "page-peer"
    ? bt("{name} · 페이지 편집 중", "{name} · editing the page")
    : resource.startsWith("layer:")
      ? bt("{name} · 레이어 편집 중", "{name} · editing this layer")
      : bt("{name} · 편집 중", "{name} · editing");
  return formatI18nTemplate(status, { name: studioLiveOwnerName(ownerDisplayName, bt) });
}

/**
 * Resolve ownership for one layer/element on a page.
 * Page-level peer locks shadow every item on that page. A layer seat lease
 * (`layer:<pageId>:<itemId>`) claims the navigator row directly and outranks an
 * element lease on the same row — the seat covers the whole layer, not one element.
 */
export function resolveStudioLiveLayerOwnership(input: {
  readonly pageId: string;
  readonly elementId: string;
  readonly locks: readonly StudioLiveLockLike[];
  readonly selfSessionId: string;
  readonly now?: number;
}): StudioLiveLayerOwnership {
  const pageId = typeof input.pageId === "string" ? input.pageId.trim() : "";
  const elementId =
    typeof input.elementId === "string" ? input.elementId.trim() : "";
  const self =
    typeof input.selfSessionId === "string" ? input.selfSessionId.trim() : "";
  if (!pageId || !elementId) return FREE_STUDIO_LIVE_LAYER_OWNERSHIP;

  const now = input.now ?? Date.now();
  const pageResource = studioLivePageResource(pageId);
  const layerResource = studioLiveLayerResource(pageId, elementId);
  const elementResource = studioLiveElementResource(pageId, elementId);

  let pagePeer: StudioLiveLockLike | null = null;
  let pageSelf: StudioLiveLockLike | null = null;
  let layerPeer: StudioLiveLockLike | null = null;
  let layerSelf: StudioLiveLockLike | null = null;
  let elementPeer: StudioLiveLockLike | null = null;
  let elementSelf: StudioLiveLockLike | null = null;

  for (const lock of input.locks) {
    if (!isActiveLock(lock, now)) continue;
    if (lock.resource === pageResource) {
      if (lock.owner.sessionId === self) pageSelf = lock;
      else pagePeer = lock;
      continue;
    }
    if (lock.resource === layerResource) {
      if (lock.owner.sessionId === self) layerSelf = lock;
      else layerPeer = lock;
      continue;
    }
    if (lock.resource === elementResource) {
      if (lock.owner.sessionId === self) elementSelf = lock;
      else elementPeer = lock;
    }
  }

  if (pagePeer) {
    const name = displayName(pagePeer);
    return Object.freeze({
      kind: "page-peer",
      resource: pagePeer.resource,
      ownerSessionId: pagePeer.owner.sessionId,
      ownerDisplayName: name,
      ownerColor: studioLiveParticipantColor(pagePeer.owner.sessionId),
      statusLabel: studioLiveOwnershipStatus({ kind: "page-peer", resource: pagePeer.resource, ownerDisplayName: name }),
      blocksLocalEdit: true,
    });
  }

  if (layerPeer) {
    const name = displayName(layerPeer);
    return Object.freeze({
      kind: "peer",
      resource: layerPeer.resource,
      ownerSessionId: layerPeer.owner.sessionId,
      ownerDisplayName: name,
      ownerColor: studioLiveParticipantColor(layerPeer.owner.sessionId),
      statusLabel: studioLiveOwnershipStatus({ kind: "peer", resource: layerPeer.resource, ownerDisplayName: name }),
      blocksLocalEdit: true,
    });
  }

  if (elementPeer) {
    const name = displayName(elementPeer);
    return Object.freeze({
      kind: "peer",
      resource: elementPeer.resource,
      ownerSessionId: elementPeer.owner.sessionId,
      ownerDisplayName: name,
      ownerColor: studioLiveParticipantColor(elementPeer.owner.sessionId),
      statusLabel: studioLiveOwnershipStatus({ kind: "peer", resource: elementPeer.resource, ownerDisplayName: name }),
      blocksLocalEdit: true,
    });
  }

  if (pageSelf || layerSelf || elementSelf) {
    const lock = layerSelf ?? elementSelf ?? pageSelf!;
    return Object.freeze({
      kind: "self",
      resource: lock.resource,
      ownerSessionId: self,
      ownerDisplayName: displayName(lock),
      ownerColor: studioLiveParticipantColor(self),
      statusLabel: studioLiveOwnershipStatus({ kind: "self", resource: lock.resource, ownerDisplayName: null }),
      blocksLocalEdit: false,
    });
  }

  return FREE_STUDIO_LIVE_LAYER_OWNERSHIP;
}

/**
 * Build a dense ownership map for every navigator item on the active page.
 * Only non-free entries are included so empty live sessions stay allocation-light.
 */
export function buildStudioLiveLayerOwnershipByItemId(input: {
  readonly pageId: string;
  readonly elementIds: readonly string[];
  readonly locks: readonly StudioLiveLockLike[];
  readonly selfSessionId: string;
  readonly now?: number;
}): ReadonlyMap<string, StudioLiveLayerOwnership> {
  const map = new Map<string, StudioLiveLayerOwnership>();
  for (const elementId of input.elementIds) {
    const ownership = resolveStudioLiveLayerOwnership({
      pageId: input.pageId,
      elementId,
      locks: input.locks,
      selfSessionId: input.selfSessionId,
      now: input.now,
    });
    if (ownership.kind === "free") continue;
    map.set(elementId, ownership);
  }
  return map;
}

/** Active locks that affect the given page (for presence rails / debug). */
export function listStudioLiveLayerOwnershipLocksOnPage(
  locks: readonly StudioLiveLockLike[],
  pageId: string,
  now = Date.now(),
): readonly StudioLiveLockLike[] {
  const trimmed = typeof pageId === "string" ? pageId.trim() : "";
  if (!trimmed) return Object.freeze([]);
  const out: StudioLiveLockLike[] = [];
  for (const lock of locks) {
    if (!isActiveLock(lock, now)) continue;
    const scope = parseStudioLiveLockResourceScope(lock.resource);
    if (!scope || scope.pageId !== trimmed) continue;
    out.push(lock);
  }
  return Object.freeze(out);
}

/**
 * Deterministic fingerprint of **active** leases at `now` so UI can skip ownership
 * map rebuilds when the room re-emits an equal snapshot under a new array identity.
 *
 * Expired leases are omitted: when `now` advances past `leaseUntil`, the fingerprint
 * changes and callers must rebuild (cannot reuse a map that still marks peers as owners).
 */
export function fingerprintStudioLiveLocks(
  locks: readonly StudioLiveLockLike[],
  now = Date.now(),
): string {
  if (locks.length === 0) return "";
  const parts: string[] = [];
  for (const lock of locks) {
    if (!isActiveLock(lock, now)) continue;
    const session = lock.owner?.sessionId ?? "";
    parts.push(`${lock.resource}\0${session}\0${lock.leaseUntil}`);
  }
  parts.sort();
  return parts.join("\n");
}

export interface StudioLiveActiveOwnersSummary {
  readonly activeLockCount: number;
  readonly selfLockCount: number;
  readonly peerLockCount: number;
  /** Distinct peer display names, stable insertion order, capped by nameLimit. */
  readonly peerOwnerNames: readonly string[];
  /** Null when no active leases — presence chips stay quiet. */
  readonly label: string | null;
}

/**
 * Compact presence-dock projection: how many leases are live and who holds them.
 * Peer names are de-duplicated; self leases are counted separately.
 *
 * When `now` is omitted, every lock in the snapshot is counted (room snapshots are
 * already lease-pruned). Pass `now` in tests or clients that keep expired rows.
 */
export function summarizeStudioLiveActiveOwners(input: {
  readonly locks: readonly StudioLiveLockLike[];
  readonly selfSessionId?: string;
  readonly now?: number;
  readonly nameLimit?: number;
}): StudioLiveActiveOwnersSummary {
  const filterByTime = typeof input.now === "number" && Number.isFinite(input.now);
  const now = filterByTime ? input.now! : 0;
  const self =
    typeof input.selfSessionId === "string" ? input.selfSessionId.trim() : "";
  const nameLimit = Math.max(
    1,
    Math.min(8, Math.floor(input.nameLimit ?? 3)),
  );

  let activeLockCount = 0;
  let selfLockCount = 0;
  let peerLockCount = 0;
  const peerNames: string[] = [];
  const seenPeers = new Set<string>();

  for (const lock of input.locks) {
    if (filterByTime && !isActiveLock(lock, now)) continue;
    activeLockCount += 1;
    const session = lock.owner?.sessionId ?? "";
    if (self && session === self) {
      selfLockCount += 1;
      continue;
    }
    peerLockCount += 1;
    if (seenPeers.has(session)) continue;
    seenPeers.add(session);
    if (peerNames.length >= nameLimit) continue;
    const name = lock.owner?.displayName?.trim();
    peerNames.push(name && name.length > 0 ? name : "참가자");
  }

  let label: string | null = null;
  if (activeLockCount > 0) {
    const parts: string[] = [`활성 편집 잠금 ${activeLockCount}개`];
    if (peerNames.length > 0) {
      const extraPeers = Math.max(0, seenPeers.size - peerNames.length);
      parts.push(
        extraPeers > 0
          ? `${peerNames.join(", ")} 외 ${extraPeers}명`
          : peerNames.join(", "),
      );
    }
    if (selfLockCount > 0) {
      parts.push(`나 ${selfLockCount}`);
    }
    parts.push("레이어 소유권은 네비게이터 배지로 표시돼요");
    label = parts.join(" · ");
  }

  return Object.freeze({
    activeLockCount,
    selfLockCount,
    peerLockCount,
    peerOwnerNames: Object.freeze(peerNames),
    label,
  });
}

export interface StudioLiveSelectionOwnershipSummary {
  readonly selectedCount: number;
  readonly blockedCount: number;
  readonly selfCount: number;
  readonly freeCount: number;
  readonly blocksLocalEdit: boolean;
  /** Null when nothing is selected or every selected layer is free. */
  readonly bannerLabel: string | null;
  readonly primaryPeerName: string | null;
  readonly primaryKind: StudioLiveLayerOwnershipKind | null;
}

/**
 * Project dense ownership onto the current selection for inspector/navigator banners.
 * Free layers are counted even when absent from the dense map.
 */
export function summarizeStudioLiveSelectionOwnership(input: {
  readonly selectedIds: readonly string[];
  readonly ownershipByItemId: ReadonlyMap<string, StudioLiveLayerOwnership>;
}, bt: Bilingual = inKorean): StudioLiveSelectionOwnershipSummary {
  const selected = input.selectedIds.filter(
    (id) => typeof id === "string" && id.trim().length > 0,
  );
  if (selected.length === 0) {
    return Object.freeze({
      selectedCount: 0,
      blockedCount: 0,
      selfCount: 0,
      freeCount: 0,
      blocksLocalEdit: false,
      bannerLabel: null,
      primaryPeerName: null,
      primaryKind: null,
    });
  }

  let blockedCount = 0;
  let selfCount = 0;
  let freeCount = 0;
  let primaryPeerName: string | null = null;
  let primaryKind: StudioLiveLayerOwnershipKind | null = null;

  for (const id of selected) {
    const ownership = input.ownershipByItemId.get(id);
    if (!ownership || ownership.kind === "free") {
      freeCount += 1;
      continue;
    }
    if (ownership.kind === "self") {
      selfCount += 1;
      if (!primaryKind) primaryKind = "self";
      continue;
    }
    blockedCount += 1;
    if (ownership.blocksLocalEdit) {
      if (!primaryPeerName && ownership.ownerDisplayName) {
        primaryPeerName = ownership.ownerDisplayName;
      }
      if (!primaryKind || primaryKind === "self") {
        primaryKind = ownership.kind;
      }
    }
  }

  const blocksLocalEdit = blockedCount > 0;
  const total = selected.length;
  const name = primaryPeerName && studioLiveOwnerName(primaryPeerName, bt);
  let bannerLabel: string | null = null;
  if (blocksLocalEdit) {
    if (blockedCount === total && name) {
      bannerLabel = blockedCount === 1
        ? formatI18nTemplate(bt("{name} · 편집 중", "{name} · editing"), { name })
        : formatI18nTemplate(bt("{name} 외 {count}개 · 편집 중", "{name} and {count} more · editing"), { name, count: blockedCount - 1 });
    } else if (name) {
      bannerLabel = formatI18nTemplate(bt("선택 {count}/{total} · {name} 편집 중", "{count}/{total} selected · {name} is editing"), { count: blockedCount, total, name });
    } else {
      bannerLabel = formatI18nTemplate(bt("선택 {count}/{total} · 다른 참가자 편집 중", "{count}/{total} selected · someone else is editing"), { count: blockedCount, total });
    }
  } else if (selfCount > 0) {
    bannerLabel = selfCount === total
      ? bt("내가 편집 중", "you're editing")
      : formatI18nTemplate(bt("선택 {count}/{total} · 내가 편집 중", "{count}/{total} selected · you're editing"), { count: selfCount, total });
  }

  return Object.freeze({
    selectedCount: selected.length,
    blockedCount,
    selfCount,
    freeCount,
    blocksLocalEdit,
    bannerLabel,
    primaryPeerName,
    primaryKind,
  });
}

/**
 * Gate multi-layer / selection-level edits from the dense ownership projection.
 * Peer or page-peer ownership on any selected id blocks local batch mutations.
 */
export function studioLiveSelectionEditGate(input: {
  readonly selectedIds: readonly string[];
  readonly ownershipByItemId: ReadonlyMap<string, StudioLiveLayerOwnership>;
}, bt: Bilingual = inKorean): {
  readonly allowed: boolean;
  readonly reason: string | null;
  readonly summary: StudioLiveSelectionOwnershipSummary;
} {
  const summary = summarizeStudioLiveSelectionOwnership(input, bt);
  if (!summary.blocksLocalEdit) {
    return Object.freeze({
      allowed: true,
      reason: null,
      summary,
    });
  }
  const peerName = summary.primaryPeerName?.trim();
  const who = peerName ? studioLiveOwnerName(peerName, bt) : bt("다른 편집자", "Someone else");
  return Object.freeze({
    allowed: false,
    reason: formatI18nTemplate(
      summary.blockedCount === 1
        ? bt("{who}이(가) 선택한 레이어를 편집 중이에요. 잠금이 풀릴 때까지 기다려 주세요.", "{who} is editing the selected layer. Wait until it's unlocked.")
        : bt("{who} 등이 선택한 레이어 {count}개를 편집 중이에요. 잠금이 풀릴 때까지 기다려 주세요.", "{who} and others are editing {count} of the selected layers. Wait until they're unlocked."),
      { who, count: summary.blockedCount },
    ),
    summary,
  });
}

/**
 * Rebuild ownership only when the active-lease fingerprint or element set changes.
 * Returns the previous map reference when nothing material changed at `now`.
 *
 * Callers should pass a consistent `now` (or rely on Date.now()) so that when
 * leases expire between heartbeats, the active fingerprint drops and the map
 * rebuilds to free ownership instead of freezing peer badges.
 */
export function reuseOrBuildStudioLiveLayerOwnershipByItemId(input: {
  readonly pageId: string;
  readonly elementIds: readonly string[];
  readonly locks: readonly StudioLiveLockLike[];
  readonly selfSessionId: string;
  readonly now?: number;
  readonly previous:
    | {
        readonly fingerprint: string;
        readonly pageId: string;
        readonly selfSessionId: string;
        readonly elementKey: string;
        readonly map: ReadonlyMap<string, StudioLiveLayerOwnership>;
      }
    | null;
}): {
  readonly fingerprint: string;
  readonly pageId: string;
  readonly selfSessionId: string;
  readonly elementKey: string;
  readonly map: ReadonlyMap<string, StudioLiveLayerOwnership>;
  readonly reused: boolean;
} {
  const pageId = typeof input.pageId === "string" ? input.pageId.trim() : "";
  const self =
    typeof input.selfSessionId === "string" ? input.selfSessionId.trim() : "";
  const now = input.now ?? Date.now();
  // Active-only fingerprint: expired leases must not keep a peer map alive.
  const fingerprint = fingerprintStudioLiveLocks(input.locks, now);
  const elementKey = input.elementIds.join("\0");
  if (
    input.previous
    && input.previous.fingerprint === fingerprint
    && input.previous.pageId === pageId
    && input.previous.selfSessionId === self
    && input.previous.elementKey === elementKey
  ) {
    return {
      fingerprint,
      pageId,
      selfSessionId: self,
      elementKey,
      map: input.previous.map,
      reused: true,
    };
  }
  const map = buildStudioLiveLayerOwnershipByItemId({
    pageId,
    elementIds: input.elementIds,
    locks: input.locks,
    selfSessionId: self,
    now,
  });
  return {
    fingerprint,
    pageId,
    selfSessionId: self,
    elementKey,
    map,
    reused: false,
  };
}
