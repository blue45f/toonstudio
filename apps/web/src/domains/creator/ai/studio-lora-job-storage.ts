import type { StudioArtistStyleTrait, StudioLoraJobLifecycle, StudioLoraTrainingJob } from "./studio-lora-training";
import { currentStudioLoraAccountScope } from "./studio-lora-job-scope";
import { isLegacyLocalStudioLoraJob } from "./studio-lora-legacy-presets";
import { isStudioLoraPublicUrl, isStudioLoraRequestId, isStudioLoraWeightsFile } from "./studio-lora-protocol";

export interface StudioLoraJobStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const STUDIO_LORA_JOBS_STORAGE_KEY = "toonstudio-studio-lora-jobs-v1";
export const STUDIO_LORA_JOBS_CHANGED_EVENT = "toonstudio:lora-jobs-changed";

export function studioLoraJobsStorageKey(scope: string | null): string {
  return scope ? `${STUDIO_LORA_JOBS_STORAGE_KEY}:${scope}` : STUDIO_LORA_JOBS_STORAGE_KEY;
}

export function browserStudioLoraJobStorage(): StudioLoraJobStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readJobString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function readJobErrorParams(record: Record<string, unknown>): Readonly<Record<string, string | number>> | null {
  const value = record["lastErrorParams"];
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const params: Record<string, string | number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "string") params[key] = entry;
    else if (typeof entry === "number" && Number.isFinite(entry)) params[key] = entry;
    else return null;
  }
  return params;
}

function normalizeStudioStyleTrait(value: unknown): StudioArtistStyleTrait | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const lineWeight = readJobString(record, "lineWeight");
  const shadingMode = readJobString(record, "shadingMode");
  const paletteMood = readJobString(record, "paletteMood");
  if (lineWeight !== "fine" && lineWeight !== "balanced" && lineWeight !== "bold" && lineWeight !== "brush") {
    return null;
  }
  if (shadingMode !== "cel" && shadingMode !== "soft-gradient" && shadingMode !== "hatching" && shadingMode !== "painterly") {
    return null;
  }
  if (paletteMood !== "vibrant" && paletteMood !== "pastel" && paletteMood !== "monochrome" && paletteMood !== "noir") {
    return null;
  }
  const artistAttribution = readJobString(record, "artistAttribution")?.trim();
  return Object.freeze({
    lineWeight,
    shadingMode,
    paletteMood,
    ...(artistAttribution ? { artistAttribution } : {}),
  });
}

function normalizeStudioLoraJob(value: unknown): StudioLoraTrainingJob | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const id = readJobString(record, "id");
  const characterId = readJobString(record, "characterId");
  const characterLabel = readJobString(record, "characterLabel");
  const triggerWord = readJobString(record, "triggerWord");
  const providerRequestId = readJobString(record, "providerRequestId");
  const status = readJobString(record, "status");
  const kind = readJobString(record, "kind");
  const createdAt = readJobString(record, "createdAt");
  const updatedAt = readJobString(record, "updatedAt");
  const lifecycle = readJobString(record, "lifecycle");
  const lifecycleValues: readonly string[] = ["preparing", "submitting", "submission-unknown", "cancel-requested", "cancelled", "unverified"];
  if (lifecycle && !lifecycleValues.includes(lifecycle)) return null;
  if (!id || !characterId || !characterLabel || !triggerWord || providerRequestId === null || !createdAt || !updatedAt
    || !Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt))) {
    return null;
  }
  if (providerRequestId && !isStudioLoraRequestId(providerRequestId)) return null;
  if (status !== "queued" && status !== "training" && status !== "completed" && status !== "failed") return null;
  if (kind !== "character" && kind !== "style") return null;
  const trainingImageCount = record["trainingImageCount"];
  const artistOwnershipConfirmed =
    typeof record["artistOwnershipConfirmed"] === "boolean" ? record["artistOwnershipConfirmed"] : undefined;
  const styleTraits =
    record["styleTraits"] !== undefined ? normalizeStudioStyleTrait(record["styleTraits"]) : undefined;
  const accountScope = readJobString(record, "accountScope");
  if (accountScope !== null && !/^fal:[a-f0-9]{64}$/u.test(accountScope)) return null;
  const resultVerifiedAt = readJobString(record, "resultVerifiedAt");
  const loraFileUrl = readJobString(record, "loraFileUrl");
  const legacyLocalPreset = isLegacyLocalStudioLoraJob({
    providerRequestId, loraFileUrl, legacyLocalPreset: record["legacyLocalPreset"] === true,
  });
  const verifiedResult = !legacyLocalPreset && resultVerifiedAt && Number.isFinite(Date.parse(resultVerifiedAt))
    && record["provider"] === "fal" && accountScope && providerRequestId
    && isStudioLoraWeightsFile({ url: loraFileUrl });
  return Object.freeze({
    id,
    characterId,
    characterLabel,
    triggerWord,
    kind,
    providerRequestId,
    statusUrl: readJobString(record, "statusUrl"),
    responseUrl: readJobString(record, "responseUrl"),
    status,
    loraFileUrl: isStudioLoraPublicUrl(loraFileUrl) ? loraFileUrl : null,
    configFileUrl: isStudioLoraPublicUrl(record["configFileUrl"]) ? record["configFileUrl"] : null,
    trainingImageCount: typeof trainingImageCount === "number" && Number.isFinite(trainingImageCount)
      ? trainingImageCount
      : 0,
    createdAt,
    updatedAt,
    lastError: readJobString(record, "lastError"),
    lastErrorParams: readJobErrorParams(record),
    ...(record["provider"] === "fal" ? { provider: "fal" as const } : {}),
    ...(accountScope ? { accountScope } : {}),
    ...(readJobString(record, "providerModelId") ? { providerModelId: readJobString(record, "providerModelId") ?? undefined } : {}),
    ...(readJobString(record, "inputFingerprint") ? { inputFingerprint: readJobString(record, "inputFingerprint") ?? undefined } : {}),
    cancelUrl: readJobString(record, "cancelUrl"),
    resultVerifiedAt: verifiedResult ? resultVerifiedAt : null,
    ...(legacyLocalPreset ? { legacyLocalPreset: true } : {}),
    lifecycle: status === "completed" && !verifiedResult ? "unverified" : lifecycle as StudioLoraJobLifecycle | null,
    ...(artistOwnershipConfirmed !== undefined ? { artistOwnershipConfirmed } : {}),
    ...(styleTraits !== undefined ? { styleTraits } : {}),
  });
}

