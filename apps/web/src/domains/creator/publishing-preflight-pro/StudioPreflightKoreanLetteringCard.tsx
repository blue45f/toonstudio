import { CheckCircle2, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";

import {
  applyEpisodeCutsKoreanLetteringFix,
  auditEpisodeCutsKoreanLetteringPreflight,
} from "../lettering/lettering-korean-mtpe-preflight";
import type { EpisodeCutInput } from "./platform-publishing-specs";

export function StudioPreflightKoreanLetteringCard({
  cuts,
}: {
  readonly cuts: readonly EpisodeCutInput[];
}) {
  const [previewFixed, setPreviewFixed] = useState(false);

  const effectiveCuts = useMemo(
    () => (previewFixed ? applyEpisodeCutsKoreanLetteringFix(cuts) : cuts),
    [cuts, previewFixed],
  );

  const report = useMemo(
    () => auditEpisodeCutsKoreanLetteringPreflight(effectiveCuts),
    [effectiveCuts],
  );

  const isClean =
    report.captionHumanizerCount === 0 &&
    report.orthographyAndJosaCount === 0 &&
    report.terminologyDrifts.length === 0;

  return (
    <section
      aria-label="출고 전 한국어 식자 · 어문 · 모바일 390px 호흡 관제"
      data-testid="ppf-korean-lettering-editorial-card"
      className="ppf-card"
    >
      <div className="ppf-header">
        <div>
          <h4 className="ppf-title">
            <Sparkles size={14} aria-hidden="true" style={{ display: "inline", marginRight: 6 }} />
            한국어 식자 · 어문 조사 · 모바일 390px 말풍선 검수
          </h4>
          <p className="ppf-subtitle">
            캡션 AI 번역투, 말풍선 맞춤법·영문 약어 조사 호응(API가·LLM을), 용어 일관성 및 390px 과밀 말풍선(&gt;38자)을 출고 직전에 점검해요.
          </p>
        </div>
        <span
          data-testid="ppf-korean-lettering-status"
          className={isClean ? "ppf-badge ppf-badge-good" : "ppf-badge ppf-badge-warn"}
        >
          <CheckCircle2 size={13} aria-hidden="true" />
          {isClean ? "한국어 어문·표기 통과" : `교열 권고 ${report.totalActionableCuts}개 컷`}
        </span>
      </div>

      <div className="ppf-kpi-grid">
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">캡션 번역투·상투구</span>
          <span className="ppf-kpi-value" data-testid="ppf-ko-caption-humanizer">
            {report.captionHumanizerCount}건
          </span>
          <span className="ppf-kpi-meta">대사 말풍선 제외 · 내레이션만</span>
        </div>
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">맞춤법 · 약어 조사</span>
          <span className="ppf-kpi-value" data-testid="ppf-ko-orthography-count">
            {report.orthographyAndJosaCount}건
          </span>
          <span className="ppf-kpi-meta">국립국어원 어문 규정 기준</span>
        </div>
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">용어 표기 혼용</span>
          <span className="ppf-kpi-value" data-testid="ppf-ko-term-drift">
            {report.terminologyDrifts.length}종
          </span>
          <span className="ppf-kpi-meta">콘텐츠·사용자·컷 단일화</span>
        </div>
        <div className="ppf-kpi-card">
          <span className="ppf-kpi-label">390px 과밀 말풍선</span>
          <span className="ppf-kpi-value" data-testid="ppf-ko-crowded-balloons">
            {report.crowdedBalloonCount}개
          </span>
          <span className="ppf-kpi-meta">38자 초과 · 2분할 권장</span>
        </div>
      </div>

      {(!isClean || previewFixed) ? (
        <div className="ppf-chip-row" style={{ marginTop: 10 }}>
          <button
            type="button"
            data-testid="ppf-ko-toggle-editorial-fix"
            className={previewFixed ? "ppf-btn" : "ppf-btn ppf-btn-primary"}
            onClick={() => setPreviewFixed((prev) => !prev)}
          >
            {previewFixed ? "원본 식자 텍스트로 되돌리기" : "한국어 어문·캡션 윤문 자동 교정 미리보기"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
