/**
 * ReaderInsightSimulatorPanel.tsx — 채팅 대본 가변 컷 호흡 변환 및 로컬 독자 반응 시뮬레이터 패널.
 *
 * Calm Atelier 의미 토큰과 점진적 공개(`<details>`)를 유지하며,
 * 0원 오프라인 결정론 엔진으로 0~3초 훅·컷별 예상 완독률·시선 유도·4종 독자 예상 댓글·
 * 개선안 1클릭 자동 반영·AI 랩 심층 검증 프롬프트 팩을 제공한다.
 */

import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCopy,
  Compass,
  Film,
  Layers,
  MessageSquareQuote,
  Wand2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import {
  applyAllRecommendedImprovements,
  applyImprovementActionToChatScript,
  CHAT_SCRIPT_PRESETS,
  parseChatScriptToPacedCuts,
  simulateReaderRetentionAndComments,
  type EyeFlowSide,
  type ImprovementActionId,
  type ReaderInsightGenre,
  type SimulatedPersonaComment,
} from "./reader-insight-simulator";

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SIDE_LABELS: Readonly<Record<EyeFlowSide, string>> = {
  left: "좌측 화자",
  right: "우측 화자",
  center: "중앙 강조",
};

const SENTIMENT_META: Readonly<
  Record<SimulatedPersonaComment["sentiment"], { readonly label: string; readonly className: string }>
> = {
  positive: { label: "호평", className: "border-good/35 bg-good/10 text-fg" },
  mixed: { label: "보완 제안", className: "border-warn/35 bg-warn/10 text-fg" },
  caution: { label: "이탈 우려", className: "border-bad/35 bg-bad/10 text-fg" },
};

function scoreToneClass(score: number): string {
  if (score >= 78) return "border-good/35 bg-good/10";
  if (score >= 60) return "border-warn/35 bg-warn/10";
  return "border-bad/35 bg-bad/10";
}

function barFillClass(retentionPct: number, highDropOff: boolean): string {
  if (highDropOff) return "bg-bad";
  if (retentionPct >= 78) return "bg-good";
  if (retentionPct >= 60) return "bg-warn";
  return "bg-bad";
}

