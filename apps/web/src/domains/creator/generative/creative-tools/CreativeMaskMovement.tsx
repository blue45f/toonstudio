import { useEffect, useRef, type RefObject } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import { MAX_MASK_POSITIONS, maskOffsetAt, moveMaskAt, type MaskPosition, type MaskTravel } from "./creative-video-mask-motion";
import type { CreativeReference } from "./creative-provider-schema";

export interface MaskMovement {
  readonly travel: MaskTravel;
  readonly positions: readonly MaskPosition[];
  readonly confidence?: number;
}

interface View {
  readonly movement: MaskMovement;
  readonly timeUs: number;
  readonly startUs: number;
  readonly endUs: number;
}

/** 재생 시 실제 디코딩 시간, 정지 시 직접 지정한 시각에 맞춰 원본 위에 선택 영역만 표시한다. */
export function MaskMotionOverlay({ video, area, movement, timeUs, startUs, endUs }: View & {
  readonly video: RefObject<HTMLVideoElement | null>; readonly area: CreativeReference;
}) {
  const overlay = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const target = overlay.current; const player = video.current;
    if (!target || !player || !area.width || !area.height) return;
    const width = area.width; const height = area.height;
    const show = (time: number) => {
      target.hidden = time < startUs || time >= endUs;
      const offset = maskOffsetAt(movement.positions, time);
      target.style.transform = `translate(${offset.x / width * 100}%,${offset.y / height * 100}%)`;
    };
    show(timeUs);
    if (!player.requestVideoFrameCallback) return;
    let handle: number;
    const paint: VideoFrameRequestCallback = (_, metadata) => {
      if (!player.paused) show(Math.round(metadata.mediaTime * 1_000_000));
      handle = player.requestVideoFrameCallback(paint);
    };
    handle = player.requestVideoFrameCallback(paint);
    return () => player.cancelVideoFrameCallback(handle);
  }, [video, area, movement, timeUs, startUs, endUs]);
  return <img ref={overlay} alt="" src={area.dataUrl} className="pointer-events-none absolute inset-0 h-full w-full opacity-60 mix-blend-screen" />;
}

export function CreativeMaskMovement({ movement, timeUs, startUs, endUs, locked, onSeek, onEdit, onTrack }: View & {
  readonly locked: boolean;
  readonly onSeek: (seconds: number) => void;
  readonly onEdit: (next: MaskMovement | null) => void;
  readonly onTrack: () => void;
}) {
  const t = useBilingual("studio.creative.videoMask");
  const { travel, positions } = movement;
  const offset = maskOffsetAt(positions, timeUs);
  const existing = positions.some((point) => point.timeUs === timeUs);
  const outside = timeUs < startUs || timeUs >= endUs;
  const full = !existing && positions.length >= MAX_MASK_POSITIONS;
  const move = (axis: "x" | "y", value: number) => {
    if (locked || full || outside || !Number.isSafeInteger(value)) return;
    onSeek(timeUs / 1_000_000);
    onEdit({ travel, positions: moveMaskAt(positions, { ...offset, timeUs, [axis]: value }) });
  };
  return <fieldset disabled={locked} className="min-w-0 space-y-2 rounded-xl border border-line p-3 text-sm [word-break:keep-all]">
    <legend className="px-1 font-semibold">{t("시각별 마스크 위치", "Mask positions over time")}</legend>
    <p className="leading-5 text-fg-2">{t("영상을 멈추고 가로·세로 위치를 바꾸면 그 시각에 저장해요. 위치 사이에서는 같은 모양으로 부드럽게 이동해요.", "Pause and adjust the offsets to save this position. The same shape moves between positions.")}</p>
    {positions.length === 1 && positions[0]?.x === 0 && positions[0].y === 0 ? <>
      <button type="button" className={CREATIVE_BUTTON} onClick={onTrack}>{t("이 기기에서 이동 추적", "Track movement on this device")}</button>
      <p className="text-xs leading-5 text-fg-2">{t("선택 안의 무늬를 비교해 위치를 추정해요. 빠른 이동·가림·크기 변화가 있으면 직접 조정해 주세요.", "The selection's pattern guides position estimates. Adjust fast motion, occlusion or size changes manually.")}</p>
    </> : null}
    {movement.confidence !== undefined ? <p role="status">{t("추적한 위치를 확인하고 어긋난 곳을 직접 조정해 주세요.", "Check the tracked positions and correct any drift.")} {t("최저 일치 점수", "Minimum match score")} {Math.round(movement.confidence * 100)}/100</p> : null}
    <label className="grid min-w-0 gap-1 text-xs text-fg-2">{t("저장한 위치", "Saved positions")} ({positions.length})
      <select className={CREATIVE_FIELD} value={existing ? String(timeUs) : ""} onChange={(event) => { if (event.target.value) onSeek(Number(event.target.value) / 1_000_000); }}>
        <option value="" disabled>{t("위치로 이동", "Jump to position")}</option>
        {positions.map((point) => <option key={point.timeUs} value={point.timeUs}>{point.timeUs / 1_000_000}s · {point.x}, {point.y}px</option>)}
      </select>
    </label>
    <p>{t("현재 시각", "Current time")} {timeUs / 1_000_000}s</p>
    {outside ? <p role="status">{t("수정 구간 안으로 이동해 주세요.", "Seek inside the edit interval.")}</p> : null}
    {full ? <p role="status">{t("위치를 256개 저장했어요. 기존 위치를 지우거나 조정해 주세요.", "All 256 positions are used. Remove or adjust an existing one.")}</p> : null}
    {(["x", "y"] as const).map((axis) => {
      const min = axis === "x" ? travel.minX : travel.minY;
      const max = axis === "x" ? travel.maxX : travel.maxY;
      const label = axis === "x" ? t("가로 이동", "Horizontal offset") : t("세로 이동", "Vertical offset");
      return <label key={axis} className="block text-xs text-fg-2">{label} · {offset[axis]}px
        <input aria-label={label} type="range" min={min} max={max} step={1} value={offset[axis]} disabled={outside || full || min === max}
          className="block min-h-11 w-full accent-accent" onChange={(event) => move(axis, event.target.valueAsNumber)} />
      </label>;
    })}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CREATIVE_BUTTON} disabled={!existing || positions.length <= 1}
        onClick={() => onEdit({ travel, positions: positions.filter((point) => point.timeUs !== timeUs) })}>{t("이 위치 삭제", "Remove this position")}</button>
      <button type="button" className={CREATIVE_BUTTON} onClick={() => onEdit(null)}>{t("이동 지우고 원래 위치로 고정", "Clear motion and restore the original position")}</button>
    </div>
  </fieldset>;
}