/** 손상된 원장은 덮어쓰지 않고 오류로 보존한다. */
export function loadStudioLoraJobs(
  storage: StudioLoraJobStorage | null | undefined,
  scope: string | null = currentStudioLoraAccountScope(),
): readonly StudioLoraTrainingJob[] {
  return readStudioLoraJobSnapshot(storage, scope).jobs;
}

export function readStudioLoraJobSnapshot(storage: StudioLoraJobStorage | null | undefined, scope: string | null) {
  const empty: readonly StudioLoraTrainingJob[] = [];
  if (!storage) return { jobs: empty, error: true };
  try {
    const raw = storage.getItem(studioLoraJobsStorageKey(scope));
    if (!raw) return { jobs: empty, error: false };
    if (raw.length > 2 * 1024 * 1024) return { jobs: empty, error: true };
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 100) return { jobs: empty, error: true };
    const jobs: StudioLoraTrainingJob[] = [];
    const ids = new Set<string>();
    for (const item of parsed) {
      const job = normalizeStudioLoraJob(item);
      if (!job || ids.has(job.id) || (scope && job.accountScope !== scope)) return { jobs: empty, error: true };
      ids.add(job.id); jobs.push(job);
    }
    return { jobs: Object.freeze(jobs), error: false };
  } catch { return { jobs: empty, error: true }; }
}

/** 잡 목록 저장. 성공 여부를 돌려준다(실패를 숨기지 않는다). */
export function saveStudioLoraJobs(
  storage: StudioLoraJobStorage | null | undefined,
  jobs: readonly StudioLoraTrainingJob[],
  scope: string | null = currentStudioLoraAccountScope(),
): boolean {
  if (!storage || jobs.length > 100 || jobs.some((job) => scope && job.accountScope && job.accountScope !== scope)) return false;
  try {
    const key = studioLoraJobsStorageKey(scope);
    const raw = JSON.stringify(jobs.map((job) => scope ? { ...job, provider: "fal", accountScope: scope } : job));
    if (raw.length > 2 * 1024 * 1024) return false;
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) return false;
    if (typeof window !== "undefined") window.dispatchEvent(new Event(STUDIO_LORA_JOBS_CHANGED_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function upsertStudioLoraJob(
  jobs: readonly StudioLoraTrainingJob[],
  next: StudioLoraTrainingJob,
): readonly StudioLoraTrainingJob[] {
  const index = jobs.findIndex((job) => job.id === next.id);
  if (index < 0) return Object.freeze([next, ...jobs]);
  const copy = [...jobs];
  copy[index] = next;
  return Object.freeze(copy);
}

export function removeStudioLoraJob(
  jobs: readonly StudioLoraTrainingJob[],
  jobId: string,
): readonly StudioLoraTrainingJob[] {
  return Object.freeze(jobs.filter((job) => job.id !== jobId));
}
