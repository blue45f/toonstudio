/**
 * SQLite WASM + OPFS User Preferences Repository for Fresh Ideas (`studio-fresh-ideas-prefs-v1`).
 *
 * Mirrors the local SQLite/OPFS KV durability pattern of `fresh-ideas-idea-bank-repository.ts`
 * with one-shot read-only migration from legacy browser `localStorage` keys.
 */

import {
  DEFAULT_FRESH_IDEAS_USER_CONFIG,
  FRESH_IDEAS_LENS_AFFINITY_STORAGE_KEY,
  FRESH_IDEAS_USER_CONFIG_STORAGE_KEY,
  type CoreLensId,
  type FreshIdeasUserConfig,
  type KoreanSpeechRegister,
  type TargetChannelId,
} from "./fresh-ideas-contracts";
import type { StudioLocalDatabase } from "../studio-local-database";

export const FRESH_IDEAS_PREFS_NAMESPACE = "studio-fresh-ideas-prefs-v1" as const;
export const FRESH_IDEAS_PREFS_KEY = "prefs-v1" as const;

export type StudioLocalKvDatabase = Pick<StudioLocalDatabase, "kvGet" | "kvSet">;

export interface StudioLocalKvStore {
  readonly namespace: string;
  readonly get: (key: string) => Promise<string | null>;
  readonly set: (key: string, value: string) => Promise<void>;
}

export function createStudioLocalKvStore({
  acquireDatabase,
  namespace,
}: {
  readonly acquireDatabase: () => Promise<StudioLocalKvDatabase>;
  readonly namespace: string;
}): StudioLocalKvStore {
  return {
    namespace,
    get: async (key: string) => (await acquireDatabase()).kvGet(namespace, key),
    set: async (key: string, value: string) => (await acquireDatabase()).kvSet(namespace, key, value),
  };
}

export type LensAffinityCounts = Readonly<Partial<Record<CoreLensId, number>>>;

export interface FreshIdeasUserPrefsRecord {
  readonly schemaVersion: "1";
  readonly legacyMigrated: boolean;
  readonly config: FreshIdeasUserConfig;
  readonly lensAffinity: LensAffinityCounts;
}

export interface FreshIdeasUserPrefsLoadResult {
  readonly record: FreshIdeasUserPrefsRecord;
  readonly preferredLensId: CoreLensId | null;
  readonly hydratedFromStore: boolean;
  readonly migratedFromLegacy: boolean;
}

const VALID_CORE_LENS_IDS: readonly CoreLensId[] = [
  "contrarian-take",
  "personal-story-hook",
  "data-evidence-angle",
  "practical-playbook",
  "what-they-missed",
];

const VALID_CHANNEL_IDS = new Set<string>([
  "linkedin-kr",
  "x-threads",
  "shorts-reels-60s",
  "ig-carousel",
  "newsletter",
  "brunch-blog",
  "internal-1pager",
  "podcast-sheet",
  "community-debate",
  "default-dual-preview",
  "frontend-product-spec",
  "web3d-blender-choreography",
]);

