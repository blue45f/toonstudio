/**
 * Wave 48E — 화차 간 작화·비율 흔들림 감지 및 교정 제안기(Cross-Cut Model Sheet Drift Coach) 공개 배럴.
 */

export {
  DRIFT_METRIC_KEYS,
  DRIFT_METRIC_META,
  HAIR_PART_OPTIONS,
  MODEL_SHEET_ACCESSORIES,
  MODEL_SHEET_ARCHETYPES,
  applyCutCorrection,
  auditEpisodeModelSheetDrift,
  auditSingleCutDrift,
  createDriftCoachSession,
  generateEpisodeSampleCuts,
  getAccessoryMeta,
  getHairPartMeta,
  getModelSheetSpec,
  previewCutCorrection,
  proposeCutDriftCorrectionsTop3,
  revertAllCutCorrections,
  revertCutCorrection,
  selectDriftCoachCut,
  simulateCutMetricUpdate,
  type AppliedCutFixRecord,
  type CameraShotKind,
  type CorrectionStrategyId,
  type CutApprovalHistoryEntry,
  type CutCorrectionCandidate,
  type CutCorrectionTop3,
  type CutDriftAudit,
  type CutDriftSeverity,
  type CutMetricPatch,
  type DriftCoachSessionState,
  type DriftMetricKey,
  type DriftToleranceThresholds,
  type EpisodeConsistencyGrade,
  type EpisodeCutMetric,
  type EpisodeModelSheetAuditReport,
  type HairPartMeta,
  type HairPartSide,
  type MetricDeviationDetail,
  type ModelSheetAccessoryId,
  type ModelSheetAccessoryMeta,
  type ModelSheetArchetypeId,
  type ModelSheetSpec,
} from "./modelsheet-drift-engine";
export {
  exportDriftReportJson,
  exportDriftReportMarkdown,
} from "./drift-report-export";

export {
  StudioModelSheetDriftCoachPanel,
  type StudioModelSheetDriftCoachPanelProps,
} from "./StudioModelSheetDriftCoachPanel";
