import {
  DIVISION_LAYER_FOLDERS,
  DIVISION_LEDGER_STATUSES,
  DIVISION_ROLE_CODES,
  DIVISION_SETTLEMENT_MODELS,
  DIVISION_SLICE_STATUSES,
  DIVISION_STAGE_CODES,
  type DivisionLayerFolder,
  type DivisionLedgerStatus,
  type DivisionRoleCode,
  type DivisionSettlementModel,
  type DivisionSliceStatus,
  type DivisionStageCode,
} from "@toonstudio/contracts/production-division";

import { api } from "@/platform/api";

/** 서버에 저장된 회차 컷 슬라이스 한 건. */
export interface DivisionServerSlice {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly stageCode: DivisionStageCode;
  readonly cutStart: number;
  readonly cutEnd: number;
  readonly allowedFolders: readonly DivisionLayerFolder[];
  readonly assigneeUserId: string | null;
  readonly status: DivisionSliceStatus;
  readonly leaseExpiresAt: string | null;
  readonly latestRevHash: string | null;
  readonly dueAt: string | null;
  readonly updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * 서버 응답을 화면이 믿을 수 있는 모양으로 좁힌다.
 * 계약과 다른 행은 버리고, 목록 자체가 없으면 오류로 알린다.
 */
export function parseDivisionServerSlices(value: unknown): readonly DivisionServerSlice[] {
  if (!isRecord(value) || !Array.isArray(value.slices)) {
    throw new Error("서버 슬라이스 목록을 확인하지 못했어요.");
  }
  return value.slices.flatMap((entry): DivisionServerSlice[] => {
    if (!isRecord(entry)) return [];
    if (
      typeof entry.id !== "string"
      || typeof entry.projectId !== "string"
      || typeof entry.episodeId !== "string"
      || !isOneOf(DIVISION_STAGE_CODES, entry.stageCode)
      || !isOneOf(DIVISION_SLICE_STATUSES, entry.status)
      || !Number.isSafeInteger(entry.cutStart)
      || !Number.isSafeInteger(entry.cutEnd)
      || typeof entry.updatedAt !== "string"
    ) {
      return [];
    }
    const allowedFolders = Array.isArray(entry.allowedFolders)
      ? entry.allowedFolders.filter((folder): folder is DivisionLayerFolder =>
          isOneOf(DIVISION_LAYER_FOLDERS, folder),
        )
      : [];
    return [{
      id: entry.id,
      projectId: entry.projectId,
      episodeId: entry.episodeId,
      stageCode: entry.stageCode,
      cutStart: entry.cutStart as number,
      cutEnd: entry.cutEnd as number,
      allowedFolders,
      assigneeUserId: nullableText(entry.assigneeUserId),
      status: entry.status,
      leaseExpiresAt: nullableText(entry.leaseExpiresAt),
      latestRevHash: nullableText(entry.latestRevHash),
      dueAt: nullableText(entry.dueAt),
      updatedAt: entry.updatedAt,
    }];
  });
}

export async function fetchDivisionServerSlices(
  projectId: string,
  episodeId: string,
): Promise<readonly DivisionServerSlice[]> {
  const body = await api.get<unknown>(
    `/production/projects/${encodeURIComponent(projectId)}/episodes/${encodeURIComponent(episodeId)}/slices`,
  );
  return parseDivisionServerSlices(body);
}

export async function transitionDivisionServerSlice(
  sliceId: string,
  toStatus: DivisionSliceStatus,
): Promise<DivisionServerSlice> {
  const body = await api.post<unknown>(
    `/production/slices/${encodeURIComponent(sliceId)}/transition`,
    { toStatus },
  );
  const [slice] = parseDivisionServerSlices({
    slices: isRecord(body) ? [body.slice] : [],
  });
  if (!slice) throw new Error("바뀐 슬라이스 상태를 확인하지 못했어요.");
  return slice;
}

/** 파이프라인 매트릭스의 공정 셀 상태. */
export type DivisionPipelineCellStatus =
  | "not_started"
  | "in_progress"
  | "retake"
  | "blocked"
  | "approved"
  | "stitched";

const PIPELINE_CELL_STATUSES: readonly DivisionPipelineCellStatus[] = [
  "not_started",
  "in_progress",
  "retake",
  "blocked",
  "approved",
  "stitched",
];

export interface DivisionPipelineStageCell {
  readonly stageCode: DivisionStageCode;
  readonly sliceCount: number;
  readonly totalCuts: number;
  readonly approvedCuts: number;
  readonly stitchedCuts: number;
  readonly retakeCount: number;
  readonly overdueSliceCount: number;
  readonly expiredLeaseCount: number;
  readonly completionRate: number;
  readonly status: DivisionPipelineCellStatus;
  readonly earliestDueAt: string | null;
  readonly assigneeUserIds: readonly string[];
}

export interface DivisionPipelineEpisodeRow {
  readonly episodeId: string;
  readonly weekSlot: string;
  readonly totalSlices: number;
  readonly totalCuts: number;
  readonly completedCuts: number;
  readonly completionRate: number;
  readonly overdueCount: number;
  readonly retakeCount: number;
  readonly stages: readonly DivisionPipelineStageCell[];
}

export interface DivisionPipelineMatrix {
  readonly projectId: string;
  readonly generatedAt: string;
  readonly windowWeeks: number;
  readonly stages: readonly DivisionStageCode[];
  readonly episodes: readonly DivisionPipelineEpisodeRow[];
  readonly riskSummary: {
    readonly overallHealth: "healthy" | "watch" | "critical";
    readonly totalEpisodes: number;
    readonly totalSlices: number;
    readonly overdueSlices: number;
    readonly retakeSlices: number;
    readonly expiredLeases: number;
    readonly activeLocksCount: number;
  };
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parsePipelineCell(value: unknown): DivisionPipelineStageCell | null {
  if (!isRecord(value)) return null;
  const numbers = [
    value.sliceCount,
    value.totalCuts,
    value.approvedCuts,
    value.stitchedCuts,
    value.retakeCount,
    value.overdueSliceCount,
    value.expiredLeaseCount,
    value.completionRate,
  ].map(finiteNumber);
  if (
    !isOneOf(DIVISION_STAGE_CODES, value.stageCode)
    || !isOneOf(PIPELINE_CELL_STATUSES, value.status)
    || numbers.some((entry) => entry === null)
  ) {
    return null;
  }
  const [sliceCount, totalCuts, approvedCuts, stitchedCuts, retakeCount, overdueSliceCount, expiredLeaseCount, completionRate] =
    numbers as number[];
  return {
    stageCode: value.stageCode,
    sliceCount,
    totalCuts,
    approvedCuts,
    stitchedCuts,
    retakeCount,
    overdueSliceCount,
    expiredLeaseCount,
    completionRate,
    status: value.status,
    earliestDueAt: nullableText(value.earliestDueAt),
    assigneeUserIds: Array.isArray(value.assigneeUserIds)
      ? value.assigneeUserIds.filter((entry): entry is string => typeof entry === "string")
      : [],
  };
}

/** 서버 파이프라인 매트릭스 응답을 화면이 믿을 수 있는 모양으로 좁힌다. */
export function parseDivisionPipelineMatrix(value: unknown): DivisionPipelineMatrix {
  if (!isRecord(value) || !Array.isArray(value.episodes) || !isRecord(value.riskSummary)) {
    throw new Error("서버 파이프라인 매트릭스를 확인하지 못했어요.");
  }
  const risk = value.riskSummary;
  const riskNumbers = [
    risk.totalEpisodes,
    risk.totalSlices,
    risk.overdueSlices,
    risk.retakeSlices,
    risk.expiredLeases,
    risk.activeLocksCount,
  ].map(finiteNumber);
  if (
    typeof value.projectId !== "string"
    || typeof value.generatedAt !== "string"
    || finiteNumber(value.windowWeeks) === null
    || !isOneOf(["healthy", "watch", "critical"] as const, risk.overallHealth)
    || riskNumbers.some((entry) => entry === null)
  ) {
    throw new Error("서버 파이프라인 매트릭스를 확인하지 못했어요.");
  }
  const [totalEpisodes, totalSlices, overdueSlices, retakeSlices, expiredLeases, activeLocksCount] =
    riskNumbers as number[];
  const episodes = value.episodes.flatMap((entry): DivisionPipelineEpisodeRow[] => {
    if (!isRecord(entry) || typeof entry.episodeId !== "string" || !Array.isArray(entry.stages)) {
      return [];
    }
    const numbers = [
      entry.totalSlices,
      entry.totalCuts,
      entry.completedCuts,
      entry.completionRate,
      entry.overdueCount,
      entry.retakeCount,
    ].map(finiteNumber);
    if (numbers.some((number) => number === null)) return [];
    const [rowSlices, rowCuts, completedCuts, completionRate, overdueCount, retakeCount] =
      numbers as number[];
    return [{
      episodeId: entry.episodeId,
      weekSlot: typeof entry.weekSlot === "string" ? entry.weekSlot : "",
      totalSlices: rowSlices,
      totalCuts: rowCuts,
      completedCuts,
      completionRate,
      overdueCount,
      retakeCount,
      stages: entry.stages.flatMap((cell) => {
        const parsed = parsePipelineCell(cell);
        return parsed ? [parsed] : [];
      }),
    }];
  });
  return {
    projectId: value.projectId,
    generatedAt: value.generatedAt,
    windowWeeks: value.windowWeeks as number,
    stages: Array.isArray(value.stages)
      ? value.stages.filter((stage): stage is DivisionStageCode => isOneOf(DIVISION_STAGE_CODES, stage))
      : [],
    episodes,
    riskSummary: {
      overallHealth: risk.overallHealth,
      totalEpisodes,
      totalSlices,
      overdueSlices,
      retakeSlices,
      expiredLeases,
      activeLocksCount,
    },
  };
}

export async function fetchDivisionPipelineMatrix(
  projectId: string,
  episodeIds: readonly string[],
  weeks = 5,
): Promise<DivisionPipelineMatrix> {
  const query = new URLSearchParams({ weeks: String(weeks) });
  if (episodeIds.length > 0) query.set("episodeIds", episodeIds.join(","));
  const body = await api.get<unknown>(
    `/production/projects/${encodeURIComponent(projectId)}/pipeline-matrix?${query.toString()}`,
  );
  return parseDivisionPipelineMatrix(body);
}

/** 서버 정산 원장 한 건과 계산된 지급액. */
export interface DivisionRoyaltyLedgerEntry {
  readonly id: string;
  readonly episodeId: string;
  readonly payeeUserId: string;
  readonly roleCode: DivisionRoleCode;
  readonly settlementModel: DivisionSettlementModel;
  readonly approvedCuts: number;
  readonly baseAmountKrw: number;
  readonly royaltyBps: number;
  readonly status: DivisionLedgerStatus;
  readonly settledAt: string | null;
  readonly grossPayoutKrw: number;
  readonly withholdingTaxKrw: number;
  readonly netPayoutKrw: number;
}

export interface DivisionRoyaltyLedger {
  readonly projectId: string;
  readonly viewerScope: "all" | "self";
  readonly parameters: {
    readonly grossRevenueKrw: number;
    readonly platformFeeBps: number;
    readonly netRevenueKrw: number;
    readonly withholdingTaxBps: number;
  };
  readonly entries: readonly DivisionRoyaltyLedgerEntry[];
  readonly summary: {
    readonly entryCount: number;
    readonly totalApprovedCuts: number;
    readonly totalGrossPayoutKrw: number;
    readonly totalWithholdingTaxKrw: number;
    readonly totalNetPayoutKrw: number;
  };
}

/** 서버 정산 원장 응답을 화면이 믿을 수 있는 모양으로 좁힌다. */
export function parseDivisionRoyaltyLedger(value: unknown): DivisionRoyaltyLedger {
  if (
    !isRecord(value)
    || typeof value.projectId !== "string"
    || !isOneOf(["all", "self"] as const, value.viewerScope)
    || !isRecord(value.parameters)
    || !isRecord(value.summary)
    || !Array.isArray(value.entries)
  ) {
    throw new Error("서버 정산 원장을 확인하지 못했어요.");
  }
  const parameterNumbers = [
    value.parameters.grossRevenueKrw,
    value.parameters.platformFeeBps,
    value.parameters.netRevenueKrw,
    value.parameters.withholdingTaxBps,
  ].map(finiteNumber);
  const summaryNumbers = [
    value.summary.entryCount,
    value.summary.totalApprovedCuts,
    value.summary.totalGrossPayoutKrw,
    value.summary.totalWithholdingTaxKrw,
    value.summary.totalNetPayoutKrw,
  ].map(finiteNumber);
  if ([...parameterNumbers, ...summaryNumbers].some((entry) => entry === null)) {
    throw new Error("서버 정산 원장을 확인하지 못했어요.");
  }
  const [grossRevenueKrw, platformFeeBps, netRevenueKrw, withholdingTaxBps] = parameterNumbers as number[];
  const [entryCount, totalApprovedCuts, totalGrossPayoutKrw, totalWithholdingTaxKrw, totalNetPayoutKrw] =
    summaryNumbers as number[];
  const entries = value.entries.flatMap((entry): DivisionRoyaltyLedgerEntry[] => {
    if (!isRecord(entry)) return [];
    const numbers = [
      entry.approvedCuts,
      entry.baseAmountKrw,
      entry.royaltyBps,
      entry.grossPayoutKrw,
      entry.withholdingTaxKrw,
      entry.netPayoutKrw,
    ].map(finiteNumber);
    if (
      typeof entry.id !== "string"
      || typeof entry.episodeId !== "string"
      || typeof entry.payeeUserId !== "string"
      || !isOneOf(DIVISION_ROLE_CODES, entry.roleCode)
      || !isOneOf(DIVISION_SETTLEMENT_MODELS, entry.settlementModel)
      || !isOneOf(DIVISION_LEDGER_STATUSES, entry.status)
      || numbers.some((number) => number === null)
    ) {
      return [];
    }
    const [approvedCuts, baseAmountKrw, royaltyBps, grossPayoutKrw, withholdingTaxKrw, netPayoutKrw] =
      numbers as number[];
    return [{
      id: entry.id,
      episodeId: entry.episodeId,
      payeeUserId: entry.payeeUserId,
      roleCode: entry.roleCode,
      settlementModel: entry.settlementModel,
      approvedCuts,
      baseAmountKrw,
      royaltyBps,
      status: entry.status,
      settledAt: nullableText(entry.settledAt),
      grossPayoutKrw,
      withholdingTaxKrw,
      netPayoutKrw,
    }];
  });
  return {
    projectId: value.projectId,
    viewerScope: value.viewerScope,
    parameters: { grossRevenueKrw, platformFeeBps, netRevenueKrw, withholdingTaxBps },
    entries,
    summary: {
      entryCount,
      totalApprovedCuts,
      totalGrossPayoutKrw,
      totalWithholdingTaxKrw,
      totalNetPayoutKrw,
    },
  };
}

export async function fetchDivisionRoyaltyLedger(
  projectId: string,
  input: { readonly grossRevenueKrw: number; readonly platformFeeBps: number },
): Promise<DivisionRoyaltyLedger> {
  const query = new URLSearchParams({
    grossRevenueKrw: String(Math.max(0, Math.trunc(input.grossRevenueKrw))),
    platformFeeBps: String(Math.min(9_000, Math.max(0, Math.trunc(input.platformFeeBps)))),
  });
  const body = await api.get<unknown>(
    `/production/projects/${encodeURIComponent(projectId)}/royalty-ledger?${query.toString()}`,
  );
  return parseDivisionRoyaltyLedger(body);
}

export interface DivisionPartitionInput {
  readonly projectId: string;
  readonly stageCode: DivisionStageCode;
  readonly totalCuts: number;
  readonly cutsPerSlice: number;
  readonly assigneeUserIds: readonly string[];
  readonly preset: "solo-plus-bg" | "duo-line-color" | "studio-9-role";
  readonly dueAt: string | null;
}

/**
 * 회차 컷을 공정 슬라이스로 분할한다. 기존 슬라이스 교체(replaceExisting)는
 * 승인·합본 외 행을 지우므로 이 경로에서는 보내지 않는다. 겹침은 서버가
 * 409로 막고, 권한이 없으면 403을 그대로 오류로 알린다.
 */
export async function partitionDivisionServerSlices(
  episodeId: string,
  input: DivisionPartitionInput,
): Promise<readonly DivisionServerSlice[]> {
  const body = await api.post<unknown>(
    `/production/episodes/${encodeURIComponent(episodeId)}/slices/partition`,
    {
      projectId: input.projectId,
      stageCode: input.stageCode,
      totalCuts: input.totalCuts,
      cutsPerSlice: input.cutsPerSlice,
      assigneeUserIds: [...input.assigneeUserIds],
      preset: input.preset,
      ...(input.dueAt ? { dueAt: input.dueAt } : {}),
      replaceExisting: false,
    },
  );
  return parseDivisionServerSlices(body);
}

export type DivisionQaVerdict = "approved" | "conditional" | "retake" | "rejected";

export interface DivisionQaInspectInput {
  readonly projectId: string;
  readonly revisionHash: string;
  readonly paletteDriftMax: number;
  readonly lineWidthCv: number;
  readonly colorscriptMoodDrift: number;
  readonly mobile375Ok: boolean;
  readonly rightsBomOk: boolean;
  readonly verdict: DivisionQaVerdict;
}

export interface DivisionQaInspectResult {
  readonly slice: DivisionServerSlice;
  readonly verdict: DivisionQaVerdict;
  readonly accrued: boolean;
  readonly cutsAdded: number;
  readonly amountAddedKrw: number;
}

/**
 * 제출된 슬라이스를 수동 검수한다. 지표는 검수자가 직접 입력한 값만 보내며,
 * 승인 시 서버가 리비전 해시를 기록하고 정산 원장에 적립한다.
 */
export async function inspectDivisionServerSliceQa(
  sliceId: string,
  input: DivisionQaInspectInput,
): Promise<DivisionQaInspectResult> {
  const body = await api.post<unknown>(
    `/production/slices/${encodeURIComponent(sliceId)}/qa-inspect`,
    { ...input, redlineStrokes: [] },
  );
  if (!isRecord(body) || !isRecord(body.inspection) || !isRecord(body.ledgerAccrual)) {
    throw new Error("검수 결과를 확인하지 못했어요.");
  }
  const [slice] = parseDivisionServerSlices({ slices: [body.slice] });
  const verdict = body.inspection.verdict;
  if (!slice || !isOneOf(["approved", "conditional", "retake", "rejected"] as const, verdict)) {
    throw new Error("검수 결과를 확인하지 못했어요.");
  }
  return {
    slice,
    verdict,
    accrued: body.ledgerAccrual.accrued === true,
    cutsAdded: finiteNumber(body.ledgerAccrual.cutsAdded) ?? 0,
    amountAddedKrw: finiteNumber(body.ledgerAccrual.amountAddedKrw) ?? 0,
  };
}

export interface DivisionStitchResult {
  readonly masterManuscriptHash: string;
  readonly totalCuts: number;
  readonly alreadyStitched: boolean;
  readonly stitchedSliceIds: readonly string[];
}

/** 공정 전체 슬라이스를 합본한다. 전 슬라이스 승인과 해시가 있어야 성공한다. */
export async function stitchDivisionServerStage(
  anchorSliceId: string,
  projectId: string,
): Promise<DivisionStitchResult> {
  const body = await api.post<unknown>(
    `/production/slices/${encodeURIComponent(anchorSliceId)}/stitch`,
    { projectId, stitchWholeStage: true },
  );
  if (
    !isRecord(body)
    || typeof body.masterManuscriptHash !== "string"
    || finiteNumber(body.totalCuts) === null
    || !Array.isArray(body.stitchedSliceIds)
  ) {
    throw new Error("합본 결과를 확인하지 못했어요.");
  }
  return {
    masterManuscriptHash: body.masterManuscriptHash,
    totalCuts: body.totalCuts as number,
    alreadyStitched: body.alreadyStitched === true,
    stitchedSliceIds: body.stitchedSliceIds.filter(
      (entry): entry is string => typeof entry === "string",
    ),
  };
}

/** 서버에 저장된 활성 바이너리 잠금 한 건. */
export interface DivisionBinaryLock {
  readonly assetKey: string;
  readonly projectId: string;
  readonly holderUserId: string;
  readonly lockReason: string;
  readonly expiresAt: string;
}

export function parseDivisionBinaryLocks(
  value: unknown,
): readonly DivisionBinaryLock[] {
  if (!isRecord(value) || !Array.isArray(value.locks)) {
    throw new Error("서버 잠금 목록을 확인하지 못했어요.");
  }
  return value.locks.flatMap((entry): DivisionBinaryLock[] => {
    if (!isRecord(entry)) return [];
    if (
      typeof entry.assetKey !== "string"
      || typeof entry.projectId !== "string"
      || typeof entry.holderUserId !== "string"
      || typeof entry.expiresAt !== "string"
    ) {
      return [];
    }
    return [{
      assetKey: entry.assetKey,
      projectId: entry.projectId,
      holderUserId: entry.holderUserId,
      lockReason: typeof entry.lockReason === "string" ? entry.lockReason : "",
      expiresAt: entry.expiresAt,
    }];
  });
}

export async function fetchDivisionBinaryLocks(
  projectId: string,
): Promise<readonly DivisionBinaryLock[]> {
  const body = await api.get<unknown>(
    `/production/projects/${encodeURIComponent(projectId)}/locks`,
  );
  return parseDivisionBinaryLocks(body);
}
