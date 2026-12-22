/**
 * StudioContiScrollSimulatorStrip.tsx
 *
 * 에디터 AI 콘티 디렉터용 375px 모바일 세로 스크롤 콘티 시뮬레이터 & 연출 폴리싱 스트립.
 */
import { Eye, Film, RotateCcw, Smartphone, Users, Wand2 } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";
import { mapScriptCuts } from "./assist/script-cut-lines";
import { readCutLines, readCutSpeakers, type StoryboardDirectingResult } from "./studio-ai-storyboard-director";
import { PANEL_CARD_CLASS } from "./studio-ai-super-suite-options";

import { cn } from "@/shared/lib/utils";

export interface StudioContiScrollSimulatorStripProps {
  readonly storyboardResult: StoryboardDirectingResult;
  readonly scriptInput: string;
  readonly onApplyRefinedScript: (nextScript: string) => void;
}

/** 말풍선 하나에 넣기 좋은 글자 수의 상한. */
const MAX_BUBBLE_CHARS = 45;

function estimateTensionFromEmotion(emotion: string, shotScale: string): number {
  let score = 48;
  if (/분노|충격|공포|긴장|절박|결의|각성/u.test(emotion)) score += 30;
  else if (/설렘|슬픔|당황|의심/u.test(emotion)) score += 18;
  if (/클로즈업|익스트림|로우|더치/u.test(shotScale)) score += 14;
  return Math.min(98, score);
}

