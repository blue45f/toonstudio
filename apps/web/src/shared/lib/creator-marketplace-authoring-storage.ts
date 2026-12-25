/**
 * Owner-scoped browser storage and handoff utilities for the Creator Marketplace workshop.
 *
 * Keeps draft persistence isolated between guest and signed-in accounts while preserving
 * explicit guest-to-account import and legacy unscoped guest reads.
 */

export const CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY =
  "toonspectrum:creator-marketplace-authoring:v2";
export const CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY =
  "toonspectrum:creator-marketplace-handoff:v2";
export const CREATOR_MARKETPLACE_AUTHORING_EVENT =
  "toonspectrum:creator-marketplace-authoring-change";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function canonicalizeAuthoringValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeAuthoringValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalizeAuthoringValue(entry)]),
  );
}

/**
 * Returns the localStorage key for a workshop owner (`guest` or signed-in `userId`).
 */
export function authoringDraftStorageKey(ownerKey?: string): string {
  const normalized = ownerKey?.trim();
  if (!normalized || normalized === "guest") {
    return `${CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY}:guest`;
  }
  return `${CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY}:${encodeURIComponent(normalized)}`;
}

function readRawGuestDraft(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return (
      window.localStorage.getItem(authoringDraftStorageKey("guest"))
      ?? window.localStorage.getItem(CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function writeScopedAuthoringDraft<T>(
  normalized: T,
  ownerKey?: string,
): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(
      authoringDraftStorageKey(ownerKey),
      JSON.stringify(normalized),
    );
    window.dispatchEvent(
      new CustomEvent(CREATOR_MARKETPLACE_AUTHORING_EVENT, { detail: normalized }),
    );
    return true;
  } catch {
    // Ignore browser quota/private-mode storage failures.
    return false;
  }
}

export function readScopedAuthoringDraft<T>(
  normalize: (raw: unknown) => T,
  ownerKey?: string,
): T | null {
  if (typeof window === "undefined") return null;
  const isGuest = !ownerKey || ownerKey.trim() === "" || ownerKey.trim() === "guest";
  let raw: string | null;
  try {
    raw = isGuest
      ? readRawGuestDraft()
      : window.localStorage.getItem(authoringDraftStorageKey(ownerKey));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    return normalize(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function hasGuestAuthoringDraftStorage(): boolean {
  const raw = readRawGuestDraft();
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed);
  } catch {
    return false;
  }
}

export function discardGuestAuthoringDraftStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.removeItem(authoringDraftStorageKey("guest"));
    window.localStorage.removeItem(CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY);
    window.dispatchEvent(
      new CustomEvent(CREATOR_MARKETPLACE_AUTHORING_EVENT, { detail: null }),
    );
    return true;
  } catch {
    return false;
  }
}

export function importGuestAuthoringDraftStorage<T>(
  ownerKey: string,
  normalize: (raw: unknown) => T,
): T | null {
  const trimmed = ownerKey.trim();
  if (!trimmed || trimmed === "guest") return null;
  const guestDraft = readScopedAuthoringDraft(normalize, "guest");
  if (!guestDraft) return null;
  if (!writeScopedAuthoringDraft(guestDraft, trimmed)) return null;
  discardGuestAuthoringDraftStorage();
  return guestDraft;
}

export function stageAuthoringHandoffStorage<T>(
  serialized: string,
  normalized: T,
  ownerKey?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY, serialized);
  } catch {
    // Ignore sessionStorage unavailability.
  }
  writeScopedAuthoringDraft(normalized, ownerKey);
}

export function consumeAuthoringHandoffStorage<T>(
  normalize: (raw: unknown) => T,
): T | null {
  if (typeof window === "undefined") return null;
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const draft = normalize(JSON.parse(raw));
    window.sessionStorage.removeItem(CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY);
    return draft;
  } catch {
    return null;
  }
}
