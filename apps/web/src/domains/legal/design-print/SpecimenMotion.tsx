import type { CSSProperties, ReactNode } from "react";
import { useId } from "react";

import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import { PlateRegister } from "@/shared/components/manuscript/core/PlateRegister";
import { PrintDefs } from "@/shared/components/manuscript/core/PrintDefs";
import { PRINT_MOTION_VERBS } from "@/shared/components/manuscript/core/print-motion-tokens";
import { PrintStage } from "@/shared/components/manuscript/core/PrintStage";
import { printTone } from "@/shared/components/manuscript/core/print-tone";
import { PrintStamp } from "@/shared/components/manuscript/core/PrintStamp";
import { SfxGlyph } from "@/shared/components/manuscript/core/SfxGlyph";
import { SpeechBalloon } from "@/shared/components/manuscript/core/SpeechBalloon";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import { PART_TITLES } from "./specimen-data";

type Verb = (typeof PRINT_MOTION_VERBS)[number];

/** 칸마다 60ms 씩 늦게 — 열넷이 1,100ms 안에 다 끝난다. */
const at = (index: number) => index * 60;
const slot = (index: number, dur: number) => ({ "--at": `${at(index)}ms`, "--dur": `${dur}ms` }) as CSSProperties;

function Tile({ verb, children }: { readonly verb: Verb; readonly children: ReactNode }) {
  return (
    <li className="ps-verb">
      <div className="ps-verb__stage">{children}</div>
      <code className="ps-verb__name">{verb.replace("pm-", "")}</code>
    </li>
  );
}

function svgTile(defs: string, body: ReactNode) {
  return (
    <svg viewBox="0 0 96 72" aria-hidden="true">
      <PrintDefs id={defs} plate="blue" />
      {body}
    </svg>
  );
}

/** 움직임 동사 열넷을 한 무대에서 한 번 — "다시 그리기"로 다시 본다. */
export function SpecimenMotion() {
  const { text } = usePrintCopy();
  const defs = `pm${useId().replace(/:/g, "")}`;
  const tiles: Readonly<Record<Verb, ReactNode>> = {
    "pm-pencil": svgTile(`${defs}a`, <InkStroke d="M12 50C30 14 60 60 84 20" weight="line" layer="sketch" defsId={`${defs}a`} keepSketch at={at(0)} dur={260} />),
    "pm-draw": svgTile(`${defs}b`, <InkStroke d="M12 50C30 14 60 60 84 20" weight="bold" layer="ink" at={at(1)} dur={360} />),
    "pm-register": svgTile(`${defs}c`, (
      <PlateRegister rest="misregistered" at={at(2)} dur={280}>
        <rect x={18} y={14} width={60} height={44} fill={printTone(`${defs}c`, "plate", 4)} />
      </PlateRegister>
    )),
    "pm-bleed": svgTile(`${defs}d`, (
      <PlateRegister rest="registered" bleed={{ origin: [24, 52], r: 80 }} at={at(3)} dur={300}>
        <rect x={10} y={10} width={76} height={52} fill={printTone(`${defs}d`, "plate", 3)} />
      </PlateRegister>
    )),
    "pm-set": <span className="ps-chip-label pm-set" style={slot(4, 220)}>{text({ ko: "이름표", en: "Label" })}</span>,
    "pm-pop": <SpeechBalloon kind="say" tail={{ to: [24, 128] }} slot={{ at: at(5), dur: 200 }}>{text({ ko: "말", en: "Say" })}</SpeechBalloon>,
    "pm-sfx": <SfxGlyph glyph="tak" plate="blue" size={44} slot={{ at: at(6), dur: 180 }} decorative />,
    "pm-stamp": <PrintStamp kind="done" tone="plate" beat="stamp" slot={{ at: at(7), dur: 160 }} />,
    "pm-drop": <span className="ps-card-mini pm-drop" style={slot(8, 250)} />,
    "pm-fan": (
      <span className="ps-fan">
        {[-14, 0, 14].map((r, i) => (
          <span key={r} className="ps-card-mini pm-fan" style={{ ...slot(9, 300), transform: `rotate(${r}deg)`, "--fan-from-r": `${-r}deg`, "--fan-from-x": `${(1 - i) * 18}px` } as CSSProperties} />
        ))}
      </span>
    ),
    "pm-fall": <span className="ps-card-mini pm-fall" style={{ ...slot(10, 220), transform: "rotate(-12deg) translate(-6px, 8px)", "--fall-from-y": "-26px", "--fall-from-r": "12deg" } as CSSProperties} />,
    "pm-grow-x": svgTile(`${defs}e`, (
      <>
        <rect className="pm-grow-x" x={10} y={18} width={70} height={14} fill={printTone(`${defs}e`, "plate", 5)} style={slot(11, 220)} />
        <rect className="pm-grow-x" x={10} y={40} width={44} height={14} fill={printTone(`${defs}e`, "plate", 3)} style={slot(11, 220)} />
        <path d="M10 12V60" stroke="var(--print-ink)" strokeWidth={1.6} />
      </>
    )),
    "pm-cell": svgTile(`${defs}f`, (
      <>
        {[26, 40, 18, 48].map((h, i) => (
          <rect key={h} className="pm-cell" x={14 + i * 18} y={62 - h} width={12} height={h} fill={printTone(`${defs}f`, "plate", 4)} stroke="var(--print-ink)" strokeWidth={1.2} style={slot(12, 180)} />
        ))}
      </>
    )),
    "pm-place": svgTile(`${defs}g`, <rect className="pm-place" x={18} y={14} width={60} height={44} fill="var(--print-paper)" stroke="var(--print-ink)" strokeWidth={2.4} style={slot(13, 220)} />),
  };
  return (
    <PrintStage reveal="view" plate="blue" budget="hero" className="ps-motion" aria-label={text(PART_TITLES.motion)}>
      <h3 className="ps-card__title">{text(PART_TITLES.motion)}</h3>
      <ul className="ps-verbs">
        {PRINT_MOTION_VERBS.map((verb) => <Tile key={verb} verb={verb}>{tiles[verb]}</Tile>)}
      </ul>
    </PrintStage>
  );
}
