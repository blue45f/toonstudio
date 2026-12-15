/**
 * 출력 도크의 파일 크기 설정.
 *
 * - 긴 변: 기존처럼 1024·2048·4096px 중 하나로 긴 변을 맞춘다(비율은 비율 선택이나 현재 화면).
 * - 정확한 픽셀: 가로×세로를 직접 적는다. 비율 잠금, 「현재 뷰포트 크기」, 「연결된 컷 크기」를 고를 수 있다.
 *   PNG·PSD 한도를 넘으면 줄이지 않고 이유를 바로 보여 주며, 내보내기도 같은 이유로 멈춘다.
 *
 * 숫자가 들어가는 문구는 번역 키가 늘지 않도록 고정 문구와 숫자를 따로 잇는다.
 */
import { Link2, Link2Off } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { CHARACTER_EXPORT_EDGES } from "./character-sculpt-export";
import {
  CHARACTER_OUTPUT_PIXEL_LIMITS,
  characterOutputLockRatio,
  characterOutputSizeIssue,
  clearCharacterOutputPixels,
  initialCharacterOutputPixels,
  resizeCharacterOutputPixels,
  setCharacterOutputPixels,
} from "./character-output-size";
import { useCharacterOutputSizeIssueText } from "./use-character-output-size-issue";

