import type { CSSProperties } from "react";

import Link from "@/shared/navigation/router-link";

import { rotatePoint } from "./print-geometry";
import type { Bi } from "./print-types";
import { usePrintCopy } from "./use-print-copy";
import "./ms-core.css";

export interface LabelSlot {
  readonly id: string;
  /** 그림 viewBox 좌표. */
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "middle" | "end";
  readonly base: "top" | "middle" | "bottom";
  readonly text: Bi;
  readonly href?: string;
  readonly tone?: "head" | "sub";
  /** 줄 폭 상한(글자 수). 영어는 기본 14. */
  readonly maxChars?: number;
}

export interface PrintLabelsProps {
  readonly viewBox: readonly [number, number];
  readonly slots: readonly LabelSlot[];
  /** 그림이 기울었으면 자리 좌표만 같은 각도로 옮긴다(이름표 글자는 0° 그대로). */
  readonly transform?: { readonly rotate: number; readonly origin: readonly [number, number] };
}

const SHIFT_X = { start: "0%", middle: "-50%", end: "-100%" } as const;
const SHIFT_Y = { top: "0%", middle: "-50%", bottom: "-100%" } as const;

/**
 * 그림 위 HTML 이름표 층. 그림에 글자를 굽지 않아 언어가 바뀌면 이름표도 바뀐다.
 * 부모는 그림과 같은 비율의 상자여야 한다(`.ms-art` 안에 SVG 와 나란히 둔다).
 */
export function PrintLabels({ viewBox, slots, transform }: PrintLabelsProps) {
  const { text } = usePrintCopy();
  const [width, height] = viewBox;
  return (
    <div className="ms-labels">
      {slots.map((slot) => {
        const [x, y] = transform ? rotatePoint([slot.x, slot.y], transform.rotate, transform.origin) : [slot.x, slot.y];
        const style = {
          left: `${(x / width) * 100}%`,
          top: `${(y / height) * 100}%`,
          translate: `${SHIFT_X[slot.anchor]} ${SHIFT_Y[slot.base]}`,
          textAlign: slot.anchor === "middle" ? "center" : slot.anchor === "end" ? "right" : "left",
          "--ms-label-max": slot.maxChars ? `${slot.maxChars}ch` : undefined,
        } as CSSProperties;
        const label = text(slot.text);
        return (
          <span key={slot.id} className="ms-label" data-tone={slot.tone ?? "sub"} style={style}>
            {slot.href ? <Link href={slot.href}>{label}</Link> : label}
          </span>
        );
      })}
    </div>
  );
}
