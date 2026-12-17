/**
 * 3D 펜선 도구 패널(G03 D6 · D7 · D8 · D9 · D10 · D12). 펜 · 지우개, 지우는 방식 · 지우개 크기, 좌우 대칭, 붓 모양,
 * 마우스 필압 흉내, 선 색 출처와 선 굵기 · 불투명도를 고른다. 여기서 고른 값은 런타임의 도구 상태라 문서를 바꾸지
 * 않는다(문서 커밋은 그리기 · 지우기 한 번에 한 번). 도구마다 다른 설정은 CSS 로 숨기지 않고 조건부로 그린다 —
 * 워크벤치의 Tab 순환이 화면에 없는 컨트롤을 세지 않게 한다.
 */
import { Eraser, PenLine } from "lucide-react";
import { useId } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { CHARACTER_SURFACE_INK_BRUSH_STYLES } from "../surface-ink/character-surface-ink-brush-styles";
import { CHARACTER_SURFACE_INK_ERASE_RADIUS_RANGE } from "../surface-ink/use-character-surface-ink-runtime";

import type { CharacterSurfaceInkEraseMode } from "../surface-ink/character-surface-ink-erase";
import type { CharacterSurfaceInkRuntimeState, CharacterSurfaceInkTool } from "../surface-ink/use-character-surface-ink-runtime";
import type { CharacterSurfaceInkColorSource } from "../../contracts/character-document/character-surface-ink-schema";
import type { KeyboardEvent, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

interface InkChoice<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: ReactNode;
}

