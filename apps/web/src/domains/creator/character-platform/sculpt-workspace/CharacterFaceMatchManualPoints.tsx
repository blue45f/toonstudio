/**
 * 얼굴 파츠 추천(G05) — 수동 6점 지정(두 눈 중심 · 코끝 · 두 입꼬리 · 턱끝).
 *
 * 검출이 안 되거나 불확실할 때(웹툰 그림에서 흔하다) 쓴다. 점마다 버튼이라 Tab 으로 고르고 화살표로 옮긴다
 * (Shift 는 크게). 마우스 · 터치는 점을 끌거나, 점을 고른 뒤 이미지를 누르면 그 자리로 옮긴다. 위치는 aria-live 로 읽어 준다.
 * 이미지는 화면에 보여 주기만 하고 보관하지 않는다(객체 URL 은 바뀌거나 닫힐 때 해제).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import {
  FACE_MATCH_MANUAL_POINT_IDS,
  FACE_MATCH_MANUAL_POINT_LABELS,
  type FaceMatchManualPointId,
  type FaceMatchManualPoints,
} from "./character-face-match-descriptors";
import { describeFaceMatchManualPoint, moveFaceMatchManualPoint, placeFaceMatchManualPoint } from "./character-face-match-flow";

import { cn } from "@/shared/lib/utils";

const POINT_TONE: Readonly<Record<FaceMatchManualPointId, string>> = Object.freeze({
  eyeA: "bg-accent",
  eyeB: "bg-accent",
  noseTip: "bg-warn",
  mouthA: "bg-bad",
  mouthB: "bg-bad",
  chin: "bg-good",
});

const SHORT: Readonly<Record<FaceMatchManualPointId, string>> = Object.freeze({
  eyeA: "눈", eyeB: "눈", noseTip: "코", mouthA: "입", mouthB: "입", chin: "턱",
});

export interface CharacterFaceMatchManualPointsProps {
  readonly file: Blob;
  readonly width: number;
  readonly height: number;
  readonly points: FaceMatchManualPoints;
  readonly onChange: (points: FaceMatchManualPoints) => void;
}

export function CharacterFaceMatchManualPoints({ file, width, height, points, onChange }: CharacterFaceMatchManualPointsProps) {
  const listId = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [active, setActive] = useState<FaceMatchManualPointId>("eyeA");
  /** 점을 잡은 손가락 · 펜 하나만 따라간다. 놓을 때까지 다른 손가락과 손바닥은 듣지 않는다. */
  const [dragging, setDragging] = useState<{ id: FaceMatchManualPointId; pointerId: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const step = Math.max(width, height) * 0.01;

  const toImage = (event: PointerEvent<HTMLElement>) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return { x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * height };
  };

  const commit = (next: FaceMatchManualPoints, id: FaceMatchManualPointId) => {
    onChange(next);
    setAnnouncement(describeFaceMatchManualPoint(id, next, width, height));
  };

  const onPointKeyDown = (id: FaceMatchManualPointId, event: KeyboardEvent<HTMLButtonElement>) => {
    const amount = event.shiftKey ? step * 5 : step;
    const delta = { ArrowLeft: [-amount, 0], ArrowRight: [amount, 0], ArrowUp: [0, -amount], ArrowDown: [0, amount] }[event.key];
    if (!delta) return;
    event.preventDefault();
    commit(moveFaceMatchManualPoint(points, id, delta[0]!, delta[1]!, width, height), id);
  };

  const onFramePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging || (event.target !== event.currentTarget && !(event.target instanceof HTMLImageElement))) return;
    const at = toImage(event);
    if (at) commit(placeFaceMatchManualPoint(points, active, at.x, at.y, width, height), active);
  };

  const onFramePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (dragging?.pointerId !== event.pointerId) return;
    const at = toImage(event);
    if (at) onChange(placeFaceMatchManualPoint(points, dragging.id, at.x, at.y, width, height));
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (dragging?.pointerId !== event.pointerId) return;
    setAnnouncement(describeFaceMatchManualPoint(dragging.id, points, width, height));
    setDragging(null);
  };

  return (
    <div className="space-y-2" data-character-face-match-manual="true">
      <p className="text-xs leading-relaxed text-fg-3">
        점을 끌거나, 아래 목록에서 점을 고른 뒤 이미지를 눌러 옮겨 주세요. 키보드는 점에서 화살표 키(Shift 는 크게)로 옮겨요.
      </p>
      <div
        ref={frameRef}
        role="group"
        aria-label="얼굴 점 찍기 이미지"
        className="relative w-full touch-none select-none overflow-hidden rounded-xl border border-line bg-canvas"
        style={{ aspectRatio: `${width} / ${height}` }}
        onPointerDown={onFramePointerDown}
        onPointerMove={onFramePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {url ? <img src={url} alt="" draggable={false} className="pointer-events-none h-full w-full object-fill" /> : null}
        {FACE_MATCH_MANUAL_POINT_IDS.map((id) => {
          const point = points[id];
          return (
            <button
              key={id}
              type="button"
              aria-label={describeFaceMatchManualPoint(id, points, width, height)}
              aria-pressed={active === id}
              data-character-face-match-point={id}
              onFocus={() => setActive(id)}
              onKeyDown={(event) => onPointKeyDown(id, event)}
              onPointerDown={(event) => {
                event.stopPropagation();
                if (dragging) return;
                event.currentTarget.setPointerCapture?.(event.pointerId);
                setActive(id);
                setDragging({ id, pointerId: event.pointerId });
              }}
              onPointerMove={onFramePointerMove}
              onPointerUp={endDrag}
              onLostPointerCapture={endDrag}
              className={cn(
                "absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-panel text-xs font-bold text-on-accent shadow",
                POINT_TONE[id],
                STUDIO_FOCUS_RING,
                active === id && "ring-2 ring-fg",
              )}
              style={{ left: `${(point.x / Math.max(1, width)) * 100}%`, top: `${(point.y / Math.max(1, height)) * 100}%` }}
            >
              {SHORT[id]}
            </button>
          );
        })}
      </div>
      <p id={listId} className="text-xs font-semibold text-fg-2">옮길 점</p>
      <div role="radiogroup" aria-labelledby={listId} className="grid grid-cols-2 gap-1">
        {FACE_MATCH_MANUAL_POINT_IDS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active === id}
            onClick={() => setActive(id)}
            className={cn(
              "flex min-h-11 items-center gap-1.5 rounded-lg border px-2 text-left text-xs font-semibold",
              STUDIO_FOCUS_RING,
              active === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", POINT_TONE[id])} />
            {FACE_MATCH_MANUAL_POINT_LABELS[id]}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="min-h-4 text-xs text-fg-3">{announcement}</p>
    </div>
  );
}
