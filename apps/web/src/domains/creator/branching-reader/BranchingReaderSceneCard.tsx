/**
 * 세로 스크롤 분기 리더의 단일 장면 카드(2.5D 깊이 플레이트 + 인터랙티브 핫스팟).
 */

import type {
  BranchingNarrativeGraph,
  BranchingNarrativeHotspot,
  BranchingNarrativeNode,
} from "@toonstudio/contracts";
import { CheckCircle2, Compass, Lock } from "lucide-react";
import type { PointerEvent, ReactElement, Ref } from "react";

import { cn } from "@/shared/lib/utils";

import {
  evaluateHotspotAvailability,
  getNodeHotspots,
  moodDisplayLabelKo,
  parseHotspotCaptionDirectives,
  parseMoodTagDirectives,
  type BranchingReaderState,
  type BranchingReaderTrailStep,
} from "./branching-reader-engine";

export interface BranchingReaderSceneCardProps {
  readonly graph: BranchingNarrativeGraph;
  readonly state: BranchingReaderState;
  readonly node: BranchingNarrativeNode;
  readonly index: number;
  readonly isActive: boolean;
  readonly nextStep: BranchingReaderTrailStep | undefined;
  readonly cutById: ReadonlyMap<string, string>;
  readonly bgParallaxTransform: string;
  readonly fgParallaxTransform: string;
  readonly activeCardRef?: Ref<HTMLElement>;
  readonly onPointerMove?: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave?: () => void;
  readonly onHotspotPress: (hotspotId: string) => void;
}

function hotspotActionLabelKo(action: BranchingNarrativeHotspot["action"]): string {
  if (action === "play-sfx") return "효과음";
  if (action === "goto-node") return "장면 이동";
  return "단서 보기";
}

function collectNodeCaptions(
  node: BranchingNarrativeNode,
  cutById: ReadonlyMap<string, string>,
): readonly string[] {
  const fromCuts = node.cutIds
    .map((cutId) => (cutById.get(cutId) ?? "").trim())
    .filter((line) => line.length > 0);
  if (fromCuts.length > 0) return fromCuts;
  const summary = (node.localeSummary?.ko ?? node.summary ?? "").trim();
  return summary ? [summary] : [];
}

