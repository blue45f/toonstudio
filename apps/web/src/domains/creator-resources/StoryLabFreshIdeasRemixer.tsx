/**
 * 스토리 연구실(/story-lab) 5대 직교 관점(Fresh Ideas 5-Lens) 서사 비틀기 리믹서.
 * 외부 AI 호출 없이 주인공·욕망·세계관 입력을 5가지 각도(01 통념 뒤집기 ~ 05 대가의 사각지대)로 비틀어
 * 장애물(obstacle), 실패 대가(stakes), 중반 반전(turn), 결말 클리프행어(ending) 초안을 제안하고,
 * 3·4컷 콘티 패킷과 Konva 대본 시드를 스튜디오(/studio?tool=fresh-ideas) 및 아이디어 뱅크로 이어 준다.
 */
import { ArrowUpRight, CheckCircle2, GitBranch, Layers, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import type { AiBlueprintLocale } from "@/domains/creator/public/ai-quick-blueprint";
import type { StoryField } from "@/shared/lib/creator-resources";
import { cn } from "@/shared/lib/utils";

import { RESOURCE_BUTTON } from "./navigation";
import {
  buildStoryLabFreshIdeasAngles,
  dispatchStoryLabToStudioClosedLoop,
  type StoryboardCutCountOption,
  type StoryLabRemixLensId,
} from "./story-lab-remix-angles";

export type { StoryLabRemixLensId };

const TACTILE_TRANSITION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

interface StagedStudioPacketStatus {
  readonly packetId: string;
  readonly lensIndexTag: string;
  readonly lensLabelKo: string;
  readonly lensLabelEn: string;
  readonly cutCount: number;
  readonly dialogueCount: number;
  readonly bankSaved: boolean;
  readonly bankRecordCount: number | null;
}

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
  const [cutCount, setCutCount] = useState<StoryboardCutCountOption>(3);
  const [stagingPacket, setStagingPacket] = useState(false);
  const [stagedStatus, setStagedStatus] = useState<StagedStudioPacketStatus | null>(null);

  const angles = useMemo(() => buildStoryLabFreshIdeasAngles(story, locale), [story, locale]);
  const active = angles.find((item) => item.id === selectedLensId) ?? angles[0]!;

  const payload: Readonly<Partial<Record<StoryField, string>>> = {
    obstacle: active.obstacle,
    stakes: active.stakes,
    turn: active.turn,
    ending: active.ending,
  };

  const handleStageStudioPacket = async () => {
    if (disabled || stagingPacket) return;
    setStagingPacket(true);
    try {
      const result = await dispatchStoryLabToStudioClosedLoop(story, active, cutCount);
      setStagedStatus({
        packetId: result.storyboardPacket.packetId,
        lensIndexTag: active.indexTag,
        lensLabelKo: active.labelKo,
        lensLabelEn: active.labelEn,
        cutCount: result.stagedScript.cutCount,
        dialogueCount: result.stagedScript.dialogueCount,
        bankSaved: result.bankSaved,
        bankRecordCount: result.bankRecordCount,
      });
    } finally {
      setStagingPacket(false);
    }
  };

  return (
    <section
      data-testid="story-lab-fresh-ideas-remixer"
      className="space-y-3 rounded-xl border border-line bg-canvas p-4 [word-break:keep-all]"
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
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium",
                TACTILE_TRANSITION,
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

      <div className="space-y-1.5 rounded-lg bg-panel p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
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
          className={cn(RESOURCE_BUTTON, TACTILE_TRANSITION, "text-xs font-semibold")}
        >
          {isKo ? "빈 갈등·전환 칸에 채우기" : "Fill empty conflict & turn fields"}
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid="story-lab-fresh-ideas-overwrite-btn"
          onClick={() => onApplyFields(payload, "overwrite")}
          className={cn(RESOURCE_BUTTON, TACTILE_TRANSITION, "gap-1.5 text-xs")}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {isKo ? "선택 관점으로 덮어쓰기" : "Overwrite with this lens"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div
          role="group"
          aria-label={isKo ? "콘티 컷 수 선택" : "Choose storyboard cut count"}
          className="inline-flex items-center gap-1.5"
        >
          {([3, 4] as const).map((option) => {
            const activeCut = cutCount === option;
            return (
              <button
                key={option}
                type="button"
                disabled={disabled || stagingPacket}
                aria-pressed={activeCut}
                data-testid={`story-lab-cut-count-${option}`}
                onClick={() => setCutCount(option)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums",
                  TACTILE_TRANSITION,
                  activeCut
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised",
                )}
              >
                {option === 3 ? (isKo ? "3컷" : "3-Cut") : (isKo ? "4컷" : "4-Cut")}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={disabled || stagingPacket}
          data-testid="story-lab-open-studio-packet-btn"
          onClick={() => {
            void handleStageStudioPacket();
          }}
          className={cn(
            RESOURCE_BUTTON,
            TACTILE_TRANSITION,
            "gap-1.5 border-accent bg-accent text-xs font-semibold text-on-accent hover:bg-accent-2",
          )}
        >
          <Layers size={14} aria-hidden="true" className="shrink-0" />
          <span>
            {stagingPacket
              ? (isKo ? "콘티 패킷 준비 중…" : "Preparing storyboard packet…")
              : (isKo ? "3·4컷 콘티 패킷으로 스튜디오 열기" : "Open Studio with 3/4-cut storyboard packet")}
          </span>
        </button>
      </div>

      {stagedStatus ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="story-lab-studio-handoff-status"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg bg-accent-soft/55 px-3 py-2.5 text-xs text-fg [word-break:keep-all]"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="inline-flex items-center gap-1.5 font-semibold text-fg">
              <CheckCircle2 size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span className="tabular-nums">
                {isKo
                  ? `${stagedStatus.lensIndexTag} ${stagedStatus.lensLabelKo} · ${stagedStatus.cutCount}컷 콘티와 말풍선 ${stagedStatus.dialogueCount}개 시드를 스튜디오에 예약했어요.`
                  : `Staged ${stagedStatus.lensIndexTag} ${stagedStatus.lensLabelEn} (${stagedStatus.cutCount} cuts, ${stagedStatus.dialogueCount} speech bubbles) for Studio.`}
              </span>
            </p>
            <p className="text-xs leading-5 text-fg-2 tabular-nums">
              {stagedStatus.bankSaved
                ? (isKo
                    ? `로컬 아이디어 뱅크에도 저장했어요 (누적 ${stagedStatus.bankRecordCount ?? 1}건).`
                    : `Saved to the local Idea Bank (${stagedStatus.bankRecordCount ?? 1} total).`)
                : (isKo
                    ? "스튜디오 콘티 시드는 예약됐어요. 로컬 아이디어 뱅크는 스튜디오를 연 뒤 자동 연결돼요."
                    : "Studio storyboard seed is staged. Local Idea Bank storage was unavailable in this tab.")}
            </p>
          </div>
          <a
            href="/studio?tool=fresh-ideas"
            data-testid="story-lab-open-studio-link"
            className={cn(
              RESOURCE_BUTTON,
              TACTILE_TRANSITION,
              "shrink-0 gap-1 border-accent bg-panel text-xs font-semibold text-accent hover:bg-raised",
            )}
          >
            <span>{isKo ? "스튜디오 바로 열기" : "Open Studio now"}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      ) : null}
    </section>
  );
}
