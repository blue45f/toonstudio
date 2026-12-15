import { CheckCircle2, Compass, Send } from "lucide-react";
import { useMemo, useState } from "react";

import { publishPaceHandoffToFreshIdeas } from "../../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  applyEpisodeCutsKoreanLetteringFix,
  auditEpisodeCutsKoreanLetteringPreflight,
} from "../../lettering/lettering-korean-mtpe-preflight";
import type { EpisodeCutInput } from "./platform-publishing-specs";

export function StudioPreflightKoreanLetteringCard({
  cuts,
}: {
  readonly cuts: readonly EpisodeCutInput[];
}) {
  const [previewFixed, setPreviewFixed] = useState(false);
  const [punchUpNoticeKo, setPunchUpNoticeKo] = useState<string>("");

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
  const needsPunchUp = !isClean || report.crowdedBalloonCount > 0;

  const handleSendToFreshIdeasPunchUp = () => {
    const flaggedSamples: string[] = [];
    for (const cut of effectiveCuts) {
      if (cut.caption?.trim()) {
        flaggedSamples.push(`[컷 ${cut.order} 캡션] ${cut.caption.trim()}`);
      }
      for (const balloon of cut.balloons) {
        const nonSpaceChars = balloon.text.replace(/\s+/gu, "").length;
        if (nonSpaceChars > 38) {
          flaggedSamples.push(`[컷 ${cut.order} 과밀 말풍선 ${nonSpaceChars}자] ${balloon.text.trim()}`);
        }
      }
    }
    const copyWarningCount =
      report.captionHumanizerCount +
      report.orthographyAndJosaCount +
      report.terminologyDrifts.length;
    const totalCuts = Math.max(1, effectiveCuts.length);
    const affectedCuts = Math.min(
      totalCuts,
      Math.max(report.totalActionableCuts, report.crowdedBalloonCount > 0 ? 1 : 0),
    );
    const readinessPct = Math.max(0, Math.min(99, Math.round(((totalCuts - affectedCuts) / totalCuts) * 100)));

    publishPaceHandoffToFreshIdeas({
      handoffId: `preflight-lettering-${totalCuts}-${report.crowdedBalloonCount}-${copyWarningCount}`,
      presetId: "weekly-60",
      episodeLabel: `출고 식자 검수 (${totalCuts}컷)`,
      targetCuts: totalCuts,
      daysRemaining: 1,
      dailyRequiredUnits: Math.max(1, report.crowdedBalloonCount + copyWarningCount),
      overallPct: readinessPct,
      paceStatus: "tight",
      bottleneckStageId: "lettering",
      bottleneckStageLabelKo: "말풍선·검수",
      bottleneckStageLabelEn: "Lettering & QA",
      bottleneckPct: readinessPct,
      recommendedCoreLensId: "practical-playbook",
      recommendedLensIndex: 3,
      recommendedCutCount: 3,
      prescriptionKo: `출고 전 390px 과밀 말풍선 ${report.crowdedBalloonCount}개 · 어문/번역투 경고 ${copyWarningCount}건이 감지됐어요. 5-Lens 3컷 호흡 압축으로 대사를 2분할·펀치업하세요.`,
      prescriptionEn: `Detected ${report.crowdedBalloonCount} crowded balloons (>38 chars) and ${copyWarningCount} copy warnings before publishing. Route to Lens 04 Playbook 3-cut punch-up.`,
      sourceTitleKo: `출고 프리플라이트 과밀 말풍선·교열 펀치업 (과밀 ${report.crowdedBalloonCount}개 · 교열 ${report.totalActionableCuts}컷)`,
      sourceContentKo:
        flaggedSamples.slice(0, 6).join("\n") ||
        `총 ${totalCuts}컷 출고 식자·어문 검수에서 과밀 말풍선 ${report.crowdedBalloonCount}개와 교열 항목 ${copyWarningCount}건이 감지돼 대사 호흡 압축이 필요하다.`,
      createdAtIso: new Date().toISOString(),
    });
    setPunchUpNoticeKo(
      `과밀 말풍선 ${report.crowdedBalloonCount}개 · 교열 경고 ${copyWarningCount}건을 5-Lens 펀치업 브리지로 보냈어요.`,
    );
  };

  return (
    <section
      aria-label="출고 전 한국어 식자 · 어문 · 모바일 390px 호흡 관제"
      data-testid="ppf-korean-lettering-editorial-card"
      className="ppf-card"
    >
      <div className="ppf-header">
        <div>
          <h4 className="ppf-title">
            <Compass size={14} aria-hidden="true" style={{ display: "inline", marginRight: 6 }} />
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

      {(!isClean || previewFixed || needsPunchUp) ? (
        <div className="ppf-chip-row" style={{ marginTop: 10 }}>
          {(!isClean || previewFixed) ? (
            <button
              type="button"
              data-testid="ppf-ko-toggle-editorial-fix"
              className={previewFixed ? "ppf-btn min-h-11" : "ppf-btn ppf-btn-primary min-h-11"}
              onClick={() => setPreviewFixed((prev) => !prev)}
            >
              {previewFixed ? "원본 식자 텍스트로 되돌리기" : "한국어 어문·캡션 윤문 자동 교정 미리보기"}
            </button>
          ) : null}
          {needsPunchUp ? (
            <button
              type="button"
              data-testid="ppf-ko-send-fresh-ideas-punchup-btn"
              className="ppf-btn min-h-11"
              onClick={handleSendToFreshIdeasPunchUp}
            >
              <Send size={13} aria-hidden="true" style={{ display: "inline", marginRight: 6 }} />
              과밀 말풍선·교열 컷 5-Lens 펀치업 보내기
            </button>
          ) : null}
        </div>
      ) : null}

      {punchUpNoticeKo ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="ppf-ko-fresh-ideas-punchup-notice"
          className="ppf-subtitle"
          style={{ marginTop: 8 }}
        >
          {punchUpNoticeKo}{" "}
          <a href="/studio?tool=fresh-ideas" className="underline underline-offset-4">
            5-Lens 작업대 열기
          </a>
        </p>
      ) : null}
    </section>
  );
}
