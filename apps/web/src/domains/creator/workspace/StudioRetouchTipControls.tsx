/**
 * 픽셀 붓 패널의 "브러시 모양" 칸. 그리기에서 고른 브러시의 붓끝을 단추 한 번으로 베껴 와, 그 붓의 다음 획부터 쓴다(`retouch-tip-choice`).
 *
 * 그림은 획에 쓰는 붓끝 그대로다. 붓끝을 그대로 가져올 수 없는 브러시는 비슷한 모양으로 대신하므로, 말로만 알리지 않고 무엇을 쓰는지 보여 준다.
 * 둥근 붓도 그 붓의 가장자리 단단함으로 그린다.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";

import { studioBrushDisplayName } from "../brush/studio-brush-discovery";
import { PANEL_CHIP_CLASS, StudioToggleChip } from "../studio-panel-ui";
import { dodgeBurnBrushFalloff } from "./dodge-burn-brush";
import { RETOUCH_TIP_SIDE as SIDE } from "./retouch-tip";
import { retouchTipOfBrush, type BrushRetouchTip } from "./retouch-tip-brush";
import { retouchTips, type BrushInHand, type KeptBrush, type RetouchTipTool } from "./retouch-tip-choice";
import { RETOUCH_TIP_I18N_KO as KO } from "./retouch-tip-i18n";
import { wearsTexturePicture } from "./retouch-tip-place";
import { smudgeBrushWeight } from "./smudge";

import type { StudioBrushSnapshot } from "../brush/studio-brush-library";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type TextKey = keyof typeof KO;

/** 붓끝을 찍어 보이는 먹색. 화면이 어두워도 바탕은 종이처럼 밝다. */
const INK = [22, 16, 12] as const;

/** 그 붓이 둥글게 그을 때의 붓끝. */
function roundCells(tool: RetouchTipTool, hardness: number): Uint8Array {
  const middle = (SIDE - 1) / 2, radius = SIDE / 2 - 1;
  return Uint8Array.from({ length: SIDE * SIDE }, (_, index) => {
    const away = Math.hypot((index % SIDE) - middle, Math.floor(index / SIDE) - middle) / radius;
    return Math.round(255 * (tool === "smudge" ? smudgeBrushWeight(away, 0, 1, hardness) : dodgeBurnBrushFalloff(away, 1, hardness)));
  });
}

function TipPicture({ cells, angle, label }: { readonly cells: Uint8Array; readonly angle: number; readonly label: string }): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const image = context.createImageData(SIDE, SIDE);
    cells.forEach((value, index) => { image.data.set([...INK, value], index * 4); });
    context.putImageData(image, 0, 0);
  }, [cells]);

  return (
    <span className="size-11 shrink-0 overflow-hidden rounded-lg border border-line bg-[oklch(0.94_0.01_78)] forced-color-adjust-none">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        width={SIDE}
        height={SIDE}
        className="block size-full"
        style={{ transform: `rotate(${angle}rad)` }}
      />
    </span>
  );
}

/** 이 모양으로 그으면 눈에 띌 것들. */
function shapeHints({ brush }: KeptBrush, { lookalike, onPaper }: BrushRetouchTip): readonly TextKey[] {
  const hints: TextKey[] = [];
  if (lookalike) hints.push("studio.retouchTip.hintLookalike");
  if (onPaper) hints.push("studio.retouchTip.hintPaper");
  else if (wearsTexturePicture(brush)) hints.push("studio.retouchTip.hintTexture");
  return hints.length > 0 ? hints : ["studio.retouchTip.hintShape"];
}

