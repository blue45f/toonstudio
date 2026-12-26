/**
 * 웹툰 어시스턴트 파트별 구인·외주·계약 안전 모델을 제작 허브 등에서 조합할 때 거치는 공개 경계.
 */
export {
  JOB_SEEKING_HEAD_TAGS,
  OUTSOURCING_BOARD_CATEGORIES,
  WEBTOON_GENRE_LABELS,
  WEBTOON_SPECIALIZATION_PARTS,
  WEBTOON_TOOL_LABELS,
  calculateEpisodeOutsourcingSettlement,
  evaluateContractHelpdeskSafety,
  formatApplicationSubjectLine,
  getSpecializationPartByCode,
  matchAssistantCandidateProfile,
} from "../hiring/webtoon-assistant-outsourcing-model";
export type {
  AssistantJobSeekerProfile,
  CandidateMatchEvaluation,
  ContractHelpdeskChecklistInput,
  ContractHelpdeskSafetyEvaluation,
  EpisodeSettlementCalculationInput,
  EpisodeSettlementResult,
  JobSeekingHeadTag,
  JobSeekingHeadTagId,
  OutsourcingBoardCategory,
  OutsourcingRateModel,
  OutsourcingRecruitmentSpec,
  WebtoonGenreTag,
  WebtoonProductionTool,
  WebtoonSpecializationCode,
  WebtoonSpecializationPart,
  WorkTitleVisibility,
} from "../hiring/webtoon-assistant-outsourcing-model";
