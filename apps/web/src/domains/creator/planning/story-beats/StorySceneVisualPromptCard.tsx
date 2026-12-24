/**
 * 장면별 구체 시각 프롬프트 인스펙터 카드 + 5인 자문단 콘티 사전 점검 패널.
 *
 * - 각 컷 카드에서 장면 프롬프트(`scenePrompt`), 공유 장면 환경(`sceneEnvironment`),
 *   컷 유형 7종(`panelType`), 회상 컷(`isFlashback`)을 바로 편집한다.
 * - '시각 묘사 강화'(8대 콘티 규칙 적용), 'AI 프롬프트 다듬기', '분석 원본으로 되돌리기',
 *   그리고 '로컬 콘티 렌더링'($0 온디바이스 PNG 생성)을 한 자리에서 제공한다.
 */
import {
  CheckCircle2,
  FileCode2,
  Image as ImageIcon,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Wand2,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  STORY_CUT_PANEL_TYPE_LABELS,
  type PlotrCutCard,
  type PlotrDocumentState,
  type StoryCutPanelType,
} from "./story-beat-types";
import {
  auditEpisodeCinematographyAndEyeFlow,
  autoOptimizeEpisodeCinematography,
} from "./story-cinematography-saliency-director";
import { buildStandaloneStoryPitchReaderHtml } from "./story-interactive-pitch-html-exporter";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { auditIntraSceneKelvinContinuity, exportSceneKelvinContinuityTsv, harmonizeIntraSceneKelvinContinuity } from "./story-scene-lighting-continuity-kelvin-auditor";
import {
  composeConcreteSceneVisualPrompt,
  evaluateContiReadinessPerspectives,
} from "./story-scene-visual-prompt";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface StorySceneVisualPromptCardProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly flatChrome?: boolean;
  readonly disabled?: boolean;
  readonly aiRewriteBusy?: boolean;
  readonly onChangeCutFields: (
    cutId: string,
    patch: Partial<Pick<PlotrCutCard, "scenePrompt" | "originalScenePrompt" | "sceneEnvironment" | "panelType" | "isFlashback">>,
    noticeKo?: string,
  ) => void;
  readonly onEnhancePrompt: (cutId: string) => void;
  readonly onAiRewritePrompt: (cutId: string) => void;
  readonly onResetPrompt: (cutId: string) => void;
  readonly onRenderLocalConti: (cutId: string) => void;
}

const BTN_SM =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

const PANEL_TYPE_ORDER: readonly StoryCutPanelType[] = Object.freeze([
  "normal",
  "establishing",
  "eye-closeup",
  "scroll-action",
  "sd",
  "gag-face",
  "montage",
]);

