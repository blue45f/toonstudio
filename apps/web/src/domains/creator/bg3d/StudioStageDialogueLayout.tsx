import { useId, useState } from "react";
import { RotateCw } from "lucide-react";

import { StudioStageHighFive } from "./StudioStageHighFive";
import { StudioStagePairGaze } from "./StudioStagePairGaze";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { arrangeStageDialogueOnHost, turnStageDialoguePairOnHost } from "./studio-stage-actor-spawner";
import { planStageDialogueTurn, STAGE_DIALOGUE_LAYOUTS, type StageDialogueLayout } from "./studio-stage-dialogue-layout";

import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageDialoguePair } from "./useStageDialoguePair";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly pair: StageDialoguePair | undefined;
  readonly disabled: boolean;
}

const choices: readonly StageDialogueLayout[] = ["facing", "talking", "together"];

export function StudioStageFaceInPlace({ pair, disabled, onClick }: {
  readonly pair: StageDialoguePair;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const bt = useBilingual("StudioStageDialogueLayout");
  const hint = useId();
  if (pair.cast.actors.length < 2) return null;
  const { reason } = planStageDialogueTurn(pair.cast);
  const explanation = reason === "overlap"
    ? bt("두 인물의 발 위치가 겹쳐요. 한 사람을 옆으로 옮겨 주세요.", "The characters share a floor position. Move one to the side.")
    : reason === "parent"
      ? bt("상위 물체가 있는 인물은 연결을 해제한 뒤 배치해 주세요.", "Detach the character from its parent before arranging the pair.")
      : reason === "hidden"
        ? bt("숨긴 인물의 레이어를 표시한 뒤 두 사람을 배치해 주세요.", "Show the hidden character’s layer before arranging the pair.")
        : reason === "transform"
          ? bt("두 인물의 위치와 크기를 확인해 주세요.", "Check both characters’ positions and scales.")
          : null;
  return <>
    <button type="button" disabled={disabled || !pair.keys || Boolean(reason)} onClick={onClick}
      aria-describedby={explanation ? hint : undefined}
      className={"mt-1.5 flex min-h-11 min-w-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg hover:border-accent/55 hover:text-accent disabled:opacity-55 [word-break:keep-all] " + STUDIO_FOCUS_RING}>
      <RotateCw size={14} aria-hidden />
      {bt("제자리에서 마주 보기", "Face each other in place")}
    </button>
    {explanation && <p id={hint} role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{explanation}</p>}
  </>;
}

function PairPreview({ layout }: { readonly layout: StageDialogueLayout }) {
  const { metres, turn } = STAGE_DIALOGUE_LAYOUTS[layout];
  const gap = metres * 14;
  const look = Math.sin(turn * Math.PI / 180);
  return <svg viewBox="0 0 72 28" width={72} height={28} className="max-w-full" aria-hidden>
    {[-1, 1].map(side => (
      <g key={side} transform={`translate(${36 + side * gap} 0) scale(${-side} 1)`}>
        <path d="M-11 26 Q-10 17 0 17 Q10 17 11 26Z" fill="currentColor" opacity={side < 0 ? 0.85 : 0.55} />
        <ellipse cy="10" rx="7" ry="8" stroke="currentColor" strokeWidth="1.6" fill="var(--color-card)" />
        <path d="M-6.6 10 Q-7 1 0 2 Q6 2 7 7 Q3 5 0 6 Q-3 8 -6.6 10Z" fill="currentColor" />
        <circle cx={2.7 + look * 2} cy="10" r="1.2" fill="currentColor" />
        {turn < 90 ? <circle cx={-2.7 + look * 4} cy="10" r="1.2" fill="currentColor" />
          : <path d="M6 8L10 12H6" fill="currentColor" />}
        <path d={`M${-2 + look * 5} 14h3`} stroke="currentColor" strokeLinecap="round" strokeWidth="1.2" />
      </g>
    ))}
  </svg>;
}

/** 시점을 돌린 직후에도 화면에서 보던 좌우 순서로 두 사람만 옮긴다. */
export function StudioStageDialogueLayout({ h, pair, disabled }: Props) {
  const bt = useBilingual("StudioStageDialogueLayout");
  const [result, setResult] = useState<StageDialogueLayout | "turned" | "failed" | null>(null);
  const labels = {
    facing: bt("마주 보기", "Face to face"),
    talking: bt("비스듬히", "Angled"),
    together: bt("나란히", "Side by side"),
  };
  function arrange(layout: StageDialogueLayout) {
    if (disabled) return;
    const camera = h.viewportApiRef?.current?.readFramingState?.()?.view ?? h.sceneBaseDocument?.camera;
    const view = camera?.position && camera.target ? { position: camera.position, target: camera.target } : undefined;
    if ((h.viewportApiRef || camera) && !view) { setResult("failed"); return; }
    const spacing = { ...STAGE_DIALOGUE_LAYOUTS[layout], view };
    if (!arrangeStageDialogueOnHost(h, spacing, pair?.keys)) { setResult("failed"); return; }
    setResult(layout);
    pair?.remember();
  }
  function turnInPlace() {
    if (disabled || !pair?.keys) return;
    if (!turnStageDialoguePairOnHost(h, pair.keys)) { setResult("failed"); return; }
    setResult("turned");
    pair.remember();
  }

  return <>
    <div className="grid grid-cols-3 gap-1.5" data-stage-dialogue-layout="">
      {choices.map(layout => {
        const label = labels[layout];
        const distance = STAGE_DIALOGUE_LAYOUTS[layout].metres + " m";
        return <button key={layout} type="button" disabled={disabled} onClick={() => arrange(layout)}
          aria-label={layout === "facing" ? bt(`마주 보기 · 두 인물 마주 보게 정렬 ${distance}`, `Face to face · ${distance}`)
            : `${label} · ${distance}`}
          className={"flex min-h-11 min-w-11 flex-col items-center gap-0.5 rounded-xl border border-line bg-card px-1 py-1.5 text-xs text-fg-2 hover:border-accent/55 hover:text-fg disabled:opacity-55 [word-break:keep-all] " + STUDIO_FOCUS_RING}>
          <PairPreview layout={layout} />
          <span className="font-semibold text-fg">{label}</span>
          <span className="tabular-nums">{distance}</span>
        </button>;
      })}
    </div>
    {pair && <StudioStageFaceInPlace pair={pair} disabled={disabled} onClick={turnInPlace} />}
    {pair && <StudioStagePairGaze h={h} pair={pair} disabled={disabled} />}
    <StudioStageHighFive h={h} pair={pair} disabled={disabled} />
    {result === "failed" && !disabled && <p role="alert" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
      {bt("정렬하지 못했어요. 두 인물의 위치와 잠금을 확인한 뒤 다시 시도해 주세요.", "Couldn’t align the pair. Check positions and locks, then try again.")}
    </p>}
    <span className="sr-only" aria-live="polite" aria-atomic="true">
      {result === "turned"
        ? bt("두 인물이 제자리에서 서로를 향해 몸을 돌렸어요.", "Both characters turned to face each other in place.")
        : result && result !== "failed" && bt(`${labels[result]} 배치를 적용했어요.`, `Applied ${labels[result]}.`)}
    </span>
  </>;
}
