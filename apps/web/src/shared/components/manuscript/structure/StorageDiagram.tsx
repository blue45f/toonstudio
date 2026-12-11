import type { CSSProperties } from "react";
import { useId } from "react";

import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import { PrintDefs } from "@/shared/components/manuscript/core/PrintDefs";
import { plateVar } from "@/shared/components/manuscript/core/print-plates";
import { printGrain, printTone } from "@/shared/components/manuscript/core/print-tone";
import type { Bi, PlateId } from "@/shared/components/manuscript/core/print-types";
import { PrintStage } from "@/shared/components/manuscript/core/PrintStage";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import "./structure.css";

export interface StorageDiagramProps {
  readonly signedIn: boolean;
  /** 칸마다 담기는 것(로그인했을 때 기준). 로그인 전에는 계정 몫도 이 브라우저에 있다. */
  readonly holds?: { readonly browser: readonly Bi[]; readonly account: readonly Bi[] };
  /** sm = 칸 이름만(머리 설명 자리), md = 담기는 것까지. 기본 md. */
  readonly size?: "sm" | "md";
  /** 계정 칸 판. 생략하면 지금 화면 구역의 판. */
  readonly plate?: PlateId;
}

const WORDS = {
  figure: { ko: "저장 위치", en: "Where it's saved" },
  browser: { ko: "이 브라우저", en: "This browser" },
  account: { ko: "계정", en: "Account" },
  device: { ko: "다른 기기", en: "Other devices" },
  signedIn: { ko: "로그인됨", en: "Signed in" },
  signedOut: { ko: "로그인 안 됨", en: "Signed out" },
} as const satisfies Record<string, Bi>;

const VIEW = [600, 150] as const;
const CELL = { w: 132, h: 104, y: 22 } as const;
const XS = [26, 234, 442] as const;
const ARROWS = [
  `M${XS[0] + CELL.w + 12} ${CELL.y + CELL.h / 2}H${XS[1] - 12}`,
  `M${XS[1] + CELL.w + 12} ${CELL.y + CELL.h / 2}H${XS[2] - 12}`,
] as const;
const HEADS = ARROWS.map((_, i) => {
  const x = XS[i + 1]! - 12;
  const y = CELL.y + CELL.h / 2;
  return `M${x - 9} ${y - 8}L${x} ${y}L${x - 9} ${y + 8}`;
});

/** 브라우저 창: 위 띠 + 점 셋 + 글줄. 서재 전부가 여기 있을 때(로그인 전)는 화면에 판 망점. */
function BrowserGlyph({ x, defs, holdsAll }: { x: number; defs: string; holdsAll: boolean }) {
  const { y, w, h } = CELL;
  return (
    <g className="pm-set" style={{ "--at": "0ms" } as CSSProperties}>
      <rect x={x} y={y} width={w} height={h} rx={9} fill="var(--print-paper)" />
      <rect x={x} y={y + 22} width={w} height={h - 22} rx={0} fill={holdsAll ? printTone(defs, "plate", 3) : printTone(defs, "ink", 1)} />
      <rect x={x} y={y} width={w} height={h} rx={9} fill="none" stroke="var(--print-ink)" strokeWidth={2.6} />
      <path d={`M${x} ${y + 22}H${x + w}`} stroke="var(--print-ink)" strokeWidth={1.6} />
      {[0, 1, 2].map((i) => <circle key={i} cx={x + 13 + i * 11} cy={y + 11} r={3} fill="var(--print-ink)" />)}
      {[0, 1, 2].map((i) => (
        <rect key={i} x={x + 14} y={y + 38 + i * 18} width={w - 28 - (i % 2) * 30} height={7} rx={3.5} fill="var(--print-ink)" opacity={0.55} />
      ))}
    </g>
  );
}

/** 계정: 서랍 셋 달린 보관함. 로그인하면 판이 켜지고, 아니면 빈 종이에 점선. */
function AccountGlyph({ x, lit, plate }: { x: number; lit: boolean; plate: PlateId }) {
  const { y, w, h } = CELL;
  const drawerH = (h - 16) / 3;
  return (
    <g className="pm-set" style={{ "--at": "220ms" } as CSSProperties} data-lit={lit ? "" : undefined}>
      <rect x={x} y={y} width={w} height={h} rx={6} fill={lit ? plateVar(plate) : "var(--print-paper)"} />
      <rect x={x} y={y} width={w} height={h} rx={6} fill="none" stroke="var(--print-ink)" strokeWidth={lit ? 2.6 : 1.6} strokeDasharray={lit ? undefined : "6 5"} />
      {[0, 1, 2].map((i) => {
        const top = y + 8 + i * drawerH;
        return (
          <g key={i}>
            <rect x={x + 10} y={top + 3} width={w - 20} height={drawerH - 6} rx={3} fill="var(--print-paper)" opacity={lit ? 1 : 0} />
            <rect x={x + 10} y={top + 3} width={w - 20} height={drawerH - 6} rx={3} fill="none" stroke="var(--print-ink)" strokeWidth={1.4} strokeDasharray={lit ? undefined : "4 4"} />
            <path d={`M${x + w / 2 - 12} ${top + drawerH / 2}h24`} stroke="var(--print-ink)" strokeWidth={2.4} strokeLinecap="round" />
          </g>
        );
      })}
    </g>
  );
}