const CHOICE = cn(
  "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold",
  "transition-colors disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);
const CHOICE_ON = "border-accent/60 bg-accent-soft text-accent";
const CHOICE_OFF = "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg";
const RANGE_LABEL = "block text-xs font-semibold text-fg-2";

/** 방향키 · Home · End 로 고른 칸을 옮기는 라디오 묶음. Tab 은 고른 칸(없으면 첫 칸) 하나에만 멈춘다. */
function InkChoiceGroup<T extends string>({ label, value, choices, onChange, columns = "grid-cols-2", hideLabel = false }: {
  readonly label: string;
  readonly value: T | null;
  readonly choices: readonly InkChoice<T>[];
  readonly onChange: (value: T) => void;
  readonly columns?: string;
  readonly hideLabel?: boolean;
}) {
  const labelId = useId();
  const checkedIndex = choices.findIndex((choice) => choice.value === value);
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = choices.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index >= last ? 0 : index + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index <= 0 ? last : index - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    const choice = next === null ? undefined : choices[next];
    if (next === null || !choice) return;
    event.preventDefault();
    onChange(choice.value);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus({ preventScroll: true });
  };
  return (
    <div className="space-y-1">
      <p id={labelId} className={hideLabel ? "sr-only" : "text-xs font-semibold text-fg-2"}>{label}</p>
      <div role="radiogroup" aria-labelledby={labelId} className={cn("grid gap-1.5", columns)}>
        {choices.map((choice, index) => {
          const checked = index === checkedIndex;
          return (
            <button key={choice.value} type="button" role="radio" aria-checked={checked} tabIndex={index === tabStop ? 0 : -1}
              onClick={() => onChange(choice.value)} onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(CHOICE, checked ? CHOICE_ON : CHOICE_OFF)}>
              {choice.icon}<span className="min-w-0 truncate">{choice.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 켬 · 끔 스위치. 이름은 보이는 글자에서, 상태는 aria-checked 에서 읽는다. */
function InkSwitch({ label, description, checked, onChange }: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  const descriptionId = useId();
  return (
    <div className="space-y-1">
      <button type="button" role="switch" aria-checked={checked} aria-describedby={descriptionId} onClick={() => onChange(!checked)}
        className={cn(CHOICE, "w-full justify-between", checked ? CHOICE_ON : CHOICE_OFF)}>
        <span>{label}</span>
        <span aria-hidden className={cn("flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors motion-reduce:transition-none",
          checked ? "justify-end border-accent/60 bg-accent" : "justify-start border-line bg-raised")}>
          <span className={cn("size-3.5 rounded-full", checked ? "bg-on-accent" : "bg-fg-3")} />
        </span>
      </button>
      <p id={descriptionId} className="text-xs leading-relaxed text-fg-3">{description}</p>
    </div>
  );
}

function useToolChoices(): readonly InkChoice<CharacterSurfaceInkTool>[] {
  const t = useT();
  return [
    { value: "pen", label: t("studio.character.ink.tool.pen", "펜"), icon: <PenLine size={14} aria-hidden /> },
    { value: "eraser", label: t("studio.character.ink.tool.eraser", "지우개"), icon: <Eraser size={14} aria-hidden /> },
  ];
}

/** 그리기 막대의 펜 · 지우개 고르기(그리는 중에는 도구 패널이 닫혀 있다). */
export function CharacterSurfaceInkToolSwitch({ ink }: { readonly ink: CharacterSurfaceInkRuntimeState }) {
  const t = useT();
  const toolChoices = useToolChoices();
  return (
    <InkChoiceGroup label={t("studio.character.ink.tool.label", "3D 펜선 도구")} value={ink.tool} choices={toolChoices}
      onChange={ink.setTool} hideLabel />
  );
}

export function CharacterSurfaceInkToolPanel({ ink }: { readonly ink: CharacterSurfaceInkRuntimeState }) {
  const t = useT();
  const toolChoices = useToolChoices();
  const colorSource: CharacterSurfaceInkColorSource = ink.style.colorSource ?? "fixed";
  const followsOutline = colorSource === "outline";
  const eraseModes: readonly InkChoice<CharacterSurfaceInkEraseMode>[] = [
    { value: "stroke", label: t("studio.character.ink.erase.stroke", "획 통째로") },
    { value: "partial", label: t("studio.character.ink.erase.partial", "지나간 부분만") },
  ];
  const colorSources: readonly InkChoice<CharacterSurfaceInkColorSource>[] = [
    { value: "fixed", label: t("studio.character.ink.color.fixed", "직접 고른 색") },
    { value: "outline", label: t("studio.character.ink.color.outline", "외곽선 색 따라가기") },
  ];
  const brushStyles = CHARACTER_SURFACE_INK_BRUSH_STYLES.map((entry) => ({ value: entry.id, label: t(entry.labelKey, entry.label) }));
  const { min: radiusMin, max: radiusMax } = CHARACTER_SURFACE_INK_ERASE_RADIUS_RANGE;

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-2.5 [word-break:keep-all]">
      <InkChoiceGroup label={t("studio.character.ink.tool.label", "3D 펜선 도구")} value={ink.tool} choices={toolChoices} onChange={ink.setTool} />
      {ink.tool === "eraser" ? (
        <>
          <InkChoiceGroup label={t("studio.character.ink.erase.mode", "지우는 방식")} value={ink.eraseMode} choices={eraseModes} onChange={ink.setEraseMode} />
          <label className={RANGE_LABEL}>
            {t("studio.character.ink.erase.radius", { size: ink.eraseRadiusPx }, "지우개 크기 · {size}px")}
            <input type="range" min={radiusMin} max={radiusMax} step="1" value={ink.eraseRadiusPx}
              onChange={(event) => ink.setEraseRadiusPx(Number(event.currentTarget.value))} className="h-11 w-full" />
          </label>
        </>
      ) : null}
      <InkSwitch label={t("studio.character.ink.symmetry", "좌우 대칭")} checked={ink.symmetry} onChange={ink.setSymmetry}
        description={t("studio.character.ink.symmetry.hint", "모델의 좌우 중심을 기준으로 반대쪽 표면에도 같은 획을 그려요. 켜고 지우면 짝 획도 함께 지워요.")} />
      {ink.tool === "pen" ? (
        <>
          <InkChoiceGroup label={t("studio.character.ink.brush.label", "붓 모양")} value={ink.brushStyleId} choices={brushStyles} onChange={ink.selectBrushStyle} />
          <InkSwitch label={t("studio.character.ink.pressure", "마우스 필압 흉내")} checked={ink.pressureMode === "auto"}
            onChange={(checked) => ink.setPressureMode(checked ? "auto" : "off")}
            description={t("studio.character.ink.pressure.hint", "마우스 · 터치로 그릴 때 빠르게 그은 곳은 가늘게, 획 끝은 자연스럽게 가늘어지게 해요. 필압이 있는 펜은 펜의 필압을 그대로 써요.")} />
          <InkChoiceGroup label={t("studio.character.ink.color.source", "선 색 출처")} value={colorSource} choices={colorSources}
            onChange={(next) => ink.setStyle({ colorSource: next })} />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card/70 px-3 py-1.5 text-xs font-semibold text-fg-2">
            <label className="flex items-center gap-3">
              {t("studio.character.ink.color.pick", "고른 색")}
              <input type="color" value={ink.style.color} aria-label={t("studio.character.ink.color.aria", "3D 펜선 색")} disabled={followsOutline}
                onChange={(event) => ink.setStyle({ color: event.currentTarget.value })}
                className="size-11 rounded-lg border border-line bg-card p-0.5 disabled:cursor-not-allowed disabled:opacity-40" />
            </label>
            {followsOutline ? (
              <span className="inline-flex items-center gap-2">
                <span aria-hidden className="size-6 rounded-md border border-line" style={{ backgroundColor: ink.outlineColor }} />
                {t("studio.character.ink.color.following", { color: ink.outlineColor }, "지금 따라가는 외곽선 색 {color}")}
              </span>
            ) : null}
          </div>
          <label className={RANGE_LABEL}>
            {t("studio.character.ink.width", { width: (ink.style.baseWidth * 1000).toFixed(1) }, "선 굵기 · {width}mm")}
            <input type="range" min="0.002" max="0.03" step="0.001" value={ink.style.baseWidth}
              onChange={(event) => ink.setStyle({ baseWidth: Number(event.currentTarget.value) })} className="h-11 w-full" />
          </label>
          <label className={RANGE_LABEL}>
            {t("studio.character.ink.opacity", { percent: Math.round(ink.style.opacity * 100) }, "선 불투명도 · {percent}%")}
            <input type="range" min="0.1" max="1" step="0.05" value={ink.style.opacity}
              onChange={(event) => ink.setStyle({ opacity: Number(event.currentTarget.value) })} className="h-11 w-full" />
          </label>
        </>
      ) : null}
    </div>
  );
}
