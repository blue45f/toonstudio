import { Loader2 } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

import { mapObjectContainClickToSourcePoint } from "./slimsam-prop-extractor";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Point = { readonly x: number; readonly y: number };
interface Size { readonly width: number; readonly height: number }
interface Props {
  readonly dataUrl: string;
  readonly size: Size;
  readonly onLoad: (size: Size) => void;
  readonly onPick: (point: Point | null) => void;
  readonly disabled: boolean;
  readonly progress?: string | null;
}

const ARROWS: Readonly<Record<string, Point>> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};
const clamp = (value: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(value)));

/** 좌표는 원본 기준이다. 마우스는 여백을 거부하고 키보드는 원화의 가운데에서 시작한다. */
export function StudioReversePropTarget({ dataUrl, size, onLoad, onPick, disabled, progress }: Props) {
  const t = useBilingual("creator.reverseKit.propTarget");
  const image = useRef<HTMLImageElement>(null);
  const guideId = useId();
  const [cursor, setCursor] = useState<Point | null>(null);
  const { width, height } = size;
  function current() {
    return cursor ?? { x: clamp(width * 0.5, width), y: clamp(height * 0.5, height) };
  }
  function move(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "Home") {
      event.preventDefault();
      setCursor({ x: clamp(width * 0.5, width), y: clamp(height * 0.5, height) });
      return;
    }
    const offset = ARROWS[event.key];
    if (!offset) return;
    event.preventDefault();
    const point = current();
    setCursor({
      x: clamp(point.x + offset.x * (event.shiftKey ? 1 : Math.max(1, Math.round(width / 20))), width),
      y: clamp(point.y + offset.y * (event.shiftKey ? 1 : Math.max(1, Math.round(height / 20))), height),
    });
  }
  function pick(event: MouseEvent<HTMLButtonElement>) {
    const rect = image.current?.getBoundingClientRect();
    const bounds = rect && rect.width > 0 && rect.height > 0 ? rect : event.currentTarget.getBoundingClientRect();
    const keyboard = event.detail === 0 && !event.clientX && !event.clientY;
    const point = keyboard ? current() : mapObjectContainClickToSourcePoint(event.clientX, event.clientY, bounds, size);
    if (point) setCursor(point);
    onPick(point);
  }
  return <>
    <button type="button" data-testid="reverse-kit-extract-canvas" disabled={disabled}
      onClick={pick} onKeyDown={move} aria-describedby={guideId}
      aria-label={t("원본 그림에서 추출할 소품 위치 클릭", "Tap a prop to extract it from the drawing")}
      className="relative flex min-h-11 w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
    >
      <span className="relative block w-full">
        <img ref={image} src={dataUrl} alt={t("소품 추출 원본", "Source drawing")}
          className="block max-h-56 w-full object-contain" draggable={false}
          onLoad={({ currentTarget }) => {
            setCursor(null);
            onLoad({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight });
          }} />
        {cursor && !progress && (
          <svg aria-hidden viewBox={"0 0 " + width + " " + height} className="pointer-events-none absolute inset-0 size-full">
            <g fill="none" transform={"translate(" + (cursor.x + 0.5) + " " + (cursor.y + 0.5) + ")"}>
              <circle r={Math.max(width, height) * 0.035} stroke="var(--color-scrim)" strokeWidth={4} vectorEffect="non-scaling-stroke" />
              <circle r={Math.max(width, height) * 0.035} stroke="var(--color-on-scrim)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </g>
          </svg>
        )}
      </span>
      {progress && <span role="status" className="absolute inset-0 flex items-center justify-center gap-1.5 bg-panel/85 text-xs font-semibold text-fg">
        <Loader2 size={15} className="animate-spin" aria-hidden />{progress}
      </span>}
    </button>
    <span className="sr-only" id={guideId}>{t(
      "방향키로 이동하고 Enter로 추출하세요. Shift와 방향키로 한 픽셀씩 이동하고 Home으로 가운데로 돌아가세요.",
      "Use arrow keys to move, Shift and arrow keys for one pixel, Home to center and Enter to extract.",
    )}</span>
    {cursor && <span className="sr-only" aria-live="polite">{cursor.x + 1}, {cursor.y + 1}</span>}
  </>;
}
