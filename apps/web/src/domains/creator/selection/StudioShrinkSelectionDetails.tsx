import { LoaderCircle, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { causeText } from "../workspace/cause-text";

import type { PixelSelection } from "../studio-selection-tools";
import type { ShrinkTargetBackgroundMode } from "./studio-shrink-selection";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SELECT = "min-h-9 rounded-md border border-line bg-bg px-2 text-xs text-fg disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11";
const GAPS = [0, 2, 4, 8] as const;

export interface StudioShrinkSelectionDetailsProps {
  readonly selection: PixelSelection | null;
  readonly imageSource: string | null;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly disabled: boolean;
  readonly onShrink: (selection: PixelSelection) => void;
  readonly onRunningChange: (running: boolean) => void;
  /** `warn`은 하지 못한 일이라는 뜻이다. */
  readonly onStatus: (text: string, warn?: boolean) => void;
}

/** 선택 작업대의 «축소 선택». 느슨하게 두른 지금 선택을 그림의 외곽선에 맞게 줄인다. */
export function StudioShrinkSelectionDetails({
  selection, imageSource, flipX, flipY, disabled, onShrink, onRunningChange, onStatus,
}: StudioShrinkSelectionDetailsProps) {
  const bt = useBilingual("studio.shrinkSelection");
  const [targetMode, setTargetMode] = useState<ShrinkTargetBackgroundMode>("transparent-or-surrounding");
  const [closeGapPx, setCloseGapPx] = useState<number>(2);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const runningChangeRef = useRef(onRunningChange);
  useEffect(() => {
    runningChangeRef.current = onRunningChange;
  });
  // 선택이나 그림이 바뀌면 늦게 끝난 결과가 새 선택을 덮지 않게 그만둔다.
  useEffect(() => () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setRunning(false);
    runningChangeRef.current(false);
  }, [selection, imageSource]);

  const shrink = async () => {
    if (!selection || !imageSource || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    onRunningChange(true);
    try {
      const { shrinkSelectionToArt } = await import("./shrink-to-art");
      const result = await shrinkSelectionToArt({ src: imageSource, selection, closeGapPx, targetMode, flipX, flipY, signal: controller.signal });
      if (abortRef.current !== controller) return;
      abortRef.current = null;
      if (result.kind === "fitted") {
        onShrink(result.selection);
        onStatus(bt("선택을 그림의 외곽선에 맞게 줄였어요. 선택 실행 취소로 되돌릴 수 있어요.", "The selection now fits the outline. Undo selection brings back the old one."));
      } else if (result.kind === "empty") {
        onStatus(bt("선택 안이 모두 배경이라 맞출 그림이 없어요. 선택은 그대로 뒀어요.", "Nothing but background was found inside, so the selection is unchanged."), true);
      } else {
        onStatus(bt("줄일 배경을 찾지 못했어요. 피사체 둘레가 투명하거나 한 가지 색일 때 맞출 수 있어요.", "No background to trim was found. This works when the area around the subject is clear or a single color."), true);
      }
    } catch (error) {
      if (abortRef.current !== controller) return;
      abortRef.current = null;
      onStatus(causeText(error, bt("선택을 줄이지 못했어요. 그림을 작게 줄여 다시 시도해 주세요.", "Couldn't shrink the selection. Make the image smaller and try again.")), true);
    } finally {
      if (abortRef.current === null) {
        setRunning(false);
        runningChangeRef.current(false);
      }
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5 text-xs">
      <span className="font-semibold text-fg-2">{bt("축소 선택", "Shrink to fit")}</span>
      <p className="leading-relaxed text-fg-3">
        {bt("피사체를 느슨하게 둘러 선택한 뒤 누르면, 배경을 따라 안쪽으로 줄어들어 외곽선에 맞게 선택돼요.", "Select loosely around a subject, then press the button. The selection shrinks through the background until it fits the outline.")}
      </p>
      <label className="flex items-center justify-between gap-2 text-fg-3">
        <span>{bt("배경으로 볼 곳", "Count as background")}</span>
        <select className={SELECT} disabled={disabled || running} value={targetMode} onChange={(event) => setTargetMode(event.target.value as ShrinkTargetBackgroundMode)}>
          <option value="transparent-or-surrounding">{bt("투명한 곳과 선택 둘레의 색", "Clear areas and the color around it")}</option>
          <option value="transparent">{bt("투명한 곳만", "Clear areas only")}</option>
        </select>
      </label>
      <label className="flex items-center justify-between gap-2 text-fg-3">
        <span>{bt("선 틈 닫기", "Close gaps")}</span>
        <select className={SELECT} disabled={disabled || running} value={closeGapPx} onChange={(event) => setCloseGapPx(Number(event.target.value))}>
          {GAPS.map((gap) => <option key={gap} value={gap}>{gap === 0 ? bt("사용 안 함", "Off") : `${gap}px`}</option>)}
        </select>
      </label>
      <button
        type="button"
        className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 font-medium text-fg-2 transition hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
        disabled={disabled || running || !selection || !imageSource}
        onClick={() => void shrink()}
      >
        {running ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Minimize2 className="size-3.5" aria-hidden="true" />}
        {bt("외곽선에 맞게 줄이기", "Shrink to fit")}
      </button>
    </div>
  );
}