function normalizeUserConfig(raw: unknown): FreshIdeasUserConfig {
  if (typeof raw !== "object" || raw === null) return DEFAULT_FRESH_IDEAS_USER_CONFIG;
  const parsed = raw as Partial<FreshIdeasUserConfig>;
  const register: KoreanSpeechRegister =
    parsed.defaultKoreanRegister === "haera" ||
    parsed.defaultKoreanRegister === "haeyo" ||
    parsed.defaultKoreanRegister === "hapsyo"
      ? parsed.defaultKoreanRegister
      : DEFAULT_FRESH_IDEAS_USER_CONFIG.defaultKoreanRegister;
  const preferredChannels = Array.isArray(parsed.preferredChannels)
    ? parsed.preferredChannels.filter(
        (ch): ch is TargetChannelId => typeof ch === "string" && VALID_CHANNEL_IDS.has(ch),
      )
    : [];
  const extraBannedPhrases = Array.isArray(parsed.extraBannedPhrases)
    ? Array.from(
        new Set(
          parsed.extraBannedPhrases
            .filter((p): p is string => typeof p === "string")
            .map((p) => p.trim())
            .filter(Boolean),
        ),
      )
    : [];
  const voicePresetId =
    parsed.voicePresetId === "concise-lead" ||
    parsed.voicePresetId === "warm-creator-note" ||
    parsed.voicePresetId === "formal-partner" ||
    parsed.voicePresetId === "custom-sample"
      ? parsed.voicePresetId
      : "concise-lead";
  return Object.freeze({
    schemaVersion: "2.0.0",
    preferredChannels: Object.freeze(
      preferredChannels.length > 0
        ? preferredChannels
        : [...DEFAULT_FRESH_IDEAS_USER_CONFIG.preferredChannels],
    ),
    defaultKoreanRegister: register,
    extraBannedPhrases: Object.freeze(extraBannedPhrases),
    enableUnslopRedlines: parsed.enableUnslopRedlines !== false,
    personalExperienceNoteKo:
      typeof parsed.personalExperienceNoteKo === "string"
        ? parsed.personalExperienceNoteKo.trim()
        : "",
    customGlossarySpec:
      typeof parsed.customGlossarySpec === "string"
        ? parsed.customGlossarySpec
        : "",
    voicePresetId,
    customVoiceSampleKo:
      typeof parsed.customVoiceSampleKo === "string"
        ? parsed.customVoiceSampleKo.trim()
        : "",
  });
}

function normalizeLensAffinity(raw: unknown): LensAffinityCounts {
  if (typeof raw !== "object" || raw === null) return Object.freeze({});
  const source = raw as Record<string, unknown>;
  const cleaned: Partial<Record<CoreLensId, number>> = {};
  for (const id of VALID_CORE_LENS_IDS) {
    const val = source[id];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      cleaned[id] = Math.floor(val);
    }
  }
  return Object.freeze(cleaned);
}

export function resolvePreferredLensFromAffinity(affinity: LensAffinityCounts): CoreLensId | null {
  let bestId: CoreLensId | null = null;
  let bestScore = 0;
  for (const candidate of VALID_CORE_LENS_IDS) {
    const score = affinity[candidate] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestId = candidate;
    }
  }
  return bestId;
}

function defaultPrefsRecord(legacyMigrated = false): FreshIdeasUserPrefsRecord {
  return Object.freeze({
    schemaVersion: "1",
    legacyMigrated,
    config: DEFAULT_FRESH_IDEAS_USER_CONFIG,
    lensAffinity: Object.freeze({}),
  });
}

function parseStoredPrefsRecord(raw: string | null): FreshIdeasUserPrefsRecord | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("schemaVersion" in parsed) ||
      parsed.schemaVersion !== "1" ||
      !("config" in parsed) ||
      !("lensAffinity" in parsed)
    ) {
      return null;
    }
    const obj = parsed as {
      readonly legacyMigrated?: unknown;
      readonly config: unknown;
      readonly lensAffinity: unknown;
    };
    return Object.freeze({
      schemaVersion: "1",
      legacyMigrated: obj.legacyMigrated === true,
      config: normalizeUserConfig(obj.config),
      lensAffinity: normalizeLensAffinity(obj.lensAffinity),
    });
  } catch {
    return null;
  }
}

function readBrowserLegacyKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function createFreshIdeasUserPrefsRepository({
  acquireDatabase,
  readLegacyConfig = () => readBrowserLegacyKey(FRESH_IDEAS_USER_CONFIG_STORAGE_KEY),
  readLegacyAffinity = () => readBrowserLegacyKey(FRESH_IDEAS_LENS_AFFINITY_STORAGE_KEY),
}: {
  readonly acquireDatabase: () => Promise<StudioLocalKvDatabase>;
  readonly readLegacyConfig?: () => string | null;
  readonly readLegacyAffinity?: () => string | null;
}) {
  const kvStore = createStudioLocalKvStore({
    acquireDatabase,
    namespace: FRESH_IDEAS_PREFS_NAMESPACE,
  });

  let tail: Promise<void> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = tail.then(work);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function readExisting(): Promise<FreshIdeasUserPrefsRecord | null> {
    return parseStoredPrefsRecord(await kvStore.get(FRESH_IDEAS_PREFS_KEY));
  }

  async function writeRecord(record: FreshIdeasUserPrefsRecord): Promise<FreshIdeasUserPrefsRecord> {
    await kvStore.set(FRESH_IDEAS_PREFS_KEY, JSON.stringify(record));
    return record;
  }

  return {
    namespace: FRESH_IDEAS_PREFS_NAMESPACE,
    load: (): Promise<FreshIdeasUserPrefsLoadResult> =>
      enqueue(async () => {
        const stored = await readExisting();
        if (stored) {
          return Object.freeze({
            record: stored,
            preferredLensId: resolvePreferredLensFromAffinity(stored.lensAffinity),
            hydratedFromStore: true,
            migratedFromLegacy: false,
          });
        }

        const rawLegacyConfig = readLegacyConfig();
        const rawLegacyAffinity = readLegacyAffinity();
        if (rawLegacyConfig === null && rawLegacyAffinity === null) {
          const empty = defaultPrefsRecord(false);
          return Object.freeze({
            record: empty,
            preferredLensId: null,
            hydratedFromStore: false,
            migratedFromLegacy: false,
          });
        }

        let legacyConfig = DEFAULT_FRESH_IDEAS_USER_CONFIG;
        if (rawLegacyConfig !== null) {
          try {
            legacyConfig = normalizeUserConfig(JSON.parse(rawLegacyConfig));
          } catch {
            legacyConfig = DEFAULT_FRESH_IDEAS_USER_CONFIG;
          }
        }
        let legacyAffinity: LensAffinityCounts = Object.freeze({});
        if (rawLegacyAffinity !== null) {
          try {
            legacyAffinity = normalizeLensAffinity(JSON.parse(rawLegacyAffinity));
          } catch {
            legacyAffinity = Object.freeze({});
          }
        }

        const migrated: FreshIdeasUserPrefsRecord = Object.freeze({
          schemaVersion: "1",
          legacyMigrated: true,
          config: legacyConfig,
          lensAffinity: legacyAffinity,
        });
        await writeRecord(migrated);
        return Object.freeze({
          record: migrated,
          preferredLensId: resolvePreferredLensFromAffinity(migrated.lensAffinity),
          hydratedFromStore: true,
          migratedFromLegacy: true,
        });
      }),

    saveConfig: (config: FreshIdeasUserConfig): Promise<FreshIdeasUserPrefsRecord> =>
      enqueue(async () => {
        const current = (await readExisting()) ?? defaultPrefsRecord(false);
        const next: FreshIdeasUserPrefsRecord = Object.freeze({
          schemaVersion: "1",
          legacyMigrated: current.legacyMigrated,
          config: normalizeUserConfig(config),
          lensAffinity: current.lensAffinity,
        });
        return writeRecord(next);
      }),

    recordLensAffinity: (
      lensId: CoreLensId,
    ): Promise<{ readonly record: FreshIdeasUserPrefsRecord; readonly preferredLensId: CoreLensId }> =>
      enqueue(async () => {
        const current = (await readExisting()) ?? defaultPrefsRecord(false);
        const nextAffinity: Partial<Record<CoreLensId, number>> = { ...current.lensAffinity };
        nextAffinity[lensId] = (nextAffinity[lensId] ?? 0) + 1;
        const next: FreshIdeasUserPrefsRecord = Object.freeze({
          schemaVersion: "1",
          legacyMigrated: current.legacyMigrated,
          config: current.config,
          lensAffinity: Object.freeze(nextAffinity),
        });
        await writeRecord(next);
        return Object.freeze({
          record: next,
          preferredLensId: resolvePreferredLensFromAffinity(next.lensAffinity) ?? lensId,
        });
      }),
  };
}

export const freshIdeasUserPrefs = createFreshIdeasUserPrefsRepository({
  acquireDatabase: async () => {
    const { acquireStudioLocalDatabase } = await import("../studio-local-database-runtime");
    return acquireStudioLocalDatabase();
  },
});
