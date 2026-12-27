/**
 * 원고 내보내기 실제 권리 차단 게이트.
 *
 * - commercial 모드: CC-BY-NC / EDITORIAL-ONLY / GPL / AGPL / UNKNOWN / verified:false 1건 이상 시 "block"
 * - personal-backup 모드: 제한·미확인 소재가 있으면 "require-override"(명시 확인 체크박스 없이는 저장 불가 + 감사 기록)
 * - 샘플 주입 금지: 소재 0건일 때 통과로 포장하지 않고 metadataStatus="empty"를 정직하게 보고한다.
 */

import type { StudioWorkflowPackRightsReceipt } from "../assistant/studio-workflow-pack-rights-receipt";
import type { ExportArchiveRightsPayload } from "./studio-export-rights-receipt-adapter";
import { EMPTY_DOCUMENT_RIGHTS_NOTICE_KO } from "./studio-document-rights-collector";

export type ExportRightsGateMode = "commercial" | "personal-backup";
export type ExportRightsGateDecision = "allow" | "require-override" | "block";

export interface ExportRightsGateAsset {
  readonly assetId: string;
  readonly name: string;
  readonly licenseCode: string;
  readonly rawLicenseCode?: string;
  readonly commercialAllowed?: boolean;
  readonly verified?: boolean;
  readonly usedInCutIds?: readonly string[];
  readonly sourceOrigin?: string;
}

export interface ExportRightsGateBlockedItem {
  readonly assetId: string;
  readonly name: string;
  readonly licenseCode: string;
  readonly reasonsKo: readonly string[];
  readonly usedInCutIds: readonly string[];
}

export interface ExportRightsGateInput {
  readonly mode: ExportRightsGateMode;
  readonly assets: readonly ExportRightsGateAsset[];
  readonly receipt?: StudioWorkflowPackRightsReceipt | ExportArchiveRightsPayload | null;
  readonly personalBackupAcknowledged?: boolean;
  readonly requireMetadataForCommercial?: boolean;
}

export interface ExportRightsGateResult {
  readonly mode: ExportRightsGateMode;
  readonly decision: ExportRightsGateDecision;
  readonly canExport: boolean;
  readonly overrideRequired: boolean;
  readonly overrideSatisfied: boolean;
  readonly metadataStatus: "verified" | "restricted" | "empty";
  readonly checkedAssetCount: number;
  readonly blockedItems: readonly ExportRightsGateBlockedItem[];
  readonly summaryKo: string;
  readonly acknowledgementLabelKo: string | null;
  readonly emptyNoticeKo: string | null;
}

export interface ExportRightsAuditStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ExportRightsOverrideAuditRecord {
  readonly recordedAtIso: string;
  readonly mode: ExportRightsGateMode;
  readonly blockedCount: number;
  readonly blockedAssetIds: readonly string[];
  readonly acknowledgementTextKo: string;
}

export const EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY = "toonstudio.export-rights-override-audit";
const MAX_AUDIT_RECORDS = 50;

const NC_RE = /\b(CC-BY-NC-ND|CC-BY-NC-SA|CC-BY-NC|NON-COMMERCIAL|NC)\b|비상업|비영리/iu;
const EDITORIAL_RE = /\b(EDITORIAL-ONLY|EDITORIAL|PERSONAL-ONLY)\b/iu;
const GPL_RE = /\b(AGPL(?:-[\d.]+)?|GPL(?:-[\d.]+)?)\b/iu;
const UNKNOWN_RE = /\bUNKNOWN\b/iu;

export function personalBackupAcknowledgementLabelKo(blockedCount: number): string {
  return `비상업·미확인 소재 ${blockedCount}건이 포함된 개인 백업용 파일이며 상업 게시하지 않아요.`;
}

function isWorkflowPackReceipt(
  value: StudioWorkflowPackRightsReceipt | ExportArchiveRightsPayload,
): value is StudioWorkflowPackRightsReceipt {
  return "receiptSchemaVersion" in value;
}

function inspectAssetReasons(asset: ExportRightsGateAsset): readonly string[] {
  const reasons: string[] = [];
  const label = `${asset.rawLicenseCode ?? ""} ${asset.licenseCode}`.trim();
  if (NC_RE.test(label)) {
    reasons.push(`비상업 라이선스(${asset.rawLicenseCode || asset.licenseCode}): 상업 출고 불가`);
  }
  if (EDITORIAL_RE.test(label)) {
    reasons.push(`보도·개인 전용(${asset.rawLicenseCode || asset.licenseCode}): 상업 출고 불가`);
  }
  if (GPL_RE.test(label)) {
    reasons.push(`카피레프트 제한 라이선스(${asset.rawLicenseCode || asset.licenseCode}): 상업 출고 차단`);
  }
  if (UNKNOWN_RE.test(label)) {
    reasons.push("출처·라이선스 미확인(UNKNOWN): 권리 증빙 확인 전 출고 차단");
  }
  if (asset.commercialAllowed === false && reasons.length === 0) {
    reasons.push("상업 이용 권한 미승인 소재");
  }
  if (asset.verified === false) {
    reasons.push("라이선스 영수증 미검증 상태");
  }
  return Object.freeze(reasons);
}

