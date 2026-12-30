import { useId, useState, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { focusStagePicture } from "../reverse-kit/stage-picture-region";

type Focus = { readonly x: number; readonly y: number; readonly percent: number };

/** 분석할 위치만 고른다. 원고와 입력 파일은 바뀌지 않는다. */
export function useStagePictureFocus(face: boolean, locked: boolean) {
  const bt = useBilingual("StudioStagePictureFocus");
  const description = useId();
  const [point, setPoint] = useState<Focus>();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const region = point && size && focusStagePicture(size, face, point.percent, point.x, point.y);
  const anchor = region && { x: region.x + region.width * 0.5, y: region.y + region.height * 0.5 };

  function begin(image: HTMLImageElement | null) {
    if (locked || !image?.naturalWidth || !image.naturalHeight) return;
    setSize({ width: image.naturalWidth, height: image.naturalHeight });
    setPoint({ x: 0.5, y: 0.5, percent: face ? 55 : 85 });
  }

  function position(event: PointerEvent<HTMLButtonElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!point || !bounds.width || !bounds.height) return;
    setPoint({
      ...point, x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
      y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)),
    });
  }

  return {
    region, begin, clear: () => setPoint(undefined),
    overlay: region && point && anchor && (
      <button type="button" tabIndex={locked ? -1 : 0} disabled={locked} aria-describedby={description}
        aria-label={bt("분석 위치 이동", "Move analysis area")}
        className="absolute inset-0 touch-none cursor-crosshair overflow-hidden rounded-lg focus-visible:outline-accent"
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          position(event);
        }}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          position(event);
        }}
        onKeyDown={event => {
          const distance = event.shiftKey ? 0.01 : 0.05;
          const dx = event.key === "ArrowLeft" ? -distance : event.key === "ArrowRight" ? distance : 0;
          const dy = event.key === "ArrowUp" ? -distance : event.key === "ArrowDown" ? distance : 0;
          if (!dx && !dy) return;
          event.preventDefault();
          event.stopPropagation();
          setPoint({ ...point, x: anchor.x + dx, y: anchor.y + dy });
        }}
        onClick={event => {
          if (event.detail === 0) setPoint({ ...point, x: 0.5, y: 0.5 });
        }}>
        <span aria-hidden="true" className="pointer-events-none absolute rounded-sm border-2 border-white outline outline-1 outline-black"
          style={{
            left: region.x * 100 + "%", top: region.y * 100 + "%",
            width: region.width * 100 + "%", height: region.height * 100 + "%",
            boxShadow: "0 0 0 900px rgb(0 0 0 / 60%)",
          }} />
      </button>
    ),
    controls: region && point && anchor && <>
      <p id={description} className="leading-relaxed">
        {face ? bt("얼굴 주위에 여백을 남겨 주세요.", "Leave space around the face.")
          : bt("어깨와 팔이 모두 들어오게 맞춰 주세요.", "Include both shoulders and arms.")}
        {" "}{bt("그림을 누르거나 방향키로 옮겨요.", "Tap the image or use arrow keys.")}
        <span className="sr-only" role="status">{bt("중심", "Center")} {Math.round(anchor.x * 100)}%, {Math.round(anchor.y * 100)}%</span>
      </p>
      <label>
        <span className="flex justify-between gap-1"><span>{bt("범위 크기", "Area size")}</span>{point.percent}%</span>
        <input type="range" className="min-h-11 w-full accent-accent" min="10" max="100" step="1"
          aria-label={bt("분석 범위 크기", "Analysis area size")} aria-valuetext={point.percent + "%"}
          disabled={locked} value={point.percent}
          onChange={event => setPoint({ ...anchor, percent: event.currentTarget.valueAsNumber })} />
      </label>
    </>,
  };
}