export function StudioContiScrollSimulatorStrip({
  storyboardResult,
  scriptInput,
  onApplyRefinedScript,
}: StudioContiScrollSimulatorStripProps): ReactElement | null {
  const [simulatorOpen, setSimulatorOpen] = useState(true);
  const [focusedSpeaker, setFocusedSpeaker] = useState<string | null>(null);
  const [previousScriptSnapshot, setPreviousScriptSnapshot] = useState<string | null>(null);

  const speakers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cut of storyboardResult.cuts) {
      for (const speaker of readCutSpeakers(cut)) counts.set(speaker, (counts.get(speaker) ?? 0) + 1);
    }
    return [...counts.entries()].map(([name, count]) => ({ name, count }));
  }, [storyboardResult.cuts]);

  const cutMetrics = useMemo(
    () =>
      storyboardResult.cuts.map((cut) => {
        const bubbles = readCutLines(cut)
          .filter(({ kind }) => kind === "dialogue")
          .map(({ text }) => ({ text, length: Array.from(text).length }));
        const gapPx = cut.scrollGapAfterPx ?? 110;
        const tension = estimateTensionFromEmotion(cut.emotion, `${cut.shotScale} ${cut.cameraAngle}`);
        const frameHeightClass = /풀샷|와이드|전경/u.test(cut.shotScale)
          ? "min-h-24"
          : /클로즈업|초근접/u.test(cut.shotScale)
            ? "min-h-20"
            : "min-h-16";
        return {
          cut,
          bubbles,
          overBudget: bubbles.some(({ length }) => length > MAX_BUBBLE_CHARS),
          gapPx,
          tension,
          frameHeightClass,
        };
      }),
    [storyboardResult.cuts],
  );

  if (storyboardResult.totalCuts === 0) return null;

  const overBudgetCount = cutMetrics.filter((m) => m.overBudget).length;

  function applyWithUndo(nextScript: string) {
    if (!nextScript.trim() || nextScript === scriptInput) return;
    setPreviousScriptSnapshot(scriptInput);
    onApplyRefinedScript(nextScript);
  }

  function handleShowDontTellPolish() {
    const refined = mapScriptCuts(scriptInput, (line) => {
      const quoteMatch = /[“"]([^”"]+)[”"]/u.exec(line);
      if (quoteMatch && Array.from(quoteMatch[1] ?? "").length > 36) {
        const fullQuote = quoteMatch[1] ?? "";
        const concise = `${Array.from(fullQuote).slice(0, 24).join("").trim()}…`;
        return line.replace(quoteMatch[0], `(시선과 손끝 멈칫 클로즈업) "${concise}"`);
      }
      if (!/[()]/.test(line)) {
        return `${line} (표정 클로즈업 · 시선 여백 연출)`;
      }
      return line;
    });
    applyWithUndo(refined);
  }

  function handleBoostCliffhangerEnding() {
    applyWithUndo(mapScriptCuts(scriptInput, (line, index, total) =>
      index === total - 1 && !line.includes("세로 여백 클리프행어")
        ? `${line} [세로 여백 클리프행어 · 로우앵글 반전 컷]`
        : line));
  }

  function handleUndoScriptPolish() {
    if (previousScriptSnapshot === null) return;
    const restore = previousScriptSnapshot;
    setPreviousScriptSnapshot(null);
    onApplyRefinedScript(restore);
  }

  return (
    <section
      data-testid="studio-conti-scroll-simulator"
      aria-label="375px 모바일 세로 스크롤 콘티 시뮬레이터"
      className={PANEL_CARD_CLASS}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <Smartphone size={14} className="text-accent" aria-hidden="true" />
            375px 모바일 세로 스크롤 콘티 시뮬레이터
          </span>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-fg-2">
            {overBudgetCount === 0
              ? "말풍선 45자 가독성 통과"
              : `긴 말풍선 ${overBudgetCount}컷 점검 권장`}
          </span>
        </div>

        <button
          type="button"
          aria-expanded={simulatorOpen}
          onClick={() => setSimulatorOpen((prev) => !prev)}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
          )}
        >
          <Eye size={13} aria-hidden="true" />
          {simulatorOpen ? "시뮬레이터 접기" : "세로 스크롤 프리뷰 열기"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {speakers.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="등장 화자 연속성 필터">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg-3">
              <Users size={12} aria-hidden="true" /> 등장 인물:
            </span>
            {speakers.map((sp) => {
              const active = focusedSpeaker === sp.name;
              return (
                <button
                  key={sp.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFocusedSpeaker((prev) => (prev === sp.name ? null : sp.name))}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold tabular-nums",
                    STUDIO_EASE,
                    STUDIO_FOCUS_RING,
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  <span>{sp.name}</span>
                  <span className="text-fg-3">({sp.count}컷)</span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-xs text-fg-3">화자 이름(예: 주인공: &ldquo;대사&rdquo;)을 적으면 인물별 등장 컷을 추적해요.</span>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="conti-show-dont-tell-btn"
            onClick={handleShowDontTellPolish}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg hover:border-accent/50 hover:bg-raised",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
              STUDIO_TOUCH_TARGET,
            )}
          >
            <Wand2 size={13} className="text-accent" aria-hidden="true" />
            설명 대사 → 행동 연출 변환
          </button>
          <button
            type="button"
            data-testid="conti-boost-cliffhanger-btn"
            onClick={handleBoostCliffhangerEnding}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 py-1.5 text-xs font-semibold text-accent hover:bg-raised",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
              STUDIO_TOUCH_TARGET,
            )}
          >
            <Film size={13} aria-hidden="true" />
            마지막 컷 절단신공 강화
          </button>
          {previousScriptSnapshot !== null ? (
            <button
              type="button"
              data-testid="conti-polish-undo-btn"
              onClick={handleUndoScriptPolish}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-fg-2 hover:text-fg",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                STUDIO_TOUCH_TARGET,
              )}
            >
              <RotateCcw size={13} aria-hidden="true" />
              연출 되돌리기
            </button>
          ) : null}
        </div>
      </div>

      {simulatorOpen ? (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div
            data-testid="conti-mobile-scroll-viewport"
            className="mx-auto max-h-80 w-full max-w-[23.4375rem] overflow-y-auto overscroll-contain rounded-xl border border-line-strong bg-canvas p-3"
          >
            <div className="mb-2 flex items-center justify-between border-b border-line pb-1.5 font-mono text-xs tabular-nums text-fg-3">
              <span>MOBILE 375px VIEW</span>
              <span>{storyboardResult.totalCuts} CUTS</span>
            </div>
            <div className="flex flex-col">
              {cutMetrics.map(({ cut, bubbles, gapPx, frameHeightClass }, idx) => {
                const dimmed = focusedSpeaker !== null && !readCutSpeakers(cut).includes(focusedSpeaker);
                const spacerHeight = Math.max(12, Math.min(44, Math.round(gapPx / 6)));
                return (
                  <div key={cut.cutNumber} className={cn(dimmed && "opacity-40")}>
                    <div
                      className={cn(
                        "flex flex-col justify-between rounded-lg border border-line bg-card p-2.5",
                        frameHeightClass,
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5 text-xs">
                        <span className="font-mono font-bold tabular-nums text-accent">#{cut.cutNumber}</span>
                        <span className="truncate font-semibold text-fg-2">
                          {cut.shotScale} · {cut.cameraAngle}
                        </span>
                      </div>
                      <p className="my-1.5 line-clamp-2 text-xs leading-5 text-fg [word-break:keep-all]">
                        {cut.summary}
                      </p>
                      {bubbles.map(({ text, length }, index) => (
                        <div
                          key={index}
                          className={cn(
                            "rounded-xl border px-2.5 py-1 text-xs font-medium [word-break:keep-all]",
                            index > 0 && "mt-1",
                            length > MAX_BUBBLE_CHARS
                              ? "border-warn/50 bg-warn/10 text-fg"
                              : "border-line bg-panel text-fg",
                          )}
                        >
                          <span className="line-clamp-2">{`“${text}”`}</span>
                          <span className="mt-0.5 block font-mono text-xs tabular-nums text-fg-3">
                            {length}자 {length > MAX_BUBBLE_CHARS ? "· 2버블 분할 권장" : "· 1버블 적정"}
                          </span>
                        </div>
                      ))}
                    </div>
                    {idx < cutMetrics.length - 1 ? (
                      <div
                        style={{ height: `${spacerHeight}px` }}
                        className="flex items-center justify-center border-x border-dashed border-line/70 font-mono text-xs tabular-nums text-fg-3"
                      >
                        ↕ 여백 {gapPx}px
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-line bg-card p-3">
            <div>
              <p className="text-xs font-bold text-fg [word-break:keep-all]">
                컷별 감정 텐션 곡선 & 스크롤 여백 배분
              </p>
              <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                대화 컷은 90~120px 촘촘한 간격으로 템포를 올리고, 반전·클리프행어 컷 앞뒤에는 180~260px 여백을 두면 모바일 체류 몰입도가 높아져요.
              </p>
            </div>

            <div className="my-3 flex h-24 items-end gap-2 rounded-lg border border-line bg-panel p-2.5">
              {cutMetrics.map(({ cut, tension, overBudget }) => (
                <div key={cut.cutNumber} className="flex flex-1 flex-col items-center gap-1">
                  <span className="font-mono text-xs tabular-nums text-fg-3">{tension}</span>
                  <div className="flex h-12 w-full items-end rounded bg-canvas px-0.5">
                    <div
                      className={cn(
                        "w-full rounded transition-[height] duration-150 motion-reduce:transition-none",
                        overBudget ? "bg-warn" : "bg-accent",
                      )}
                      style={{ height: `${tension}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-fg-2">
                    #{cut.cutNumber}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-3">
              <span>감정선 최고조: #{cutMetrics.reduce((best, cur) => (cur.tension > best.tension ? cur : best), cutMetrics[0]!).cut.cutNumber}컷</span>
              <span className="font-mono tabular-nums">
                평균 여백 {Math.round(cutMetrics.reduce((acc, m) => acc + m.gapPx, 0) / cutMetrics.length)}px
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