export function ReaderInsightSimulatorPanel() {
  const defaultPreset = CHAT_SCRIPT_PRESETS[0]!;
  const [genre, setGenre] = useState<ReaderInsightGenre>(defaultPreset.id);
  const [chatText, setChatText] = useState<string>(defaultPreset.script);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  const parsed = useMemo(() => parseChatScriptToPacedCuts(chatText, genre), [chatText, genre]);
  const simulation = useMemo(
    () => simulateReaderRetentionAndComments(parsed.cuts, genre),
    [parsed.cuts, genre],
  );

  const recommendedCount = useMemo(
    () => simulation.improvementActions.filter((action) => action.recommended).length,
    [simulation.improvementActions],
  );

  const handleSelectPreset = (presetId: Exclude<ReaderInsightGenre, "action">) => {
    const target = CHAT_SCRIPT_PRESETS.find((preset) => preset.id === presetId);
    if (!target) return;
    setGenre(target.id);
    setChatText(target.script);
    setActionNotice(`${target.label} 샘플 대본(${target.summary})을 불러왔어요.`);
    setCopyStatus("idle");
  };

  const applyScriptResult = (result: ReturnType<typeof applyAllRecommendedImprovements>) => {
    const beforeHook = simulation.hookScore;
    const beforeCompletion = simulation.expectedCompletionRate;
    if (!result.changed) {
      setActionNotice(result.summary);
      return;
    }
    const nextParsed = parseChatScriptToPacedCuts(result.nextChatText, genre);
    const nextSim = simulateReaderRetentionAndComments(nextParsed.cuts, genre);
    setChatText(result.nextChatText);
    setActionNotice(
      `${result.summary} (훅 ${beforeHook}→${nextSim.hookScore}점 · 예상 완독률 ${beforeCompletion}%→${nextSim.expectedCompletionRate}%)`,
    );
  };

  const handleApplySingleAction = (actionId: ImprovementActionId) => {
    applyScriptResult(applyImprovementActionToChatScript(chatText, actionId, genre));
  };

  const handleAutoApplyAll = () => {
    applyScriptResult(applyAllRecommendedImprovements(chatText, genre));
  };

  const handleCopyPromptPack = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(simulation.promptPack.markdownPrompt);
        setCopyStatus("copied");
        return;
      }
      setCopyStatus("failed");
    } catch {
      setCopyStatus("failed");
    }
  };

  return (
    <section
      aria-labelledby="reader-insight-simulator-heading"
      data-testid="reader-insight-simulator-panel"
      data-spectrum-domain="collab"
      data-ink="panel"
      className="atelier-surface-card ink-frame rounded-3xl border border-line bg-card p-5 sm:p-6 [word-break:keep-all]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div
            aria-hidden="true"
            className="ink-cover ink-frame ink-sheen hidden aspect-[16/9] w-44 shrink-0 overflow-hidden rounded-xl border border-line bg-panel sm:block"
          >
            <img
              src="/images/onboarding-taste-spectrum.webp"
              alt=""
              width={176}
              height={99}
              decoding="async"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent whitespace-nowrap [word-break:keep-all]">
                <Compass size={13} aria-hidden="true" />
                오프라인 로컬 시뮬레이션 · 0원
              </span>
              <span className="text-xs font-medium text-fg-3 tabular-nums">
                {parsed.cuts.length}컷 · 화자 {parsed.speakerCount}명 · 총 스크롤{" "}
                {parsed.totalScrollHeightPx.toLocaleString("ko-KR")}px
              </span>
            </div>
            <h2
              id="reader-insight-simulator-heading"
              className="mt-2.5 text-xl font-bold tracking-tight text-fg [text-wrap:balance]"
            >
              채팅 대본 호흡 · 독자 반응 시뮬레이터
            </h2>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              메신저처럼 대사를 적으면 가변 컷 높이·여백 리듬과 4종 독자 예상 베스트 댓글을 즉시 점검해요.
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="reader-insight-auto-apply-btn"
          disabled={parsed.cuts.length === 0 || recommendedCount === 0}
          onClick={handleAutoApplyAll}
          className={buttonClass({
            variant: "solid",
            size: "sm",
            className: cn("min-h-11 gap-1.5 px-4 text-xs font-bold", TACTILE_TRANSITION),
          })}
        >
          <Wand2 size={14} aria-hidden="true" />
          <span>개선안 자동 반영</span>
          {recommendedCount > 0 ? (
            <span className="rounded-full bg-on-accent/20 px-1.5 py-0.5 text-xs tabular-nums">
              {recommendedCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* 장르 샘플 프리셋 (3종) + 채팅 대본 입력 */}
      <div className="mt-5 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="장르 샘플 프리셋"
            className="fx-swipe-snap-rail max-w-full min-w-0 items-center gap-1.5 pr-6"
          >
            {CHAT_SCRIPT_PRESETS.map((preset) => {
              const active = genre === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`reader-insight-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-bold",
                    TACTILE_TRANSITION,
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-fg-3">형식 예: 지수: 대사 / *효과음* / 나레이션: 설명</span>
        </div>

        <label
          htmlFor="reader-insight-chat-input"
          className="mt-3 block text-xs font-bold text-fg-2"
        >
          채팅형 대본 입력
        </label>
        <textarea
          id="reader-insight-chat-input"
          data-testid="reader-insight-chat-input"
          value={chatText}
          onChange={(event) => {
            setChatText(event.target.value);
            setCopyStatus("idle");
          }}
          rows={6}
          placeholder={"지수: 오늘 진짜 지각이다!!\n민호: 조심해, 모퉁이!"}
          className="mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm leading-6 text-fg placeholder:text-fg-3 focus:border-accent focus:outline-none"
        />

        {/* 3단계 빠른 점검 흐름 SVG */}
        <div className="mt-3 rounded-xl border border-line/70 bg-card/75 px-3 py-2">
          <svg viewBox="0 0 600 54" className="h-auto w-full text-fg-2" aria-hidden="true">
            {simulation.improvementActions.slice(0, 3).map((action, idx) => {
              const x = 10 + idx * 200;
              const passed = !action.recommended;
              return (
                <g key={action.id} className={passed ? "text-accent" : "text-fg-2"}>
                  <circle
                    cx={x + 14}
                    cy="27"
                    r="11"
                    fill="currentColor"
                    fillOpacity={passed ? 0.16 : 0.08}
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <text x={x + 14} y="31" textAnchor="middle" fill="currentColor" fontSize="11" fontWeight="700">
                    {passed ? "✓" : String(idx + 1)}
                  </text>
                  <text x={x + 32} y="25" fill="currentColor" fontSize="11" fontWeight="700">
                    {action.label}
                  </text>
                  <text x={x + 32} y="39" fill="currentColor" fontSize="10" fillOpacity="0.8">
                    {passed ? "점검 충족" : "보강 권장"}
                  </text>
                  {idx < 2 ? (
                    <line
                      x1={x + 174}
                      y1="27"
                      x2={x + 194}
                      y2="27"
                      stroke="currentColor"
                      strokeOpacity="0.35"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        {/* 개별 개선 액션 버튼 3종 */}
        <div
          role="group"
          aria-label="호흡 개선 액션"
          className="fx-swipe-snap-rail mt-3 max-w-full min-w-0 items-center gap-2 pr-6"
        >
          {simulation.improvementActions.map((action) => (
            <button
              key={action.id}
              type="button"
              data-testid={`reader-insight-action-${action.id}`}
              onClick={() => handleApplySingleAction(action.id)}
              title={action.reason}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold",
                TACTILE_TRANSITION,
                action.recommended
                  ? "border-accent/45 bg-accent-soft/75 text-fg hover:border-accent"
                  : "border-line bg-card text-fg-3 hover:border-line-strong hover:text-fg-2",
              )}
            >
              <span>{action.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                  action.recommended
                    ? "bg-accent text-on-accent"
                    : "border border-line bg-panel text-fg-3",
                )}
              >
                {action.recommended ? "권장" : "충족"}
              </span>
            </button>
          ))}
        </div>

        {actionNotice ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="reader-insight-status"
            className="mt-3 flex items-center gap-1.5 rounded-xl border border-accent/25 bg-accent-soft/60 px-3 py-2 text-xs font-medium text-fg tabular-nums"
          >
            <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{actionNotice}</span>
          </p>
        ) : null}
      </div>

      {/* 라이브 KPI 스트립 */}
      <dl
        aria-label="시뮬레이션 핵심 지표"
        data-ink-stagger="panel"
        className="mt-4 grid gap-2.5 sm:grid-cols-3"
      >
        <div
          data-testid="reader-insight-kpi-hook"
          className={cn("ink-frame ink-sheen rounded-2xl border p-4", scoreToneClass(simulation.hookScore))}
        >
          <dt className="text-xs font-bold text-fg-2">0~3초 첫 화면 훅</dt>
          <dd className="mt-1.5 text-2xl font-bold text-fg tabular-nums">
            {simulation.hookScore}
            <span className="ml-0.5 text-xs font-medium text-fg-3">/100</span>
          </dd>
          <dd className="mt-1 text-xs leading-5 text-fg-2">
            {parsed.earlyConflictDetected
              ? "초반 3컷 내 갈등·궁금증 포착"
              : "초반 3컷에 갈등 대사 보강 필요"}
          </dd>
        </div>

        <div
          data-testid="reader-insight-kpi-completion"
          className={cn("ink-frame ink-sheen rounded-2xl border p-4", scoreToneClass(simulation.expectedCompletionRate))}
        >
          <dt className="text-xs font-bold text-fg-2">예상 완독률</dt>
          <dd className="mt-1.5 text-2xl font-bold text-fg tabular-nums">
            {simulation.expectedCompletionRate}%
          </dd>
          <dd className="mt-1 text-xs leading-5 text-fg-2 tabular-nums">
            {simulation.highDropOffCutIndices.length > 0
              ? `이탈 주의 ${simulation.highDropOffCutIndices.length}컷 (${simulation.highDropOffCutIndices.map((idx) => `${idx}컷`).join("·")})`
              : "전 컷 완독 이탈 위험 낮음"}
          </dd>
        </div>

        <div
          data-testid="reader-insight-kpi-eyeflow"
          className={cn("ink-frame ink-sheen rounded-2xl border p-4", scoreToneClass(simulation.eyeFlowBalanceScore))}
        >
          <dt className="text-xs font-bold text-fg-2">시선 유도 균형</dt>
          <dd className="mt-1.5 text-2xl font-bold text-fg tabular-nums">
            {simulation.eyeFlowBalanceScore}
            <span className="ml-0.5 text-xs font-medium text-fg-3">/100</span>
          </dd>
          <dd className="mt-1 text-xs leading-5 text-fg-2 tabular-nums">
            평균 컷 {parsed.averageCutHeightPx}px · 여백 {parsed.averageGutterPx}px
          </dd>
        </div>
      </dl>

      {/* 2열 본문: 좌(컷별 유지율 + 가변 컷 리듬) / 우(4종 독자 예상 베스트 댓글) */}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <section
          aria-label="컷별 완독 유지율 및 가변 컷 리듬 프리뷰"
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
              <Layers size={15} aria-hidden="true" className="text-accent" />
              컷별 완독 유지율 · 가변 리듬 프리뷰
            </h3>
            <span className="text-xs text-fg-3 tabular-nums">65자 초과·호흡 정체 자동 감지</span>
          </div>

          {parsed.cuts.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-line bg-card p-6 text-center text-xs text-fg-3">
              위 입력창에 메신저 대사를 한 줄 이상 입력하면 컷별 호흡과 유지율 곡선이 바로 계산돼요.
            </p>
          ) : (
            <ol className="mt-3 space-y-2.5" data-testid="reader-insight-cut-list" data-ink-stagger="panel">
              {parsed.cuts.map((cut, idx) => {
                const retention = simulation.cutRetention[idx];
                const retentionPct = retention?.retentionPct ?? 100;
                const highDropOff = retention?.highDropOff ?? false;
                const previewHeightPx = Math.round(28 + ((cut.cutHeightPx - 640) / 480) * 28);
                const gutterBarPx = Math.max(6, Math.round(cut.gutterPx / 24));

                return (
                  <li key={cut.id} data-testid={`reader-insight-cut-${cut.index}`}>
                    <div
                      className={cn(
                        "ink-frame rounded-xl border p-3",
                        highDropOff ? "border-bad/45 bg-bad/5" : "atelier-surface-card border-line bg-card",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-fg tabular-nums">{cut.index}컷</span>
                          <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-semibold text-fg-2">
                            {cut.beatLabel}
                          </span>
                          <span className="text-fg-3">{SIDE_LABELS[cut.eyeFlowSide]}</span>
                          {highDropOff ? (
                            <span
                              data-testid={`reader-insight-dropoff-flag-${cut.index}`}
                              className="inline-flex items-center gap-1 rounded-full border border-bad/40 bg-bad/10 px-2 py-0.5 font-bold text-bad"
                            >
                              <AlertTriangle size={11} aria-hidden="true" />
                              이탈 주의
                            </span>
                          ) : null}
                        </div>
                        <span className="font-bold text-fg tabular-nums">
                          유지 {retentionPct}%
                        </span>
                      </div>

                      {/* 가변 컷 높이 시각 프리뷰 + 대사 */}
                      <div
                        className={cn(
                          "mt-2 flex items-center rounded-lg border border-line/80 bg-panel px-3 py-2 text-xs leading-5 text-fg",
                          cut.eyeFlowSide === "right"
                            ? "justify-end text-right"
                            : cut.eyeFlowSide === "center"
                              ? "justify-center text-center"
                              : "justify-start text-left",
                        )}
                        style={{ minHeight: `${previewHeightPx}px` }}
                      >
                        <div>
                          {cut.speaker ? (
                            <span className="mr-1.5 font-bold text-accent">{cut.speaker}</span>
                          ) : null}
                          <span>{cut.text}</span>
                        </div>
                      </div>

                      {/* 유지율 막대 및 컷 치수 */}
                      <div className="mt-2">
                        <div className="h-1.5 overflow-hidden rounded-full bg-line">
                          <div
                            className={cn("h-full rounded-full", barFillClass(retentionPct, highDropOff))}
                            style={{ width: `${retentionPct}%` }}
                          />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-3 tabular-nums">
                          <span>
                            높이 {cut.cutHeightPx}px · 여백 {cut.gutterPx}px · {cut.charCount}자
                          </span>
                          {retention && retention.riskReasons.length > 0 ? (
                            <span className="font-medium text-bad">
                              {retention.riskReasons.join(" · ")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {idx < parsed.cuts.length - 1 ? (
                      <div
                        aria-hidden="true"
                        className="mx-auto flex items-center justify-center border-x border-dashed border-line-strong/60 text-xs text-fg-3 tabular-nums"
                        style={{ height: `${gutterBarPx + 14}px`, width: "7.5rem" }}
                      >
                        여백 {cut.gutterPx}px
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* 우측: 4종 독자 페르소나 예상 베스트 댓글 */}
        <section
          aria-label="4종 독자 예상 베스트 댓글"
          className="rounded-2xl border border-line bg-panel p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
              <MessageSquareQuote size={15} aria-hidden="true" className="text-accent" />
              4종 독자 예상 베스트 댓글
            </h3>
            <span className="text-xs text-fg-3">결정론 추정치</span>
          </div>

          <ul className="mt-3 space-y-2.5" data-testid="reader-insight-persona-list" data-ink-stagger="panel">
            {simulation.personaComments.map((item) => {
              const badge = SENTIMENT_META[item.sentiment];
              return (
                <li
                  key={item.personaId}
                  data-testid={`reader-insight-persona-${item.personaId}`}
                  className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-xs font-bold text-fg">{item.personaName}</strong>
                      <span className="text-xs text-fg-3">· {item.focusTag}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-xs font-semibold",
                          badge.className,
                        )}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs text-fg-3 tabular-nums">
                        예상 공감 {item.predictedLikes.toLocaleString("ko-KR")}
                      </span>
                    </div>
                  </div>
                  <blockquote className="mt-2 rounded-lg bg-panel px-3 py-2 text-xs leading-5 text-fg">
                    “{item.bestComment}”
                  </blockquote>
                  <p className="mt-2 text-xs leading-5 text-fg-2">
                    <strong className="text-fg">개선 포인트:</strong> {item.creatorTakeaway}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* 점진적 공개: AI 랩 심층 검증 프롬프트 팩 */}
      <details data-testid="reader-insight-ai-pack-details" className="mt-4 rounded-2xl border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>AI 랩 심층 검증용 프롬프트 팩 내보내기</span>
          <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent tabular-nums">
            로컬 0원 → 3단계 크레딧 캐스케이드
          </span>
        </summary>
        <div className="space-y-3 border-t border-line px-4 pb-4 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-5 text-fg-2">{simulation.promptPack.cascadeLabel}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="reader-insight-copy-pack-btn"
                onClick={() => void handleCopyPromptPack()}
                className={buttonClass({ variant: "outline", size: "sm", className: cn("min-h-11 gap-1.5 text-xs", TACTILE_TRANSITION) })}
              >
                <ClipboardCopy size={14} aria-hidden="true" />
                <span>
                  {copyStatus === "copied"
                    ? "프롬프트 팩 복사 완료"
                    : copyStatus === "failed"
                      ? "복사 권한 없음 — 아래 원문 선택"
                      : "프롬프트 팩 복사"}
                </span>
              </button>
              <Link
                to="/studio/ai-lab"
                data-testid="reader-insight-link-ai-lab"
                className={buttonClass({ variant: "solid", size: "sm", className: cn("min-h-11 gap-1.5 text-xs", TACTILE_TRANSITION) })}
              >
                <span>AI 랩 심층 검증</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <pre
            data-testid="reader-insight-prompt-preview"
            className="max-h-56 overflow-auto overscroll-contain rounded-xl border border-line bg-card p-3 text-xs leading-5 text-fg-2 whitespace-pre-wrap"
          >
            {simulation.promptPack.markdownPrompt}
          </pre>
        </div>
      </details>

      {/* 스튜디오·홍보 영상 바로가기 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs leading-5 text-fg-3">
          호흡 점검을 마친 대본은 쉬운 웹툰 스튜디오에서 바로 컷으로 만들거나 홍보 영상으로 확장할 수 있어요.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/studio/easy-comic"
            data-testid="reader-insight-link-easy-comic"
            className={buttonClass({ variant: "outline", size: "sm", className: cn("min-h-11 gap-1.5 text-xs font-semibold", TACTILE_TRANSITION) })}
          >
            <Layers size={14} aria-hidden="true" />
            <span>쉬운 웹툰 스튜디오</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
          <Link
            to="/showcase/promo"
            data-testid="reader-insight-link-promo"
            className={buttonClass({ variant: "outline", size: "sm", className: cn("min-h-11 gap-1.5 text-xs font-semibold", TACTILE_TRANSITION) })}
          >
            <Film size={14} aria-hidden="true" />
            <span>홍보 영상 만들기</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
