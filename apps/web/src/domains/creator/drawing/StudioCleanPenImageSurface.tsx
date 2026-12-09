import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";
import { studioCleanPenImagePointer } from "./studio-clean-pen-image-pointer";

interface Props {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly label: string;
  readonly hintId: string;
  readonly disabled: boolean;
  readonly penWidth: number;
  readonly eraseWidth: number;
  readonly color: string;
  readonly onStroke: (stroke: StudioCleanPenImageStroke) => void;
  readonly onLoaded: (src: string | null) => void;
}
interface Gesture {
  readonly pointerId: number;
  readonly points: number[];
  readonly penWidth: number;
  readonly eraseWidth: number;
  readonly color: string;
}

export function StudioCleanPenImageSurface(props: Props) {
  const gestureRef = useRef<Gesture | null>(null);
  const [guide, setGuide] = useState<Gesture | null>(null);
  const clear = () => { gestureRef.current = null; setGuide(null); };
  useEffect(() => {
    if (props.disabled) { gestureRef.current = null; setGuide(null); }
  }, [props.disabled, props.src]);
  useEffect(() => () => { gestureRef.current = null; }, []);

  function point(event: Pick<PointerEvent, "clientX" | "clientY">, element: HTMLDivElement, inside: boolean) {
    const bounds = element.getBoundingClientRect();
    return studioCleanPenImagePointer({
      clientX: event.clientX, clientY: event.clientY,
      left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
      nativeWidth: props.width, nativeHeight: props.height, requireInside: inside,
    });
  }

  function append(event: Pick<PointerEvent, "clientX" | "clientY">, element: HTMLDivElement, gesture: Gesture) {
    const next = point(event, element, false);
    if (!next) return;
    const length = gesture.points.length;
    if (gesture.points[length - 2] === next.x && gesture.points[length - 1] === next.y) return;
    gesture.points.push(next.x, next.y);
  }

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (props.disabled || gestureRef.current || !event.isPrimary || event.button !== 0) return;
    const start = point(event, event.currentTarget, true);
    if (!start) return;
    event.preventDefault(); event.stopPropagation();
    const gesture: Gesture = {
      pointerId: event.pointerId, points: [start.x, start.y],
      penWidth: props.penWidth, eraseWidth: props.eraseWidth, color: props.color,
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); }
    catch { return; }
    gestureRef.current = gesture;
    setGuide({ ...gesture, points: [...gesture.points] });
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || props.disabled || gesture.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    const coalesced = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of coalesced) append(sample, event.currentTarget, gesture);
    append(event, event.currentTarget, gesture);
    setGuide({ ...gesture, points: [...gesture.points] });
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    append(event, event.currentTarget, gesture);
    clear();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (props.disabled) return;
    const points = gesture.points.length === 2 ? [...gesture.points, ...gesture.points] : gesture.points;
    props.onStroke({ points, penWidth: gesture.penWidth, eraseWidth: gesture.eraseWidth, color: gesture.color });
  }

  return (
    <div
      role="application" aria-label={props.label} aria-describedby={props.hintId} aria-disabled={props.disabled}
      data-studio-clean-pen-surface="true" data-native-width={props.width} data-native-height={props.height}
      className="relative w-full overflow-hidden rounded-xl ring-1 ring-line outline-none focus-visible:ring-2 focus-visible:ring-accent"
      style={{
        height: "min(42dvh, 420px)", touchAction: "none", cursor: props.disabled ? "wait" : "crosshair",
        backgroundColor: "var(--color-panel)",
        backgroundImage: "linear-gradient(45deg,var(--color-line) 25%,transparent 25%),linear-gradient(-45deg,var(--color-line) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,var(--color-line) 75%),linear-gradient(-45deg,transparent 75%,var(--color-line) 75%)",
        backgroundSize: "16px 16px", backgroundPosition: "0 0,0 8px,8px -8px,-8px 0",
      }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up}
      onPointerCancel={event => { if (gestureRef.current?.pointerId === event.pointerId) clear(); }}
      onLostPointerCapture={event => { if (gestureRef.current?.pointerId === event.pointerId) clear(); }}
    >
      <img src={props.src} alt="" draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
        onLoad={event => props.onLoaded(event.currentTarget.src === props.src
          && event.currentTarget.naturalWidth === props.width && event.currentTarget.naturalHeight === props.height ? props.src : null)}
        onError={() => props.onLoaded(null)} />
      {guide ? (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox={`0 0 ${props.width} ${props.height}`} preserveAspectRatio="xMidYMid meet">
          <polyline points={Array.from({ length: guide.points.length / 2 }, (_, index) =>
            `${guide.points[index * 2]},${guide.points[index * 2 + 1]}`).join(" ")}
            fill="none" stroke="var(--color-accent)" strokeOpacity={0.3} strokeWidth={guide.eraseWidth}
            strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={Array.from({ length: guide.points.length / 2 }, (_, index) =>
            `${guide.points[index * 2]},${guide.points[index * 2 + 1]}`).join(" ")}
            fill="none" stroke={guide.color} strokeWidth={guide.penWidth}
            strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </div>
  );
}