export function StudioRetouchTipControls({ tool, drawingBrush, hardness, disabled = false }: {
  readonly tool: RetouchTipTool;
  readonly drawingBrush: BrushInHand;
  /** 둥근 붓의 가장자리 단단함(0~1). */
  readonly hardness: number;
  readonly disabled?: boolean;
}): ReactElement {
  const t = useT();
  const bt = useBilingual("studio.drawingClarity"); // 도구 줄이 브러시 이름에 쓰는 번역과 같은 것이다.
  const text = (key: TextKey, values?: Readonly<Record<string, string>>) => (values ? t(key, values, KO[key]) : t(key, KO[key]));
  const titleId = useId();
  const takeTipId = useId();
  const inHandId = useId();
  const hintId = useId();
  const readChoice = () => retouchTips.get(tool);
  const { shaped, kept } = useSyncExternalStore(retouchTips.subscribe, readChoice, readChoice);
  const storage = useSyncExternalStore(retouchTips.subscribe, retouchTips.storage, retouchTips.storage);
  useEffect(() => { void retouchTips.load(); }, []);
  // 붓끝을 찾지 못한 브러시. 편집기가 브러시 객체를 그릴 때마다 새로 만들므로, 그 안에서 바뀌지 않는 설정으로 알아본다.
  const [unusable, setUnusable] = useState<StudioBrushSnapshot["brushDynamics"] | null>(null);

  const { name, brush, eraser } = drawingBrush;
  const tip = shaped && kept ? retouchTipOfBrush(kept.brush) : null;
  const round = useMemo(() => roundCells(tool, hardness), [tool, hardness]);
  const shown = (each: KeptBrush) => studioBrushDisplayName(each.brush.sourcePresetId ?? each.brush.brushId, each.name, bt) ?? each.name;

  const hints = (): readonly TextKey[] => {
    if (storage === "loading") return ["studio.retouchTip.loading"];
    if (unusable === brush.brushDynamics) return ["studio.retouchTip.failed"];
    if (storage === "unsaved" && kept) return ["studio.retouchTip.unsaved"];
    if (kept && tip) return shapeHints(kept, tip);
    return [storage === "unavailable" ? "studio.retouchTip.unavailable" : "studio.retouchTip.hintRound"];
  };
  const choose = (nextShaped: boolean) => {
    setUnusable(null);
    retouchTips.setShaped(tool, nextShaped);
  };

  return (
    <div role="group" aria-labelledby={titleId} aria-describedby={hintId} className="space-y-1" data-testid="retouch-tip">
      <p id={titleId} className="text-xs text-fg-2">{text("studio.retouchTip.heading")}</p>
      <div className="flex items-center gap-2">
        <TipPicture
          cells={tip?.cells ?? round}
          angle={tip?.angle ?? 0}
          label={text("studio.retouchTip.picture", { name: tip && kept ? shown(kept) : text("studio.retouchTip.round") })}
        />
        <div className="flex min-w-0 flex-1 flex-wrap gap-1">
          <StudioToggleChip active={!shaped} disabled={disabled} onClick={() => choose(false)}>
            {text("studio.retouchTip.round")}
          </StudioToggleChip>
          {kept ? (
            <StudioToggleChip
              active={shaped}
              disabled={disabled}
              onClick={() => choose(true)}
              className="max-w-full [overflow-wrap:anywhere]"
            >
              {shown(kept)}
            </StudioToggleChip>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        disabled={disabled || eraser}
        onClick={() => setUnusable(retouchTips.take(tool, { name, brush }) ? null : brush.brushDynamics)}
        title={text("studio.retouchTip.takeTip")}
        aria-describedby={eraser ? inHandId : `${takeTipId} ${inHandId}`}
        className={cn(PANEL_CHIP_CLASS, "flex w-full items-center justify-center")}
      >
        {text("studio.retouchTip.take")}
      </button>
      <span id={takeTipId} hidden>{text("studio.retouchTip.takeTip")}</span>
      <p id={inHandId} className="text-[11px] leading-snug text-fg-3 [overflow-wrap:anywhere] [word-break:keep-all]">
        {eraser ? text("studio.retouchTip.eraser") : text("studio.retouchTip.inHand", { name: shown(drawingBrush) })}
      </p>
      <p id={hintId} aria-live="polite" className="text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
        {[...hints(), ...(tip ? ["studio.retouchTip.hintHardness" as const] : [])].map((key) => text(key)).join(" ")}
      </p>
    </div>
  );
}