/** 다른 기기: 세운 태블릿 하나 + 앞의 휴대전화 하나. 동기화되면 화면에 판 망점. */
function DeviceGlyph({ x, lit, defs }: { x: number; lit: boolean; defs: string }) {
  const { y, w, h } = CELL;
  const tab = { x: x + 8, y: y + 2, w: w * 0.62, h: h - 4 };
  const phone = { x: x + w * 0.58, y: y + h * 0.34, w: w * 0.36, h: h * 0.66 };
  return (
    <g className="pm-set" style={{ "--at": "380ms" } as CSSProperties}>
      {[tab, phone].map((d) => (
        <g key={d.x}>
          <rect x={d.x} y={d.y} width={d.w} height={d.h} rx={8} fill="var(--print-paper)" />
          <rect x={d.x + 6} y={d.y + 8} width={d.w - 12} height={d.h - 18} fill={lit ? printTone(defs, "plate", 2) : printTone(defs, "ink", 1)} />
          <rect x={d.x} y={d.y} width={d.w} height={d.h} rx={8} fill="none" stroke="var(--print-ink)" strokeWidth={2.2} strokeDasharray={lit ? undefined : "6 5"} />
          <circle cx={d.x + d.w / 2} cy={d.y + d.h - 5} r={1.8} fill="var(--print-ink)" />
        </g>
      ))}
    </g>
  );
}

/**
 * 저장 위치 도식 — 이 브라우저 → 계정 → 다른 기기. 판은 서재가 지금 있는 칸에 켜진다:
 * 로그인하면 계정 칸(실선 화살표), 로그인 전에는 이 브라우저 화면(망점).
 * 판 켜짐만으로 말하지 않게 "로그인됨/로그인 안 됨" 이름표를 계정 칸 아래에 함께 단다(1.4.1).
 * 경고 문장은 이 부품이 아니라 곁의 한 줄로 남긴다.
 */
export function StorageDiagram({ signedIn, holds, size = "md", plate: plateProp }: StorageDiagramProps) {
  const { text } = usePrintCopy();
  const routePlate = useRoutePlate();
  const plate = plateProp ?? routePlate;
  const defs = `sd${useId().replace(/:/g, "")}`;
  const browserHolds = holds ? (signedIn ? holds.browser : [...holds.account, ...holds.browser]) : [];
  const columns = [
    { key: "browser", name: WORDS.browser, items: browserHolds, pending: false },
    { key: "account", name: WORDS.account, items: holds?.account ?? [], pending: !signedIn },
    { key: "device", name: WORDS.device, items: [] as readonly Bi[], pending: !signedIn },
  ] as const;
  return (
    <PrintStage as="figure" reveal="view" plate={plate} hideReplay className="ps-store" aria-label={text(WORDS.figure)}>
      <div className="ps-store__inner" data-size={size}>
        <div className="ms-art">
          <svg viewBox={`0 0 ${VIEW[0]} ${VIEW[1]}`} aria-hidden="true">
            <PrintDefs id={defs} plate={plate} sketch={false} />
            <rect width={VIEW[0]} height={VIEW[1]} fill={printGrain(defs)} />
            <BrowserGlyph x={XS[0]} defs={defs} holdsAll={!signedIn} />
            <AccountGlyph x={XS[1]} lit={signedIn} plate={plate} />
            <DeviceGlyph x={XS[2]} lit={signedIn} defs={defs} />
            {ARROWS.map((d, i) => (
              <g key={d} data-solid={signedIn ? "" : undefined}>
                {signedIn ? (
                  <InkStroke d={d} weight="bold" layer="ink" at={160 + i * 180} dur={200} />
                ) : (
                  <path d={d} fill="none" stroke="var(--print-ink)" strokeWidth={2} strokeDasharray="6 6" strokeLinecap="round" />
                )}
                <path d={HEADS[i]} fill="none" stroke="var(--print-ink)" strokeWidth={signedIn ? 2.6 : 2} strokeLinecap="round" strokeLinejoin="round" />
              </g>
            ))}
          </svg>
        </div>
        <ul className="ps-store__cols">
          {columns.map((column) => (
            <li key={column.key} className="ps-store__col" data-pending={column.pending ? "" : undefined}>
              <span className="ps-store__name">{text(column.name)}</span>
              {column.key === "account" ? (
                <span className="ps-store__status" data-signed-in={signedIn ? "" : undefined}>
                  <i aria-hidden="true" style={{ "--ps-status": signedIn ? plateVar(plate) : "var(--print-paper)" } as CSSProperties} />
                  {text(signedIn ? WORDS.signedIn : WORDS.signedOut)}
                </span>
              ) : null}
              {size === "md" && column.items.length > 0 ? (
                <span className="ps-store__holds">{column.items.map((item) => text(item)).join("\u00A0· ")}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </PrintStage>
  );
}
