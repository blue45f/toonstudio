/**
 * 제작 보조 패널(StudioWebtoonProductionAssistPanel)의 '다중 인물·군중 제복/문장'·'날씨·젖은 모발/의상·그림자' 탭 본문.
 *
 * 모델을 부르지 않은 기본 템플릿은 고정 점수(예전 97%·96%)·방패 확인 배지·'원천 차단해요' 같은 보장 없이 점검 목록과
 * 확인할 거리로 보이고, 점수는 AI 감수 결과일 때만 'AI 감수 결과'로 밝혀 보인다. 문구는
 * ai/studio-production-assist-i18n 사전 키다.
 */
import { CloudRain, Shirt } from "lucide-react";
import type { ReactElement } from "react";

import {
  WARDROBE_TEMPLATE_SUMMARY_COPY,
  WEATHER_TEMPLATE_SUMMARY_COPY,
  type AssistMultiCharacterWardrobeView,
  type AssistWeatherTimeProgressionView,
} from "./assist/ai-webtoon-production-assist";

import { useT } from "@/shared/lib/i18n";

import "./studio-production-assist-i18n";

export interface ProductionAssistWardrobeTabProps {
  readonly view: AssistMultiCharacterWardrobeView;
}

/** 탭 5: 다중 등장인물·조연·엑스트라 제복/문장(Crest) 복식 규율 점검 */
export function ProductionAssistWardrobeTab({ view }: ProductionAssistWardrobeTabProps): ReactElement {
  const t = useT();
  const isLive = view.source === "claude-live";
  const liveScore = isLive ? view.wardrobeComplianceScore : null;
  return (
    <div
      data-testid="panel-multi-character-wardrobe-lock"
      className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span data-testid="production-assist-wardrobe-heading" className="inline-flex items-center gap-1 font-bold text-fg">
          <Shirt size={12} className="text-accent" aria-hidden="true" />
          {liveScore === null
            ? t("studio.productionAssist.wardrobe.checklistTitle", "다중 인물·군중 제복/문장 점검 목록 (기본 템플릿 · 점수 없음)")
            : t("studio.productionAssist.wardrobe.liveScore", { score: liveScore }, "AI 감수 결과 · 제복/문장 규율 준수도 {score}%")}
        </span>
      </div>
      <p className="text-fg-2">{isLive ? view.factionUniformSummaryKo : t(...WARDROBE_TEMPLATE_SUMMARY_COPY)}</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
        {view.castUniformSpecs.map((spec) => (
          <div
            key={spec.characterOrGroupRole}
            className="rounded border border-line bg-card px-2 py-1 text-xs"
          >
            <div className="flex items-center justify-between font-bold text-fg">
              <span>{spec.characterOrGroupRole}</span>
              <span className="text-accent">
                {spec.primaryFabricHex} / {spec.trimAndCrestHex}
              </span>
            </div>
            <div className="text-fg-2">{spec.factionAndRankKo}</div>
            <div className="text-fg-3">{spec.insigniaPlacementRuleKo}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface ProductionAssistWeatherTabProps {
  readonly view: AssistWeatherTimeProgressionView;
}

/** 탭 6: 컷간 날씨(비·눈·안개)·젖은 모발/의상·그림자 길이 연속성 점검 */
export function ProductionAssistWeatherTab({ view }: ProductionAssistWeatherTabProps): ReactElement {
  const t = useT();
  const isLive = view.source === "claude-live";
  const liveScore = isLive ? view.weatherContinuityScore : null;
  return (
    <div
      data-testid="panel-weather-time-progression-lock"
      className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span data-testid="production-assist-weather-heading" className="inline-flex items-center gap-1 font-bold text-fg">
          <CloudRain size={12} className="text-accent" aria-hidden="true" />
          {liveScore === null
            ? t("studio.productionAssist.weather.checklistTitle", "날씨·젖은 모발/의상·그림자 길이 점검 목록 (기본 템플릿 · 점수 없음)")
            : t("studio.productionAssist.weather.liveScore", { score: liveScore }, "AI 감수 결과 · 날씨·젖음·그림자 길이 연속성 {score}%")}
        </span>
      </div>
      <p className="text-fg-2">{isLive ? view.atmosphericArcSummaryKo : t(...WEATHER_TEMPLATE_SUMMARY_COPY)}</p>
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {view.cutWeatherLocks.slice(0, 4).map((w) => (
          <div
            key={w.cutNumber}
            className="rounded border border-line bg-card px-2 py-1 text-xs"
          >
            <div className="flex items-center justify-between font-bold text-fg">
              <span>
                컷 #{w.cutNumber} (+{w.elapsedMinutesFromStart}분 · {w.weatherState})
              </span>
              <span className="text-accent">
                젖음 {w.hairAndClothWetnessPct}% · 그림자 {w.groundShadowLengthRatio}x
              </span>
            </div>
            <div className="text-fg-3">{w.readyWeatherStageLine}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
