import type { GrowthExperiment } from "./engagement-model";

export const GROWTH_METRIC_LABELS: Record<GrowthExperiment["primaryMetric"], string> = {
  "open-rate": "상세 열기율",
  "start-rate": "읽기 시작률",
  "completion-rate": "완독률",
  "subscribe-rate": "구독 전환율",
};