/**
 * 실제 문서 소재와 Rights BOM 영수증을 바탕으로 내보내기 허용/명시 확인/차단을 판정한다.
 */
export function evaluateExportRightsGate(input: ExportRightsGateInput): ExportRightsGateResult {
  const blockedItems: ExportRightsGateBlockedItem[] = [];
  for (const asset of input.assets) {
    const reasonsKo = inspectAssetReasons(asset);
    if (reasonsKo.length > 0) {
      blockedItems.push(Object.freeze({
        assetId: asset.assetId,
        name: asset.name,
        licenseCode: asset.rawLicenseCode || asset.licenseCode,
        reasonsKo,
        usedInCutIds: Object.freeze([...(asset.usedInCutIds ?? [])]),
      }));
    }
  }

  if (input.receipt) {
    if (isWorkflowPackReceipt(input.receipt)) {
      if (!input.receipt.clearedForCommercialExport && blockedItems.every((item) => !item.assetId.startsWith("workflow-pack"))) {
        const licenseText = input.receipt.blockedLicenses.join(", ") || "UNKNOWN";
        blockedItems.push(Object.freeze({
          assetId: `workflow-pack-receipt:${input.receipt.packId}`,
          name: `${input.receipt.packName} Rights BOM 영수증`,
          licenseCode: licenseText,
          reasonsKo: Object.freeze([input.receipt.summary || "워크플로 팩 상업 출고 권리 미승인"]),
          usedInCutIds: Object.freeze([]),
        }));
      }
    } else if (input.receipt.attached && !input.receipt.clearedForCommercialExport) {
      blockedItems.push(Object.freeze({
        assetId: "workflow-pack-rights-receipt",
        name: input.receipt.filename ?? "워크플로 팩 Rights BOM 영수증",
        licenseCode: "NON-COMMERCIAL",
        reasonsKo: Object.freeze([input.receipt.summary || "첨부된 영수증이 상업 출고를 허용하지 않아요."]),
        usedInCutIds: Object.freeze([]),
      }));
    }
  }

  const frozenBlocked = Object.freeze(blockedItems);
  const hasBlocked = frozenBlocked.length > 0;
  const emptyMetadata = input.assets.length === 0 && !input.receipt;

  if (emptyMetadata && input.mode === "commercial" && input.requireMetadataForCommercial) {
    const emptyBlockItem: ExportRightsGateBlockedItem = Object.freeze({
      assetId: "missing-rights-metadata",
      name: "문서 소재 출처 메타데이터",
      licenseCode: "UNKNOWN",
      reasonsKo: Object.freeze([EMPTY_DOCUMENT_RIGHTS_NOTICE_KO]),
      usedInCutIds: Object.freeze([]),
    });
    return Object.freeze({
      mode: input.mode,
      decision: "block",
      canExport: false,
      overrideRequired: false,
      overrideSatisfied: false,
      metadataStatus: "empty",
      checkedAssetCount: 0,
      blockedItems: Object.freeze([emptyBlockItem]),
      summaryKo: EMPTY_DOCUMENT_RIGHTS_NOTICE_KO,
      acknowledgementLabelKo: null,
      emptyNoticeKo: EMPTY_DOCUMENT_RIGHTS_NOTICE_KO,
    });
  }

  if (!hasBlocked) {
    return Object.freeze({
      mode: input.mode,
      decision: "allow",
      canExport: true,
      overrideRequired: false,
      overrideSatisfied: true,
      metadataStatus: emptyMetadata ? "empty" : "verified",
      checkedAssetCount: input.assets.length,
      blockedItems: frozenBlocked,
      summaryKo: emptyMetadata
        ? EMPTY_DOCUMENT_RIGHTS_NOTICE_KO
        : `확인한 소재 ${input.assets.length}건에서 출고 차단 사유가 없어요.`,
      acknowledgementLabelKo: null,
      emptyNoticeKo: emptyMetadata ? EMPTY_DOCUMENT_RIGHTS_NOTICE_KO : null,
    });
  }

  if (input.mode === "commercial") {
    return Object.freeze({
      mode: input.mode,
      decision: "block",
      canExport: false,
      overrideRequired: false,
      overrideSatisfied: false,
      metadataStatus: "restricted",
      checkedAssetCount: input.assets.length,
      blockedItems: frozenBlocked,
      summaryKo: `상업 출고 불가·미확인 소재 ${frozenBlocked.length}건이 있어 저장을 막았어요. 검증된 CC0 소재로 교체하거나 권리 증빙을 등록해 주세요.`,
      acknowledgementLabelKo: null,
      emptyNoticeKo: null,
    });
  }

  const ackLabel = personalBackupAcknowledgementLabelKo(frozenBlocked.length);
  const ack = input.personalBackupAcknowledged === true;
  return Object.freeze({
    mode: input.mode,
    decision: "require-override",
    canExport: ack,
    overrideRequired: true,
    overrideSatisfied: ack,
    metadataStatus: "restricted",
    checkedAssetCount: input.assets.length,
    blockedItems: frozenBlocked,
    summaryKo: ack
      ? `개인 백업 명시 확인이 완료됐어요(${frozenBlocked.length}건 · 상업 게시 금지).`
      : `비상업·미확인 소재 ${frozenBlocked.length}건이 있어요. 아래 확인란을 체크해야 개인 백업으로 저장할 수 있어요.`,
    acknowledgementLabelKo: ackLabel,
    emptyNoticeKo: null,
  });
}