export function StorySceneVisualPromptCard({
  document,
  cut,
  flatChrome = false,
  disabled = false,
  aiRewriteBusy = false,
  onChangeCutFields,
  onEnhancePrompt,
  onAiRewritePrompt,
  onResetPrompt,
  onRenderLocalConti,
}: StorySceneVisualPromptCardProps) {
  const derived = useMemo(
    () =>
      composeConcreteSceneVisualPrompt({
        cut,
        assets: document.assets,
        worldSettingNote: document.helper.worldSettingNote,
        docMood: document.helper.mood,
      }),
    [cut, document.assets, document.helper.worldSettingNote, document.helper.mood],
  );

  const displayedPrompt = cut.scenePrompt ?? derived.scenePrompt;
  const displayedEnv = cut.sceneEnvironment ?? derived.sceneEnvironment;
  const activePanelType = cut.panelType ?? derived.panelType;
  const isFlashback = Boolean(cut.isFlashback ?? derived.isFlashback);
  const canReset =
    Boolean(cut.originalScenePrompt?.trim()) &&
    Boolean(cut.scenePrompt?.trim()) &&
    cut.scenePrompt !== cut.originalScenePrompt;

  return (
    <section
      aria-label={`${cut.sceneTitle} 장면별 시각 프롬프트`}
      data-testid={`story-scene-prompt-card-${cut.id}`}
      className={`space-y-2 text-xs [word-break:keep-all] ${
        flatChrome ? "" : "rounded-xl border border-line bg-panel p-2.5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-bold text-fg">
          <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
          <span>장면 프롬프트</span>
          {cut.contiSketchDataUrl ? (
            <span className="rounded-md border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
              손그림 구도 연결됨
            </span>
          ) : null}
        </span>

        <div className="flex flex-wrap items-center gap-1">
          <select
            aria-label={`${cut.sceneTitle} 컷 유형`}
            data-testid={`story-cut-panel-type-${cut.id}`}
            disabled={disabled}
            value={activePanelType}
            onChange={(e) =>
              onChangeCutFields(
                cut.id,
                { panelType: e.target.value as StoryCutPanelType },
                resolveJosa(`${cut.sceneTitle} 유형을 '${STORY_CUT_PANEL_TYPE_LABELS[e.target.value as StoryCutPanelType]}'(으)로 바꿨어요.`),
              )
            }
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg"
          >
            {PANEL_TYPE_ORDER.map((pt) => (
              <option key={pt} value={pt}>
                {STORY_CUT_PANEL_TYPE_LABELS[pt]}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid={`story-cut-flashback-${cut.id}`}
            disabled={disabled}
            aria-pressed={isFlashback}
            onClick={() =>
              onChangeCutFields(
                cut.id,
                { isFlashback: !isFlashback },
                !isFlashback ? resolveJosa(`${cut.sceneTitle}을(를) 회상 컷으로 전환했어요.`) : resolveJosa(`${cut.sceneTitle}을(를) 현재 장면으로 되돌렸어요.`),
              )
            }
            className={`${BTN_SM} ${
              isFlashback
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:text-fg"
            }`}
          >
            <span>{isFlashback ? "회상 컷" : "현재 장면"}</span>
          </button>
        </div>
      </div>

      {/* 장면 환경 잠금 줄 (시간대 · 날씨 · 빛 색감 공유) */}
      <label className="flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
        <span className="inline-flex items-center gap-1 font-semibold text-fg-3">
          <Sun className="size-3.5 text-accent" aria-hidden="true" />
          <span>장면 환경 고정</span>
        </span>
        <input
          type="text"
          data-testid={`story-scene-env-input-${cut.id}`}
          disabled={disabled}
          value={displayedEnv}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onChange={(e) =>
            onChangeCutFields(cut.id, { sceneEnvironment: e.target.value })
          }
          className="min-h-11 min-w-[12rem] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
        />
      </label>

      {/* 장면 프롬프트 텍스트 편집기 */}
      <textarea
        rows={3}
        aria-label={`${cut.sceneTitle} 장면 프롬프트 편집`}
        data-testid={`story-scene-prompt-textarea-${cut.id}`}
        disabled={disabled}
        value={displayedPrompt}
        onChange={(e) =>
          onChangeCutFields(cut.id, {
            scenePrompt: e.target.value,
            originalScenePrompt: cut.originalScenePrompt ?? derived.scenePrompt,
          })
        }
        className="w-full rounded-lg border border-line bg-card p-2.5 text-xs leading-relaxed text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />

      {/* 프롬프트 강화 · AI 재작성 · 원본 복원 · 온디바이스 로컬 콘티 렌더링 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`story-enhance-prompt-btn-${cut.id}`}
          disabled={disabled}
          onClick={() => onEnhancePrompt(cut.id)}
          className={`${BTN_SM} border-line bg-card text-fg hover:bg-raised`}
        >
          <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
          <span>시각 묘사 강화</span>
        </button>

        <button
          type="button"
          data-testid={`story-ai-rewrite-prompt-btn-${cut.id}`}
          disabled={disabled || aiRewriteBusy}
          onClick={() => onAiRewritePrompt(cut.id)}
          className={`${BTN_SM} border-line bg-card text-fg hover:bg-raised`}
        >
          <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>{aiRewriteBusy ? "다듬는 중…" : "AI 프롬프트 다듬기"}</span>
        </button>

        {canReset ? (
          <button
            type="button"
            data-testid={`story-reset-prompt-btn-${cut.id}`}
            disabled={disabled}
            onClick={() => onResetPrompt(cut.id)}
            className={`${BTN_SM} border-accent/45 bg-accent-soft text-accent`}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>분석 원본으로 되돌리기</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid={`story-local-render-cut-${cut.id}`}
          disabled={disabled}
          onClick={() => onRenderLocalConti(cut.id)}
          className={`${BTN_SM} ml-auto border-accent/50 bg-accent-soft text-accent`}
        >
          <ImageIcon className="size-3.5" aria-hidden="true" />
          <span>로컬 콘티 렌더링</span>
        </button>
      </div>
    </section>
  );
}

export function StoryContiPerspectivesReviewCard({
  document,
  disabled = false,
  onUpdateDocument,
}: {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument?: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}) {
  const [open, setOpen] = useState(false);
  const review = useMemo(() => evaluateContiReadinessPerspectives(document), [document]);
  const cinema = useMemo(() => auditEpisodeCinematographyAndEyeFlow(document), [document]);
  const kelvinAudit = useMemo(() => auditIntraSceneKelvinContinuity(document), [document]);

  if (document.cuts.length === 0) return null;

  const hasCinemaFindings =
    cinema.stagnantFramingCutIds.length > 0 ||
    cinema.bubbleCollisionCutIds.length > 0 ||
    cinema.whiplashJumpCutIds.length > 0;

  const handleAutoOptimizeCinematography = () => {
    if (disabled || !onUpdateDocument) return;
    onUpdateDocument(
      (prev) => autoOptimizeEpisodeCinematography(prev).nextDocument,
      "시선 유도 동선과 카메라 샷 변주·말풍선 상단 여백을 자동으로 최적화했어요.",
    );
  };

  const handleExportPitchHtml = () => {
    if (disabled) return;
    const html = buildStandaloneStoryPitchReaderHtml(document);
    const safeName = (document.title.trim() || "story-pitch").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    triggerStoryTextDownload(`${safeName}-pitch-reader.html`, html, "text/html;charset=utf-8");
  };

  return (
    <section
      aria-label="5인 자문단 콘티 사전 점검"
      data-testid="story-perspectives-review-card"
      className="space-y-2.5 rounded-xl border border-line bg-panel p-3 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-fg">
            <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
            <span>5인 자문단 · 시선 동선(Eye-Flow) 디렉터 검수</span>
          </span>
          <span
            data-testid="story-perspectives-vote-split"
            className="rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 font-semibold tabular-nums text-accent"
          >
            {review.voteSplitKo}
          </span>
          <span
            data-testid="story-cinematography-score-badge"
            className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
              hasCinemaFindings
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            시선·구도 {cinema.cinematographyScore}점
          </span>
          <span data-testid="story-scene-kelvin-badge" className={`rounded-md border px-2 py-0.5 font-semibold tabular-nums ${kelvinAudit.isKelvinContinuous ? "border-good/45 bg-good/10 text-good" : "border-warn/45 bg-warn/10 text-warn"}`}>
            {kelvinAudit.summaryKo}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onUpdateDocument ? (
            <button
              type="button"
              data-testid="story-auto-optimize-cinematography-btn"
              disabled={disabled}
              onClick={handleAutoOptimizeCinematography}
              className={`${BTN_SM} border-accent/50 bg-accent-soft text-accent`}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>카메라 변주·시선 동선 자동 보정</span>
            </button>
          ) : null}
          {onUpdateDocument && !kelvinAudit.isKelvinContinuous ? (
            <button
              type="button"
              data-testid="story-harmonize-kelvin-btn"
              disabled={disabled}
              onClick={() => onUpdateDocument((prev) => harmonizeIntraSceneKelvinContinuity(prev).nextDocument, `동일 장소 색온도 급변 ${kelvinAudit.driftedCutIds.length}컷을 기준 광원 색온도로 동기화했어요.`)}
              className={`${BTN_SM} border-warn/50 bg-warn/10 text-warn`}
            >
              <Sun className="size-3.5" aria-hidden="true" />
              <span>색온도 연속 잠금 ({kelvinAudit.driftedCutIds.length}컷)</span>
            </button>
          ) : null}
          <button
            type="button"
            data-testid="story-export-kelvin-tsv-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              const safeName = (document.title.trim() || "story-pitch").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
              triggerStoryTextDownload(`${safeName}-kelvin.kelvin-script.tsv`, exportSceneKelvinContinuityTsv(kelvinAudit), "text/tab-separated-values;charset=utf-8");
            }}
            className={`${BTN_SM} border-line bg-card text-fg hover:bg-raised`}
          >
            <Sun className="size-3.5 text-accent" aria-hidden="true" />
            <span>색온도 연속표(.tsv)</span>
          </button>
          <button
            type="button"
            data-testid="story-export-pitch-reader-html-btn"
            disabled={disabled}
            onClick={handleExportPitchHtml}
            className={`${BTN_SM} border-line bg-card text-fg hover:bg-raised`}
          >
            <FileCode2 className="size-3.5 text-accent" aria-hidden="true" />
            <span>오프라인 피칭·모바일 리더(.html)</span>
          </button>
          <button
            type="button"
            data-testid="story-perspectives-toggle-btn"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className={`${BTN_SM} border-line bg-card text-fg hover:bg-raised`}
          >
            <span>{open ? "자문단 의견 접기" : "5인 자문단 상세 보기"}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-card px-2.5 py-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-fg-2">
            <strong className="text-fg">종합 판정:</strong> {review.consensusVerdictKo}
          </p>
          <p className="text-fg-2">{cinema.summaryKo}</p>
        </div>
        {cinema.eyeFlowSvgPathD ? (
          <svg
            role="img"
            aria-label="회차 세로 스크롤 시선 유도 S-커브 궤적"
            data-testid="story-eyeflow-trajectory-svg"
            viewBox="0 0 240 56"
            className="h-12 w-36 shrink-0 rounded border border-line bg-panel"
          >
            <line x1={80} y1={0} x2={80} y2={56} stroke="var(--color-line)" strokeDasharray="2 2" />
            <line x1={160} y1={0} x2={160} y2={56} stroke="var(--color-line)" strokeDasharray="2 2" />
            <path d={cinema.eyeFlowSvgPathD} fill="none" stroke="var(--color-accent)" strokeWidth={2.2} strokeLinecap="round" />
          </svg>
        ) : null}
      </div>

      {open ? (
        <div className="space-y-2 border-t border-line pt-2.5">
          <div className="grid gap-1.5 rounded-lg border border-line bg-card p-2.5 text-fg-2">
            <p><strong className="text-fg">핵심 가드레일:</strong> {review.keyGuardrailKo}</p>
            <p><strong className="text-fg">결론 반전 임계치:</strong> {review.decisionFlipThresholdKo}</p>
            <p><strong className="text-fg">핵심 쟁점(Fault Line):</strong> {review.faultLineKo}</p>
          </div>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {review.advisors.map((adv) => (
              <li
                key={adv.code}
                className="rounded-lg border border-line bg-card p-2.5"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-fg">
                  <span className="tabular-nums">
                    {adv.code} · {adv.roleKo}
                  </span>
                  <span className="inline-flex items-center gap-1 text-accent">
                    <CheckCircle2 className="size-3" aria-hidden="true" />
                    <span>{adv.verdict}</span>
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-fg-2">{adv.noteKo}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
