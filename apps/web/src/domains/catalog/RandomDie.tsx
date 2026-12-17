import { useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

/** 면마다 찍힌 점 자리(3×3 칸의 번호). */
const PIPS: Readonly<Record<number, readonly number[]>> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
const FLING_PX = 36;

/**
 * 던지는 주사위. 누르거나, 끌어서 놓거나, Enter·Space로 굴린다.
 * 세게 던질수록 멀리 구른다. 움직임을 줄이면 구르지 않고 면만 바뀐다.
 */
export function RandomDie({ face, rolling, label, onRoll }: {
  readonly face: number;
  readonly rolling: boolean;
  readonly label: string;
  readonly onRoll: () => void;
}) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const [toss, setToss] = useState({ x: 0, y: 0, spin: 1 });
  const flung = useRef(false);

  const roll = (dx = 0, dy = 0, speed = 1) => {
    setToss({ x: Math.max(-90, Math.min(90, dx)), y: Math.max(-40, Math.min(40, dy)), spin: Math.min(3, Math.max(1, speed)) });
    onRoll();
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    start.current = { x: event.clientX, y: event.clientY, t: event.timeStamp };
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance < FLING_PX) return; // 짧게 누른 것은 click이 굴린다.
    const speed = distance / Math.max(16, event.timeStamp - from.t);
    flung.current = true;
    roll(dx, dy, speed * 2);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    roll();
  };

  return (
    <button
      type="button"
      className="random-die"
      data-rolling={rolling}
      aria-label={label}
      aria-busy={rolling}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClick={() => { if (flung.current) { flung.current = false; return; } roll(); }}
      onKeyDown={onKeyDown}
      style={{ "--toss-x": `${toss.x}px`, "--toss-y": `${toss.y}px`, "--toss-spin": toss.spin } as CSSProperties}
    >
      <span className="random-die__body" aria-hidden="true">
        {Array.from({ length: 9 }, (_, cell) => (
          <span key={cell} className="random-die__pip" data-on={PIPS[face]?.includes(cell) ?? false} />
        ))}
      </span>
    </button>
  );
}
