import { useState } from "react";

import { CameraFigure } from "./direction/direction-camera-scene";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const FRAMING_TERMS = {
  headroom: "head",
  "dir-foot-room": "feet",
  "lead-room": "lead",
  "dir-looking-room": "lead",
  "dir-nose-room": "lead",
  "negative-space": "gap",
  "rule-of-thirds": "thirds",
  "dir-golden-ratio-intersections": "golden",
  "dir-framing": "frame",
  "dir-loose-framing": "frame",
} as const;

type Composition = typeof FRAMING_TERMS[keyof typeof FRAMING_TERMS];

function isFramingTerm(term: string): term is keyof typeof FRAMING_TERMS {
  return Object.hasOwn(FRAMING_TERMS, term);
}

/** 오른쪽으로 날아가는 새와 컷 경계 사이의 거리를 비교한다. */
function FlyingGull({ x }: { x: number }) {
  return (
    <g>
      <path d={`M${x + 46} 78H312m0 -6v12M${x + 46} 72v12`} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
      <g transform={`translate(${x} 82)`} stroke="var(--color-fg)" strokeWidth="2.5" strokeLinejoin="round">
        <path d="M-15 8Q-38 -28 -63 -34Q-31 -38 -10 -19L8 3Z" fill="var(--color-fg-2)" />
        <path d="M-50 4L-20 5L16 -6Q27 -17 34 -7L42 -4L32 0Q14 19 -20 13L-44 18L-36 11Z" fill="var(--color-panel)" />
        <path d="M14 6Q-7 25 -41 24L-72 16L-47 14Q-24 14 -6 -2" fill="var(--color-accent-soft)" />
        <path d="M-72 16L-48 14L-54 20Z" fill="var(--color-fg)" />
        <circle cx="28" cy="-7" r="1.7" fill="var(--color-fg)" stroke="none" />
      </g>
    </g>
  );
}

/** 카메라 실습과 같은 인물을 사용한다. 조절값은 이 예시에서만 쓰며 원고·학습 기록에 저장하지 않는다. */
function FrameSubjects({ kind, position }: { kind: Composition; position: number }) {
  if (kind === "lead") return <FlyingGull x={254 - position * 166} />;
  if (kind === "gap") {
    const halfGap = 38 + position * 68;
    return (
      <>
        <g transform={`translate(${160 - halfGap} 54) scale(.72)`}><CameraFigure x={0} y={0} /></g>
        <g transform={`translate(${160 + halfGap} 54) scale(.72)`}><CameraFigure x={0} y={0} accent /></g>
        <path d={`M${192 - halfGap} 94H${128 + halfGap}`} stroke="var(--color-accent)" strokeWidth="3" />
      </>
    );
  }
  if (kind === "thirds" || kind === "golden") {
    const ratio = kind === "thirds" ? 1 / 3 : (3 - Math.sqrt(5)) / 2;
    const x = 320 * ratio;
    const y = 180 * ratio;
    const center = 160 + (x - 160) * position;
    return (
      <>
        <g transform={`translate(${center} ${y}) scale(.89)`}><CameraFigure x={0} y={0} accent /></g>
        <path d={`M${x} 0V180M${320 - x} 0V180M0 ${y}H320M0 ${180 - y}H320`}
          stroke="var(--color-fg-2)" fill="none" strokeDasharray="4 4" />
        <circle cx={x} cy={y} r="7" fill="none" stroke="var(--color-accent)" strokeWidth="2" />
      </>
    );
  }
  if (kind === "frame") {
    const scale = 1.69 - position * 1.08;
    return <g transform={`translate(160 ${42 + scale * 29}) scale(${scale})`}><CameraFigure x={0} y={0} accent /></g>;
  }
  const head = kind === "head";
  const scale = head ? 1.12 : .68;
  const y = head ? 58 + 73 * position : 70 - 35 * position;
  const top = head ? 4 : y + scale * 151;
  const bottom = head ? y - scale * 42 : 176;
  return (
    <>
      <g transform={`translate(160 ${y}) scale(${scale})`}><CameraFigure x={0} y={0} accent /></g>
      <path d={`M215 ${top}V${bottom}M208 ${top}H222M208 ${bottom}H222`}
        fill="none" stroke="var(--color-accent)" strokeWidth="2.5" />
    </>
  );
}

export function GlossaryFramingStudy({ term }: { readonly term: string }) {
  const bt = useBilingual("GlossaryFramingStudy");
  const [value, setValue] = useState(50);
  if (!isFramingTerm(term)) return null;
  const kind = FRAMING_TERMS[term];
  const grid = kind === "thirds" || kind === "golden";
  const labels = {
    head: bt("머리 위 여백", "Space above the head"),
    feet: bt("발밑 여백", "Space below the feet"),
    lead: bt("진행 방향의 여백", "Space ahead"),
    gap: bt("두 인물 사이", "Space between figures"),
    thirds: bt("삼분할선과 인물", "Figure on a thirds grid"),
    golden: bt("황금 분할점과 인물", "Figure on a golden grid"),
    frame: bt("화면에 담는 범위", "Field of view"),
  };
  const left = grid ? bt("중앙", "Center") : bt("좁게", "Narrow");
  const right = grid ? bt("교차점", "Intersection") : bt("넓게", "Wide");
  const label = labels[kind];
  return (
    <figure className="learn-framing-study">
      <figcaption>
        <span>{left}</span><strong>{label}</strong><span>{right}</span>
      </figcaption>
      <svg viewBox="0 0 320 180" role="img" aria-label={`${label} · ${value}/100`} data-frame-value={value}>
        <rect width="320" height="180" fill="var(--color-raised)" />
        <path d="M0 120L24 112L62 117L94 108L127 121L215 122L247 111L283 116L320 101V180H0Z" fill="var(--color-accent-soft)" />
        <path d="M0 125H320M22 143H70M64 155H116M200 137H268M243 164H293" stroke="var(--color-fg-2)" opacity=".46" />
        <FrameSubjects kind={kind} position={value / 100} />
      </svg>
      <input type="range" min={0} max={100} value={value} aria-label={label}
        aria-valuetext={`${left} 0 – ${right} 100 · ${value}`}
        onChange={(event) => setValue(event.currentTarget.valueAsNumber)} />
    </figure>
  );
}
