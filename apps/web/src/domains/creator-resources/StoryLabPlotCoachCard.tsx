/**
 * 스토리 연구실(/story-lab) 실시간 플롯 구조·클리프행어 진단 및
 * 1클릭 1화 콘티 프로젝트 스튜디오 핸드오프 카드.
 */
import { ArrowRight, CheckCircle2, CircleAlert, Clapperboard, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  buildAiQuickBlueprint,
  openAiQuickBlueprintInStudio,
  type AiBlueprintLocale,
} from "@/domains/creator/public/ai-quick-blueprint";
import type { StoryField } from "@/shared/lib/creator-resources";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { RESOURCE_BUTTON } from "./navigation";

interface PlotDiagnosticItem {
  readonly id: string;
  readonly field: StoryField;
  readonly passed: boolean;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly tipKo: string;
  readonly tipEn: string;
}

export interface StoryLabPlotCoachCardProps {
  readonly story: Readonly<Partial<Record<StoryField, string>>>;
  readonly locale: AiBlueprintLocale;
  readonly disabled?: boolean;
  readonly onFillSuggestedBeat: (field: StoryField, value: string) => void;
}

export function StoryLabPlotCoachCard({
  story,
  locale,
  disabled = false,
  onFillSuggestedBeat,
}: StoryLabPlotCoachCardProps) {
  const bt = useBilingual("StoryLabPlotCoachCard");
  const navigate = useNavigate();
  const [handoffError, setHandoffError] = useState("");

  const diagnostics = useMemo<readonly PlotDiagnosticItem[]>(() => {
    const protagonist = story.protagonist?.trim() ?? "";
    const desire = story.desire?.trim() ?? "";
    const obstacle = story.obstacle?.trim() ?? "";
    const stakes = story.stakes?.trim() ?? "";
    const turn = story.turn?.trim() ?? "";
    const ending = story.ending?.trim() ?? "";

    return [
      {
        id: "desire-drive",
        field: "desire",
        passed: protagonist.length >= 4 && desire.length >= 6,
        labelKo: "인물 욕망·능동성",
        labelEn: "Protagonist Drive",
        tipKo: "주인공이 1화에서 직접 움직여 얻으려는 구체적 목표를 한 문장으로 선명하게 적어 보세요.",
        tipEn: "Clarify what the protagonist actively tries to win or protect in Episode 1.",
      },
      {
        id: "conflict-stakes",
        field: "stakes",
        passed: obstacle.length >= 6 && stakes.length >= 6,
        labelKo: "장애물·실패 대가(Stakes)",
        labelEn: "Obstacle & Stakes",
        tipKo: "선택을 미루거나 실패했을 때 당장 잃게 되는 대가가 있어야 중반부 늘어짐이 사라져요.",
        tipEn: "Define an immediate cost of failure so the middle beat never sags.",
      },
      {
        id: "midpoint-turn",
        field: "turn",
        passed: turn.length >= 8,
        labelKo: "1화 중반 반전(Turn)",
        labelEn: "Mid-Episode Turn",
        tipKo: "독자의 첫 예상을 뒤집는 정보 공개나 관계 역전을 중반 전환점에 배치해 보세요.",
        tipEn: "Place a sharp reveal or status shift at the midpoint to reframe the opening.",
      },
      {
        id: "cliffhanger-hook",
        field: "ending",
        passed: ending.length >= 8,
        labelKo: "엔딩 클리프행어·결말 변화",
        labelEn: "Closing Hook & Arc",
        tipKo: "마지막 컷 직후 다음 화를 클릭하지 않고는 못 배길 질문이나 결단을 남겨 보세요.",
        tipEn: "End on a decisive step or unanswered question that pulls readers into Episode 2.",
      },
    ];
  }, [story]);

  const passedCount = diagnostics.filter((d) => d.passed).length;
  const readinessPct = Math.round((passedCount / diagnostics.length) * 100);
  const firstMissing = diagnostics.find((d) => !d.passed);

  function handleFillMissingSuggestion() {
    if (!firstMissing || disabled) return;
    const topic = story.title?.trim() || (locale === "ko" ? "뜻밖의 단서" : "the unexpected clue");
    const generated = buildAiQuickBlueprint({
      idea: topic,
      formatId: "webtoon-6",
      toneId: "mystery",
      locale,
    });
    const value = generated.storyWorksheet[firstMissing.field];
    if (value) {
      onFillSuggestedBeat(firstMissing.field, value);
    }
  }

  function handleOpenContiStudio() {
    setHandoffError("");
    const seedIdea = [
      story.title?.trim(),
      story.protagonist?.trim(),
      story.desire?.trim(),
    ]
      .filter(Boolean)
      .join(" — ")
      .slice(0, 180) || (locale === "ko" ? "1화 새 웹툰 기획" : "Episode 1 Webtoon Plan");

    const base = buildAiQuickBlueprint({
      idea: seedIdea,
      formatId: "webtoon-6",
      toneId: "romance",
      locale,
    });

    const mergedWorksheet = {
      title: story.title?.trim() || base.storyWorksheet.title,
      protagonist: story.protagonist?.trim() || base.storyWorksheet.protagonist,
      desire: story.desire?.trim() || base.storyWorksheet.desire,
      obstacle: story.obstacle?.trim() || base.storyWorksheet.obstacle,
      stakes: story.stakes?.trim() || base.storyWorksheet.stakes,
      world: story.world?.trim() || base.storyWorksheet.world,
      turn: story.turn?.trim() || base.storyWorksheet.turn,
      ending: story.ending?.trim() || base.storyWorksheet.ending,
    };

    const customCuts = base.cuts.map((cut, index) => {
      if (index === 0 && mergedWorksheet.world) {
        return { ...cut, scene: `${mergedWorksheet.world} — ${mergedWorksheet.protagonist}`.slice(0, 240) };
      }
      if (index === 1 && mergedWorksheet.desire) {
        return { ...cut, scene: mergedWorksheet.desire.slice(0, 240) };
      }
      if (index === 3 && mergedWorksheet.obstacle) {
        return { ...cut, scene: `${mergedWorksheet.obstacle} (${mergedWorksheet.stakes})`.slice(0, 240) };
      }
      if (index === 4 && mergedWorksheet.turn) {
        return { ...cut, scene: mergedWorksheet.turn.slice(0, 240) };
      }
      if (index === base.cuts.length - 1 && mergedWorksheet.ending) {
        return { ...cut, scene: mergedWorksheet.ending.slice(0, 240) };
      }
      return cut;
    });

    try {
      const result = openAiQuickBlueprintInStudio(
        window.localStorage,
        {
          ...base,
          title: mergedWorksheet.title.slice(0, 80),
          storyWorksheet: mergedWorksheet,
          cuts: customCuts,
        },
        { target: window },
      );
      navigate(result.href);
    } catch (cause) {
      setHandoffError(
        cause instanceof Error
          ? cause.message
          : bt(
              "콘티 프로젝트를 열지 못했어요. 브라우저 저장 공간을 확인해 주세요.",
              "Could not open the storyboard project. Check browser storage.",
            ),
      );
    }
  }

  return (
    <div
      data-testid="story-lab-plot-coach-card"
      className="space-y-3 rounded-xl border border-line bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
          {bt("1화 서사 긴장도 · 콘티 전환 진단", "Episode 1 Dramatic Readiness & Conti Handoff")}
        </h3>
        <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
          {bt(`구조 완성도 ${readinessPct}%`, `Readiness ${readinessPct}%`)}
        </span>
      </div>

      <ul className="grid gap-2 sm:grid-cols-2">
        {diagnostics.map((item) => (
          <li
            key={item.id}
            className="flex items-start gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs"
          >
            {item.passed ? (
              <CheckCircle2 size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-good" />
            ) : (
              <CircleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
            )}
            <div className="min-w-0">
              <p className="font-semibold text-fg [word-break:keep-all]">
                {bt(item.labelKo, item.labelEn)}
              </p>
              <p className="mt-0.5 leading-5 text-fg-2 [word-break:keep-all]">
                {item.passed
                  ? bt("연출 연결 준비됨", "Ready for panel staging")
                  : bt(item.tipKo, item.tipEn)}
              </p>
            </div>
          </li>
        ))}
      </ul>

      {handoffError ? (
        <p role="alert" className="text-xs font-semibold text-bad">
          {handoffError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          data-testid="story-lab-open-conti-studio-btn"
          onClick={handleOpenContiStudio}
          className={cn(RESOURCE_BUTTON, "border-accent bg-accent text-xs font-semibold text-on-accent hover:bg-accent-2")}
        >
          <Clapperboard size={14} aria-hidden="true" />
          {bt("이 기획서로 6컷 콘티 프로젝트 열기", "Open 6-Panel Conti Project in Studio")}
          <ArrowRight size={14} aria-hidden="true" />
        </button>

        {firstMissing ? (
          <button
            type="button"
            disabled={disabled}
            data-testid="story-lab-fill-missing-pillar-btn"
            onClick={handleFillMissingSuggestion}
            className={cn(RESOURCE_BUTTON, "text-xs")}
          >
            <Wand2 size={14} aria-hidden="true" />
            {bt("빠진 서사 축 예시 채우기", "Fill next missing beat")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
