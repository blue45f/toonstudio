/**
 * creator 도메인 외부(creator-resources · market)에서 사용하는 자연어 소재 계획기 공개 진입점.
 */
export {
  MATERIAL_INTENT_MAX_LENGTH,
  MATERIAL_LENS_DEFINITIONS,
  MATERIAL_MARKET_TAGS,
  MATERIAL_WEATHER_CITIES,
  isSearchableLens,
  materialLensDefinition,
  materialMarketParams,
  normalizeMaterialIntentInput,
  planMaterialIntent,
} from "../brush/material-intent/material-intent-plan";
export type {
  MaterialCueAxis,
  MaterialCueKind,
  MaterialIntentConflict,
  MaterialIntentLens,
  MaterialIntentPlan,
  MaterialIntentPlanOptions,
  MaterialIntentStatus,
  MaterialLensDefinition,
  MaterialLensId,
  MaterialLensProvider,
  MaterialMarketKind,
  MaterialMarketLicense,
  MaterialMarketParams,
  MaterialMarketPlan,
  NormalizedMaterialInput,
} from "../brush/material-intent/material-intent-plan";