import type { CharacterExportEdge } from "./character-sculpt-export";
import type { CharacterOutputFraming } from "./character-sculpt-framing";
import type { CharacterOutputPixels } from "./character-output-size";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const SCOPE = "CharacterOutputSizeControls";
const CONTROL = cn(
  "min-h-11 shrink-0 rounded-lg border border-line bg-panel px-2 text-fg disabled:cursor-not-allowed disabled:opacity-45",
  STUDIO_FOCUS_RING,
);
const SEGMENT = cn(
  "inline-flex min-h-11 items-center justify-center px-2.5 text-[0.7rem] font-semibold transition-colors motion-reduce:transition-none",
  "disabled:cursor-not-allowed disabled:opacity-45",
  STUDIO_FOCUS_RING,
);
const CHIP = cn(
  "inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card px-2.5 text-[0.7rem] font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

function isExportEdge(value: number): value is CharacterExportEdge {
  return CHARACTER_EXPORT_EDGES.some((edge) => edge === value);
}

interface Props {
  readonly framing: CharacterOutputFraming;
  /** 없으면 정확한 픽셀을 고를 수 없다(출력 구도를 바꿀 수 없는 단독 도크). */
  readonly onFramingChange?: (value: CharacterOutputFraming) => void;
  readonly exportEdge: CharacterExportEdge;
  readonly onExportEdgeChange: (edge: CharacterExportEdge) => void;
  readonly disabled: boolean;
  readonly compact?: boolean;
  /** 지금 3D 뷰포트의 그리기 픽셀. 아직 모르면 null. */
  readonly readViewportPixels: () => CharacterOutputPixels | null;
  /** 원고 컷에서 연 캐릭터면 그 컷 PNG의 픽셀 크기, 아니면 null. */
  readonly linkedCutPixels: CharacterOutputPixels | null;
}

type AxisDraft = { readonly axis: "width" | "height"; readonly text: string };

export function CharacterOutputSizeControls({
  framing, onFramingChange, exportEdge, onExportEdgeChange, disabled, compact = false, readViewportPixels, linkedCutPixels,
}: Props) {
  const bt = useBilingual(SCOPE);
  const describeIssue = useCharacterOutputSizeIssueText();
  const widthId = useId();
  const heightId = useId();
  const helpId = useId();
  const [locked, setLocked] = useState(true);
  const [lockRatio, setLockRatio] = useState<number | null>(null);
  const [draft, setDraft] = useState<AxisDraft | null>(null);
  const [viewportMissing, setViewportMissing] = useState(false);
  const pixels = onFramingChange ? framing.pixels : undefined;

  const applyPixels = (next: CharacterOutputPixels) => {
    if (!onFramingChange) return;
    setDraft(null);
    setViewportMissing(false);
    setLockRatio(next.width / next.height);
    onFramingChange(setCharacterOutputPixels(framing, next));
  };
  const chooseLongEdge = () => {
    if (!onFramingChange || !pixels) return;
    setDraft(null);
    onFramingChange(clearCharacterOutputPixels(framing));
  };
  const chooseExact = () => {
    if (pixels) return;
    applyPixels(initialCharacterOutputPixels(framing, exportEdge, readViewportPixels()));
  };
  const commitAxis = () => {
    if (!onFramingChange || !pixels || draft === null) return;
    const value = Number(draft.text);
    setDraft(null);
    setViewportMissing(false);
    if (draft.text.trim() === "" || !Number.isFinite(value) || value < 1) return;
    const ratio = locked ? characterOutputLockRatio(pixels, lockRatio) : null;
    if (ratio !== null) setLockRatio(ratio);
    const next = resizeCharacterOutputPixels(pixels, { axis: draft.axis, value }, ratio);
    if (next.width === pixels.width && next.height === pixels.height) return;
    onFramingChange(setCharacterOutputPixels(framing, next));
  };
  const takeViewportSize = () => {
    const next = readViewportPixels();
    if (next) applyPixels(next);
    else setViewportMissing(true);
  };

  const modeToggle = onFramingChange ? (
    <div role="group" aria-label={bt("출력 크기 정하는 방법", "How to set the output size")}
      className="inline-flex shrink-0 overflow-hidden rounded-xl border border-line bg-card">
      <button type="button" aria-pressed={!pixels} disabled={disabled} onClick={chooseLongEdge}
        className={cn(SEGMENT, !pixels ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg")}>
        {bt("긴 변", "Long edge")}
      </button>
      <button type="button" aria-pressed={Boolean(pixels)} disabled={disabled} onClick={chooseExact}
        className={cn(SEGMENT, "border-l border-line", pixels ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg")}>
        {bt("정확한 픽셀", "Exact pixels")}
      </button>
    </div>
  ) : null;

  if (!pixels) {
    return (
      <div data-character-output-size="long-edge" className="contents">
        {modeToggle ?? <span className="shrink-0">{bt("파일 긴 변", "File long edge")}</span>}
        <select
          aria-label={bt("파일 내보내기 해상도", "Export resolution")}
          value={exportEdge}
          disabled={disabled}
          onChange={(event) => {
            const value = Number(event.currentTarget.value);
            if (isExportEdge(value)) onExportEdgeChange(value);
          }}
          className={CONTROL}
        >
          {CHARACTER_EXPORT_EDGES.map((edge) => <option key={edge} value={edge}>{edge} px</option>)}
        </select>
        <span data-character-export-size-help="true" className={cn("min-w-0 text-fg-3", compact && "basis-full")}>
          {framing.aspect === "viewport" ? bt("화면 비율 유지", "Keeps the screen ratio") : bt("가이드 안쪽을 잘라 저장", "Saves the area inside the guide")}
          {` · ${bt("PSD 최대", "PSD up to")} ${CHARACTER_OUTPUT_PIXEL_LIMITS.psdMaxEdge} px`}
        </span>
      </div>
    );
  }

  const pngIssue = characterOutputSizeIssue(framing, "png");
  const psdIssue = characterOutputSizeIssue(framing, "psd");
  const sizeLabel = `${pixels.width}×${pixels.height}px`;
  const help = [
    sizeLabel,
    !pngIssue && !psdIssue ? bt("PNG·PSD 모두 이 크기 그대로 저장해요.", "Both PNG and PSD save at exactly this size.") : null,
    !pngIssue && psdIssue ? bt("PNG는 이 크기 그대로 저장해요.", "PNG saves at exactly this size.") : null,
    pngIssue ? describeIssue(pngIssue) : null,
    psdIssue && psdIssue.code !== pngIssue?.code ? describeIssue(psdIssue) : null,
    viewportMissing ? bt("3D 화면이 아직 준비되지 않아 뷰포트 크기를 쓰지 않았어요.", "The 3D view is not ready yet, so its size was not used.") : null,
  ].filter((part): part is string => part !== null).join(" ");
  const axisInput = (axis: "width" | "height", id: string, label: string) => (
    <label htmlFor={id} className="inline-flex min-w-0 shrink-0 items-center gap-1">
      {label}
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={draft?.axis === axis ? draft.text : String(pixels[axis])}
        disabled={disabled}
        aria-describedby={helpId}
        aria-invalid={pngIssue !== null || psdIssue !== null ? true : undefined}
        data-testid={`shaper-output-${axis}`}
        onChange={(event) => setDraft({ axis, text: event.currentTarget.value })}
        onBlur={commitAxis}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          commitAxis();
        }}
        className={cn(CONTROL, "w-[5.5rem] text-right tabular-nums")}
      />
    </label>
  );

  return (
    <div data-character-output-size="pixels" className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1">
      {modeToggle}
      {axisInput("width", widthId, bt("가로", "Width"))}
      <button
        type="button"
        aria-pressed={locked}
        aria-label={bt("가로세로 비율 고정", "Lock aspect ratio")}
        title={bt("켜 두면 한쪽을 바꿀 때 다른 쪽이 같은 비율로 따라 바뀌어요.", "When on, changing one side updates the other to keep the ratio.")}
        disabled={disabled}
        onClick={() => {
          setLocked(!locked);
          setLockRatio(pixels.width / pixels.height);
        }}
        className={cn(CHIP, "min-w-11 px-0", locked && "border-accent bg-accent-soft text-accent")}
      >
        {locked ? <Link2 size={15} aria-hidden /> : <Link2Off size={15} aria-hidden />}
      </button>
      {axisInput("height", heightId, bt("세로", "Height"))}
      <span className="shrink-0 text-fg-3">px</span>
      <button type="button" className={CHIP} disabled={disabled} onClick={takeViewportSize}
        title={bt("3D 뷰포트가 지금 그리는 픽셀 크기를 그대로 써요.", "Uses the pixel size the 3D viewport draws right now.")}>
        {bt("현재 뷰포트 크기", "Current viewport size")}
      </button>
      <button type="button" className={CHIP} disabled={disabled || linkedCutPixels === null}
        onClick={() => { if (linkedCutPixels) applyPixels(linkedCutPixels); }}
        title={linkedCutPixels
          ? `${bt("원고 컷 이미지와 같은 크기로 맞춰요.", "Matches the manuscript cut image size.")} ${linkedCutPixels.width}×${linkedCutPixels.height}px`
          : bt("원고 컷에서 연 캐릭터일 때 쓸 수 있어요.", "Available when the character was opened from a manuscript cut.")}>
        {bt("연결된 컷 크기", "Linked cut size")}
      </button>
      <span
        id={helpId}
        role="status"
        data-character-export-size-help="true"
        data-character-output-size-issue={pngIssue?.code ?? psdIssue?.code ?? undefined}
        className={cn("min-w-0 basis-full", pngIssue || psdIssue ? "text-bad" : "text-fg-3")}
      >
        {help}
      </span>
    </div>
  );
}
