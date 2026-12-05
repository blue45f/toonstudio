/**
 * 스토리 연구실(/story-lab) 5대 직교 관점(Fresh Ideas 5-Lens) 서사 비틀기 리믹서.
 * 외부 AI 호출 없이 주인공·욕망·세계관 입력을 5가지 각도(01 통념 뒤집기 ~ 05 대가의 사각지대)로 비틀어
 * 장애물(obstacle), 실패 대가(stakes), 중반 반전(turn), 결말 클리프행어(ending) 초안을 제안한다.
 */
import { GitBranch, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import type { AiBlueprintLocale } from "@/domains/creator/public/ai-quick-blueprint";
import type { StoryField } from "@/shared/lib/creator-resources";
import { cn } from "@/shared/lib/utils";

import { RESOURCE_BUTTON } from "./navigation";
import {
  buildStoryLabFreshIdeasAngles,
  type StoryLabRemixLensId,
} from "./story-lab-remix-angles";

export type { StoryLabRemixLensId };

export interface StoryLabFreshIdeasRemixerProps {
  readonly story: Readonly<Partial<Record<StoryField, string>>>;
  readonly locale: AiBlueprintLocale;
  readonly disabled?: boolean;
  readonly onApplyFields: (
    updates: Readonly<Partial<Record<StoryField, string>>>,
    mode: "empty-only" | "overwrite",
  ) => void;
}

export function StoryLabFreshIdeasRemixer({
  story,
  locale,
  disabled = false,
  onApplyFields,
}: StoryLabFreshIdeasRemixerProps) {
  const isKo = locale === "ko";
  const [selectedLensId, setSelectedLensId] = useState<StoryLabRemixLensId>("contrarian");

  const angles = useMemo(() => buildStoryLabFreshIdeasAngles(story, locale), [story, locale]);
  const active = angles.find((item) => item.id === selectedLensId) ?? angles[0]!;

  const payload: Readonly<Partial<Record<StoryField, string>>> = {
    obstacle: active.obstacle,
    stakes: active.stakes,
    turn: active.turn,
    ending: active.ending,
  };

  return (
    <section
      data-testid="story-lab-fresh-ideas-remixer"
      className="space-y-3 rounded-xl border border-line bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
          <GitBranch size={15} aria-hidden="true" className="shrink-0 text-accent" />
          <span>
            {isKo
              ? "5대 관점 갈등·반전 비틀기 (Fresh Ideas)"
              : "5-Lens Conflict & Turn Remixer"}
          </span>
        </h3>
        <span className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
          {active.indexTag} · {isKo ? active.labelKo : active.labelEn}
        </span>
      </div>

      <div
        role="group"
        aria-label={isKo ? "서사 리믹스 관점 선택" : "Choose narrative remix lens"}
        className="flex flex-wrap gap-1.5"
      >
        {angles.map((item) => {
          const isSelected = item.id === active.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              data-testid={`story-lab-remix-lens-${item.indexTag}`}
              onClick={() => setSelectedLensId(item.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                isSelected
                  ? "border-accent bg-accent-soft font-semibold text-fg"
                  : "border-line bg-panel text-fg-2 hover:bg-raised",
              )}
            >
              <span className="font-mono text-xs tabular-nums text-accent">
                {item.indexTag}
              </span>
              <span>{isKo ? item.labelKo : item.labelEn}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-1.5 rounded-lg border border-line bg-panel p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        <p>
          <strong className="text-fg">{isKo ? "장애물:" : "Obstacle:"}</strong> {active.obstacle}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "실패 대가:" : "Stakes:"}</strong> {active.stakes}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "중반 반전:" : "Midpoint turn:"}</strong> {active.turn}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "1화 엔딩:" : "Episode 1 ending:"}</strong> {active.ending}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          data-testid="story-lab-fresh-ideas-apply-btn"
          onClick={() => onApplyFields(payload, "empty-only")}
          className={cn(RESOURCE_BUTTON, "text-xs font-semibold")}
        >
          {isKo ? "빈 갈등·전환 칸에 채우기" : "Fill empty conflict & turn fields"}
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid="story-lab-fresh-ideas-overwrite-btn"
          onClick={() => onApplyFields(payload, "overwrite")}
          className={cn(RESOURCE_BUTTON, "text-xs")}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {isKo ? "선택 관점으로 덮어쓰기" : "Overwrite with this lens"}
        </button>
      </div>
    </section>
  );
}