export class ExportRightsGateBlockedError extends Error {
  readonly result: ExportRightsGateResult;

  constructor(result: ExportRightsGateResult) {
    super(result.summaryKo);
    this.name = "ExportRightsGateBlockedError";
    this.result = result;
  }
}

function defaultAuditStorage(): ExportRightsAuditStorage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

export function listExportRightsOverrideAudits(
  storage: ExportRightsAuditStorage | null = defaultAuditStorage(),
): readonly ExportRightsOverrideAuditRecord[] {
  if (!storage) return Object.freeze([]);
  try {
    const raw = storage.getItem(EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY);
    if (!raw) return Object.freeze([]);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return Object.freeze([]);
    return Object.freeze(parsed.filter((entry): entry is ExportRightsOverrideAuditRecord => (
      typeof entry === "object"
      && entry !== null
      && typeof (entry as ExportRightsOverrideAuditRecord).recordedAtIso === "string"
      && typeof (entry as ExportRightsOverrideAuditRecord).blockedCount === "number"
      && Array.isArray((entry as ExportRightsOverrideAuditRecord).blockedAssetIds)
    )));
  } catch {
    return Object.freeze([]);
  }
}

export function recordExportRightsOverrideAudit(
  result: ExportRightsGateResult,
  options: {
    readonly storage?: ExportRightsAuditStorage | null;
    readonly nowIso?: string;
  } = {},
): {
  readonly recorded: boolean;
  readonly record: ExportRightsOverrideAuditRecord;
  readonly warningKo: string | null;
} {
  const record: ExportRightsOverrideAuditRecord = Object.freeze({
    recordedAtIso: options.nowIso ?? new Date().toISOString(),
    mode: result.mode,
    blockedCount: result.blockedItems.length,
    blockedAssetIds: Object.freeze(result.blockedItems.map((item) => item.assetId)),
    acknowledgementTextKo: result.acknowledgementLabelKo ?? personalBackupAcknowledgementLabelKo(result.blockedItems.length),
  });
  const storage = options.storage === undefined ? defaultAuditStorage() : options.storage;
  if (!storage) {
    return {
      recorded: false,
      record,
      warningKo: "이 환경에서는 감사 기록 저장소를 사용할 수 없어 로컬에 남기지 못했어요.",
    };
  }
  try {
    const existing = listExportRightsOverrideAudits(storage);
    const next = [...existing, record].slice(-MAX_AUDIT_RECORDS);
    storage.setItem(EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY, JSON.stringify(next));
    return { recorded: true, record, warningKo: null };
  } catch {
    return {
      recorded: false,
      record,
      warningKo: "개인 백업 확인 감사 기록 저장에 실패했어요.",
    };
  }
}

/**
 * fail-closed 내보내기 가드: 차단 또는 미확인 개인 백업 시 ExportRightsGateBlockedError를 던진다.
 * 개인 백업 명시 확인이 통과되면 감사 기록을 함께 남긴다.
 */
export function assertExportRightsGateCleared(
  input: ExportRightsGateInput,
  options: {
    readonly storage?: ExportRightsAuditStorage | null;
    readonly nowIso?: string;
  } = {},
): ExportRightsGateResult {
  const result = evaluateExportRightsGate(input);
  if (!result.canExport) {
    throw new ExportRightsGateBlockedError(result);
  }
  if (result.decision === "require-override" && result.overrideSatisfied) {
    recordExportRightsOverrideAudit(result, options);
  }
  return result;
}
