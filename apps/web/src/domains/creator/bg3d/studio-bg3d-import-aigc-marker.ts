/** Read positive AI disclosure evidence from a verified GLB. Never infer usage rights. */
import { combineStudioBg3dImportAiUseStatus, hasStudioBg3dImportAiUse } from "./studio-bg3d-import-ai-use";
import {
  createStudioBg3dImportSaveScope, raceStudioBg3dImportSave, STUDIO_BG3D_IMPORT_SAVE_TIMEOUT_MS,
  StudioBg3dImportSaveInterrupted,
} from "./studio-bg3d-import-save-interrupt";

import type { Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import type { StudioBg3dImportAiUse, StudioBg3dImportAiUseStatus } from "./studio-bg3d-import-ai-use";

const MAX_GLB_JSON_BYTES = 4 * 1024 * 1024;
const MAX_MARKER_BYTES = 4096;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function markerIdentifier(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

const WROTE_STATUSES = new Set<StudioBg3dImportAiUseStatus>(["saved", "existing", "partial"]);
const INCOMPLETE_STATUSES = new Set<StudioBg3dImportAiUseStatus>(["failed", "cancelled"]);

export function mergeImportWriteStatus(
  current: StudioBg3dImportAiUseStatus,
  next: StudioBg3dImportAiUseStatus,
): StudioBg3dImportAiUseStatus {
  if (
    (WROTE_STATUSES.has(current) && INCOMPLETE_STATUSES.has(next))
    || (WROTE_STATUSES.has(next) && INCOMPLETE_STATUSES.has(current))
  ) {
    return "partial";
  }
  return combineStudioBg3dImportAiUseStatus(current, next);
}

function enqueueImportAiUseGroup(
  groups: Map<string, { records: Bg3dVerifiedStoredRecord[]; aiUse: StudioBg3dImportAiUse }>,
  item: Bg3dVerifiedStoredRecord,
  aiUse: StudioBg3dImportAiUse,
): void {
  const key = `${aiUse.aiGenerated ?? "unknown"}:${aiUse.aiTraining ?? "unknown"}`;
  const group = groups.get(key) ?? { records: [], aiUse };
  group.records.push(item);
  groups.set(key, group);
}

/** The provider's explicit AIGC label is positive evidence only, not an entitlement receipt.
 * Read bounded JSON and leave the original immutable Blob (including the marker) untouched.
 */
export async function hasStudioBg3dPositiveAigcMarker(blob: Blob): Promise<boolean> {
  if (blob.size < 20) return false;
  try {
    const head = new DataView(await blob.slice(0, 20).arrayBuffer());
    if (head.byteLength !== 20 || head.getUint32(0, true) !== 0x46546c67
      || head.getUint32(4, true) !== 2 || head.getUint32(8, true) !== blob.size
      || head.getUint32(16, true) !== 0x4e4f534a) return false;
    const length = head.getUint32(12, true);
    if (length === 0 || length % 4 !== 0 || length > MAX_GLB_JSON_BYTES || length > blob.size - 20) return false;
    const bytes = await blob.slice(20, 20 + length).arrayBuffer();
    if (bytes.byteLength !== length) return false;
    const json: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const raw = record(record(record(json)?.asset)?.extras)?.AIGC;
    if (typeof raw !== "string" || raw.length > MAX_MARKER_BYTES || new TextEncoder().encode(raw).byteLength > MAX_MARKER_BYTES) return false;
    const marker = record(JSON.parse(raw));
    return marker?.Label === "1" && markerIdentifier(marker.ContentProducer) && markerIdentifier(marker.ProduceID)
      && markerIdentifier(marker.ContentPropagator) && markerIdentifier(marker.PropagateID);
  } catch {
    return false;
  }
}

/** Each immutable verified record carries its own hash; file names, order and batch mates
 * are not evidence. Existing metadata stays protected by the ordinary save module.
 * Marker scanning stays outside the save deadline so a slow GLB read cannot exhaust storage time.
 */
export async function persistStudioBg3dVerifiedImportAiUse(
  records: readonly Bg3dVerifiedStoredRecord[],
  selection: StudioBg3dImportAiUse | ((record: Bg3dVerifiedStoredRecord) => StudioBg3dImportAiUse),
  signal: AbortSignal,
  isCurrent: () => boolean,
  canNotify?: () => boolean,
): Promise<StudioBg3dImportAiUseStatus> {
  if (records.length === 0) return "skipped";
  if (signal.aborted || !isCurrent()) return "cancelled";
  let status: StudioBg3dImportAiUseStatus = "skipped";
  const seen = new Set<string>();
  const groups = new Map<string, { records: Bg3dVerifiedStoredRecord[]; aiUse: StudioBg3dImportAiUse }>();
  try {
    for (const item of records) {
      if (seen.has(item.contentHash)) continue;
      seen.add(item.contentHash);
      if (!isCurrent() || signal.aborted) return "cancelled";
      const choice = typeof selection === "function" ? selection(item) : selection;
      const positive = choice.aiGenerated !== "yes" && item.blob?.size === item.byteSize
        && await hasStudioBg3dPositiveAigcMarker(item.blob);
      if (positive && choice.aiGenerated === "no") {
        status = "marker-conflict";
        if (choice.aiTraining) enqueueImportAiUseGroup(groups, item, { aiTraining: choice.aiTraining });
        continue;
      }
      const aiUse: StudioBg3dImportAiUse = positive ? { ...choice, aiGenerated: "yes" } : choice;
      if (!hasStudioBg3dImportAiUse(aiUse)) continue;
      enqueueImportAiUseGroup(groups, item, aiUse);
    }
  } catch {
    return combineStudioBg3dImportAiUseStatus(status, "failed");
  }
  if (groups.size === 0) return status;
  const scope = createStudioBg3dImportSaveScope(signal, STUDIO_BG3D_IMPORT_SAVE_TIMEOUT_MS);
  try {
    const { persistStudioBg3dImportedAiUse } = await raceStudioBg3dImportSave(import("./studio-bg3d-import-asset-metadata"), scope);
    for (const { records: group, aiUse } of groups.values()) {
      if (!isCurrent() || scope.signal.aborted) {
        return mergeImportWriteStatus(status, "cancelled");
      }
      const write = persistStudioBg3dImportedAiUse(group, aiUse, {
        signal: scope.signal, ...(canNotify && { isSessionCurrent: isCurrent, canNotify }),
      });
      status = mergeImportWriteStatus(status, await raceStudioBg3dImportSave(write, scope));
    }
    return status;
  } catch (cause) {
    return mergeImportWriteStatus(status,
      cause instanceof StudioBg3dImportSaveInterrupted && cause.reason === "cancelled" ? "cancelled" : "failed");
  } finally {
    scope.dispose();
  }
}