export function BranchingReaderSceneCard({
  graph,
  state,
  node,
  index,
  isActive,
  nextStep,
  cutById,
  bgParallaxTransform,
  fgParallaxTransform,
  activeCardRef,
  onPointerMove,
  onPointerLeave,
  onHotspotPress,
}: BranchingReaderSceneCardProps): ReactElement {
  const captions = collectNodeCaptions(node, cutById);
  const moodLabel = moodDisplayLabelKo(parseMoodTagDirectives(node.moodTag).displayMood);
  const hotspots = getNodeHotspots(node);
  const pickedChoice = nextStep?.viaChoiceId
    ? node.choices.find((choice) => choice.id === nextStep.viaChoiceId)
    : null;
  const pickedHotspot = nextStep?.viaHotspotId
    ? hotspots.find((hs) => hs.id === nextStep.viaHotspotId)
    : null;

  return (
    <article
      ref={isActive ? activeCardRef : undefined}
      data-testid={isActive ? "branching-reader-active-scene" : `branching-reader-history-${index}`}
      onPointerMove={isActive ? onPointerMove : undefined}
      onPointerLeave={isActive ? onPointerLeave : undefined}
      className={cn(
        "relative overflow-hidden rounded-2xl border p-4 sm:p-5",
        isActive ? "border-accent/60 bg-card shadow-sm" : "border-line bg-panel/75 text-fg-2",
      )}
    >
      {isActive ? (
        <div
          aria-hidden="true"
          data-testid="branching-reader-depth-bg"
          style={{ transform: bgParallaxTransform }}
          className="pointer-events-none absolute inset-2 rounded-xl border border-line/60 bg-panel/50 transition-transform duration-150 motion-reduce:transition-none"
        />
      ) : null}

      <div
        data-testid={isActive ? "branching-reader-depth-fg" : undefined}
        style={isActive ? { transform: fgParallaxTransform } : undefined}
        className={cn(
          "relative space-y-3",
          isActive ? "transition-transform duration-150 motion-reduce:transition-none" : "",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-fg-3 tabular-nums">#{index + 1}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {moodLabel ? (
              <span className="rounded-lg border border-line bg-raised px-2 py-0.5 text-xs font-medium text-fg-2">
                {moodLabel}
              </span>
            ) : null}
            {node.kind === "ending" ? (
              <span
                data-testid="branching-reader-ending-badge"
                className="inline-flex items-center gap-1 rounded-lg bg-good-soft px-2.5 py-0.5 text-xs font-semibold text-good"
              >
                <CheckCircle2 size={13} aria-hidden="true" />
                {node.localeEndingTag?.ko ?? node.endingTag ?? "엔딩 도달"}
              </span>
            ) : null}
          </div>
        </div>

        <h2 className={cn("text-base font-bold leading-snug", isActive ? "text-fg" : "text-fg-2")}>
          {node.localeTitle?.ko ?? node.title ?? "제목 없는 장면"}
        </h2>

        {captions.length > 0 ? (
          <div className="space-y-2">
            {captions.map((line, lineIndex) => (
              <p
                key={`${node.id}-cap-${lineIndex}`}
                className={cn(
                  "rounded-xl border border-line/80 bg-canvas/80 px-3.5 py-3 text-sm leading-relaxed",
                  isActive ? "text-fg" : "text-fg-2",
                )}
              >
                {line}
              </p>
            ))}
          </div>
        ) : null}

        {!isActive && (pickedChoice || pickedHotspot) ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-3">
            <Compass size={13} aria-hidden="true" />
            <span>
              선택:{" "}
              {pickedChoice
                ? (pickedChoice.localeLabel?.ko ?? pickedChoice.label)
                : (parseHotspotCaptionDirectives(pickedHotspot?.captionKo).cleanCaption || "핫스팟 이동")}
            </span>
          </p>
        ) : null}

        {isActive && hotspots.length > 0 ? (
          <section aria-label="장면 인터랙티브 단서" className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-fg-2">장면 속 단서 · 핫스팟</p>
            <div className="relative min-h-44 w-full overflow-hidden rounded-xl border border-line bg-raised p-3">
              {hotspots.map((hotspot) => {
                const availability = evaluateHotspotAvailability(graph, state, hotspot);
                const parsed = parseHotspotCaptionDirectives(hotspot.captionKo);
                const label = parsed.cleanCaption || hotspotActionLabelKo(hotspot.action);
                return (
                  <button
                    key={hotspot.id}
                    type="button"
                    data-testid={`branching-reader-hotspot-${hotspot.id}`}
                    disabled={!availability.unlocked}
                    aria-label={
                      availability.unlocked
                        ? `${label} (${hotspotActionLabelKo(hotspot.action)})`
                        : `${label} — 잠김: ${availability.reasonKo ?? ""}`
                    }
                    onClick={() => onHotspotPress(hotspot.id)}
                    style={{
                      left: `${Math.min(72, Math.max(2, hotspot.xPct))}%`,
                      top: `${Math.min(72, Math.max(4, hotspot.yPct))}%`,
                    }}
                    className={cn(
                      "absolute min-h-11 min-w-11 max-w-[88%] rounded-xl border px-3 py-1.5 text-left text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                      availability.unlocked
                        ? "border-accent bg-card text-fg hover:bg-accent-soft enabled:active:scale-[0.98]"
                        : "border-line bg-panel text-fg-3 opacity-80",
                    )}
                  >
                    <span className="inline-flex items-center gap-1">
                      {!availability.unlocked ? <Lock size={12} aria-hidden="true" /> : null}
                      <span>{hotspotActionLabelKo(hotspot.action)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <ul className="m-0 list-none space-y-1 p-0 text-xs text-fg-2">
              {hotspots.map((hotspot) => {
                const availability = evaluateHotspotAvailability(graph, state, hotspot);
                if (availability.unlocked || !availability.reasonKo) return null;
                return (
                  <li
                    key={`${hotspot.id}-lock`}
                    data-testid={`branching-reader-hotspot-lock-${hotspot.id}`}
                    className="flex items-center gap-1.5 text-fg-3"
                  >
                    <Lock size={12} aria-hidden="true" />
                    <span>{availability.reasonKo}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </article>
  );
}
