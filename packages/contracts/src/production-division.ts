import { z } from "zod";

/**
 * 분업 OS 공유 계약 정본.
 * 서버 DTO와 웹 허브가 같은 단계·역할·폴더·슬라이스 상태 어휘를 쓴다.
 * 폴더명은 서버 정본(10_BG3D)으로 통일한다.
 */

export const DIVISION_STAGE_CODES = [
  "script",
  "storyboard",
  "bg3d",
  "line",
  "flat",
  "shade",
  "fx",
  "lettering",
  "qa_final",
] as const;
export type DivisionStageCode = (typeof DIVISION_STAGE_CODES)[number];

export const DIVISION_ROLE_CODES = [
  "pd",
  "art_director",
  "writer",
  "storyboard",
  "bg3d",
  "line",
  "flat",
  "shade",
  "finishing_lettering",
] as const;
export type DivisionRoleCode = (typeof DIVISION_ROLE_CODES)[number];

export const DIVISION_LAYER_FOLDERS = [
  "00_CONTI",
  "10_BG3D",
  "20_LINE",
  "30_FLAT",
  "40_SHADE",
  "50_FX",
  "60_LETTERING",
  "99_AD_REDLINE",
] as const;
export type DivisionLayerFolder = (typeof DIVISION_LAYER_FOLDERS)[number];

export const DIVISION_SLICE_STATUSES = [
  "assigned",
  "in_progress",
  "submitted",
  "in_qa",
  "retake",
  "approved",
  "stitched",
] as const;
export type DivisionSliceStatus = (typeof DIVISION_SLICE_STATUSES)[number];

export const DIVISION_QA_VERDICTS = [
  "approved",
  "conditional",
  "retake",
  "rejected",
] as const;
export type DivisionQaVerdict = (typeof DIVISION_QA_VERDICTS)[number];

export const DIVISION_SETTLEMENT_MODELS = [
  "hybrid-base-plus-royalty",
  "mg-recoup-rs",
  "per-cut",
  "flat",
] as const;
export type DivisionSettlementModel = (typeof DIVISION_SETTLEMENT_MODELS)[number];

export const DIVISION_LEDGER_STATUSES = [
  "accruing",
  "ready",
  "settled",
  "disputed",
  "void",
] as const;
export type DivisionLedgerStatus = (typeof DIVISION_LEDGER_STATUSES)[number];

export const DIVISION_TEAM_PRESETS = [
  "solo-plus-bg",
  "duo-line-color",
  "studio-9-role",
] as const;
export type DivisionTeamPreset = (typeof DIVISION_TEAM_PRESETS)[number];

export const DivisionStageCodeSchema = z.enum(DIVISION_STAGE_CODES);
export const DivisionRoleCodeSchema = z.enum(DIVISION_ROLE_CODES);
export const DivisionLayerFolderSchema = z.enum(DIVISION_LAYER_FOLDERS);
export const DivisionSliceStatusSchema = z.enum(DIVISION_SLICE_STATUSES);
export const DivisionQaVerdictSchema = z.enum(DIVISION_QA_VERDICTS);
export const DivisionSettlementModelSchema = z.enum(DIVISION_SETTLEMENT_MODELS);
export const DivisionTeamPresetSchema = z.enum(DIVISION_TEAM_PRESETS);

/**
 * 슬라이스 상태 전이표.
 * 담당 작업: assigned → in_progress → submitted
 * 검수: submitted → in_qa → approved/retake, retake → in_progress
 * 합본: approved → stitched (종착)
 */
export const DIVISION_SLICE_TRANSITIONS: Readonly<
  Record<DivisionSliceStatus, readonly DivisionSliceStatus[]>
> = Object.freeze({
  assigned: ["in_progress"],
  in_progress: ["submitted"],
  submitted: ["in_qa"],
  in_qa: ["approved", "retake"],
  retake: ["in_progress"],
  approved: ["stitched"],
  stitched: [],
});

export function canTransitionDivisionSlice(
  from: DivisionSliceStatus,
  to: DivisionSliceStatus,
): boolean {
  return DIVISION_SLICE_TRANSITIONS[from].includes(to);
}
