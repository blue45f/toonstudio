import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";

import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import { plateVar } from "@/shared/components/manuscript/core/print-plates";
import type { Bi, PlateId } from "@/shared/components/manuscript/core/print-types";
import { PrintSheet } from "@/shared/components/manuscript/core/PrintSheet";
import { PrintStage } from "@/shared/components/manuscript/core/PrintStage";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";
import Link from "@/shared/navigation/router-link";

import "./structure.css";

/** 면 색 하나: 판 다섯 중 하나, 또는 먹 망점(주홍 구역의 도해처럼 판을 아낄 때). */
export type ProofTone = PlateId | "ink";

export interface ProofPin {
  /** 핀 번호(1부터). 이름표·목록의 번호와 같다. */
  readonly n: number;
  /** 핀이 앉는 자리(바탕 그림 좌표). */
  readonly x: number;
  readonly y: number;
  readonly label: Bi;
  /** 있으면 이름표 전체가 그 주소로 가는 링크다. */
  readonly href?: string;
  /** 넓은 화면에서 이름표가 놓이는 여백. */
  readonly side: "left" | "right";
  /** 이름표의 높이(바탕 그림 좌표 y). 지시선은 핀에서 이 높이의 가장자리로 간다. */
  readonly slotY: number;
  /** 핀 면의 판. 길잡이 핀은 가리키는 구역의 판을 쓴다. 생략하면 교정지 판. */
  readonly plate?: PlateId;
}

export interface ProofSheetProps {
  /** 바탕 그림(svg 안에 들어갈 <g>). `proof-bases/` 의 바탕을 쓴다. */
  readonly base: ReactNode;
  readonly viewBox: readonly [number, number];
  readonly pins: readonly ProofPin[];
  readonly plate: PlateId;
  /** 그림 전체 이름(읽는 이에게 figure 이름으로). */
  readonly label: Bi;
  /** 판이 켜진 핀. 생략하면 모두 켜짐. 꺼진 핀은 종이색 면에 먹 테두리만. */
  readonly activePins?: readonly number[];
}

const PIN_R = 15;
/** 지시선이 꺾이는 자리 — 가장자리 안쪽으로 이만큼. */
const ELBOW = 28;

function leaderPath(pin: ProofPin, width: number): string {
  const edge = pin.side === "left" ? 0 : width;
  const elbow = pin.side === "left" ? ELBOW : width - ELBOW;
  const fromX = pin.x + (pin.side === "left" ? -PIN_R : PIN_R);
  return `M${fromX} ${pin.y}L${elbow} ${pin.slotY}H${edge}`;
}

/**
 * 교정지 — 바탕 그림 위에 번호 핀(먹 테두리 + 판 채움)을 꽂고, 핀마다 이름표를 단다.
 * 넓은 칸에서는 이름표가 그림 양옆 여백에 지시선으로 붙고, 좁은 칸에서는 그림 아래 번호 목록이 된다
 * (container query — 같은 목록 하나를 두 배치로 보여 준다). 이름표는 44px 넘는 링크다.
 */
export function ProofSheet({ base, viewBox, pins, plate, label, activePins }: ProofSheetProps) {
  const { text } = usePrintCopy();
  const [hot, setHot] = useState<number | null>(null);
  const [width, height] = viewBox;
  const active = (n: number) => activePins === undefined || activePins.includes(n);
  return (
    <PrintStage as="figure" reveal="view" plate={plate} hideReplay className="ps-proof" aria-label={text(label)}>
      <div className="ps-proof__grid" data-hot={hot ?? undefined}>
        <PrintSheet variant="frame" plate={plate} marks="none" as="div" className="ps-proof__sheet">
          <div className="ms-art">
            <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
              {base}
              {pins.map((pin, index) => (
                <g key={pin.n} className="ps-proof__leader" data-dim={hot !== null && hot !== pin.n ? "" : undefined}>
                  <InkStroke d={leaderPath(pin, width)} weight="hair" layer="ink" at={360 + index * 60} dur={240} />
                  <circle cx={pin.side === "left" ? 0 : width} cy={pin.slotY} r={2.6} fill="var(--print-ink)" />
                </g>
              ))}
              {pins.map((pin, index) => (
                <g
                  key={pin.n}
                  className="ps-proof__pin pm-pop"
                  data-n={pin.n}
                  data-active={active(pin.n) ? "" : undefined}
                  data-dim={hot !== null && hot !== pin.n ? "" : undefined}
                  style={{ "--at": `${120 + index * 70}ms` } as CSSProperties}
                >
                  <circle cx={pin.x} cy={pin.y} r={PIN_R} fill={active(pin.n) ? plateVar(pin.plate ?? plate) : "var(--print-paper)"} />
                  <circle cx={pin.x} cy={pin.y} r={PIN_R} fill="none" stroke="var(--print-ink)" strokeWidth={active(pin.n) ? 2.4 : 1.4} />
                  <text x={pin.x} y={pin.y} dy="0.36em" textAnchor="middle" className="ps-proof__numeral" fill="var(--print-ink)">{pin.n}</text>
                </g>
              ))}
            </svg>
          </div>
        </PrintSheet>
        <ol className="ps-proof__list">
          {pins.map((pin) => {
            // SVG의 가로 길이를 기준으로 번호 위치를 구한다. 넓은 화면에서만
          // 왼쪽·오른쪽 이름표의 높이를 기준으로 세로 차이를 계산한다.
          const style = {
            "--ps-slot": `${(pin.slotY / height) * 100}%`,
            "--ps-pin": plateVar(pin.plate ?? plate),
            "--ps-x": pin.x / width,
            "--ps-y": pin.y / width,
            "--ps-offset": (pin.y - pin.slotY) / width,
          } as CSSProperties;
            const body = (
              <>
                <span className="ps-proof__badge" data-active={active(pin.n) ? "" : undefined} aria-hidden="true">{pin.n}</span>
                <span className="ps-proof__name">{text(pin.label)}</span>
                {pin.href ? <ArrowRight className="ps-proof__go" size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
              </>
            );
            const hover = { onPointerEnter: () => setHot(pin.n), onPointerLeave: () => setHot(null), onFocus: () => setHot(pin.n), onBlur: () => setHot(null) };
            return (
              <li key={pin.n} className="ps-proof__item" data-side={pin.side} style={style}>
                {pin.href ? (
                  <Link href={pin.href} className="ps-proof__link" {...hover}>
                  <span aria-hidden="true" className="ps-proof__hit" data-for-pin={pin.n} />
                  {body}
                </Link>
                ) : (
                  <span className="ps-proof__link" {...hover}>{body}</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </PrintStage>
  );
}
