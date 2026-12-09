import { useId } from "react";

import type { SequenceDetail, SequenceStory } from "./direction-sequence-data";

function Figure({ x, y, color, reach = false, happy = false }: {
  x: number; y: number; color: string; reach?: boolean; happy?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="var(--direction-scene-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M-13 39 -17 72 M12 39 20 72" fill="none" />
      <path d="M-18 12 Q0 3 18 12 L15 48 -16 48Z" fill={color} />
      <path d={reach ? "M14 17 40 5 50 5" : "M15 17 23 39"} fill="none" />
      <path d="M-16 18 -25 37" fill="none" />
      <circle cy="-4" r="17" fill="var(--direction-scene-skin)" />
      <path d="M-17-8Q-11-30 10-20L18-7Q0-16-17-8" fill="var(--direction-scene-ink)" />
      <path d="M-6-3h1m9 0h1" />
      <path d={happy ? "M-5 5Q0 11 6 5" : "M-3 6h7"} fill="none" strokeWidth="2" />
    </g>
  );
}

/** 학습용 장면은 외부 작품을 사용하지 않고 기본 도형으로 직접 구성한다. */
export function SequenceScene({ story, step, label, sketch = false, detail = "wide" }: {
  story: SequenceStory; step: number; label: string; sketch?: boolean; detail?: SequenceDetail;
}) {
  const titleId = useId();
  const objectView = story === "station"
    ? (step === 0 ? "75 95 90 80" : step === 1 ? "139 51 90 80" : step === 2 ? "239 72 90 80" : "99 92 90 80")
    : story === "letter" ? "145 75 110 100" : "135 55 110 125";
  const view = detail === "face" ? "40 55 110 100" : detail === "object" ? objectView : "0 0 360 240";
  const ink = "var(--direction-scene-ink)";
  const night = story === "station";
  return (
    <svg viewBox={view} preserveAspectRatio="xMidYMid slice" role="img" aria-labelledby={titleId} className={`direction-seq-art${sketch ? " direction-seq-art--sketch" : ""}`} data-scene={`${story}-${step}-${detail}`}>
      <title id={titleId}>{label}</title>
      <rect width="360" height="240" fill={night ? "var(--direction-scene-night)" : story === "letter" ? "var(--direction-scene-library)" : "var(--direction-scene-sky)"} />
      {night ? <>
        <circle cx="295" cy="43" r="18" fill="var(--direction-scene-moon)" />
        {[35, 105, 181, 237, 326].map((x) => <circle key={x} cx={x} cy={25 + x % 39} r="2" fill="var(--direction-scene-star)" />)}
        <path d="M0 147V110H45V88H84V121H139V96H181V132H223V103H267V124H360V147Z" fill="var(--direction-scene-silhouette)" />
        <path d="M0 179H360V240H0Z" fill="var(--direction-scene-platform)" />
        <path d="M0 218H360M0 229H360" stroke={ink} strokeWidth="5" />
        <path d="M280 53V179M269 55H291" stroke="var(--direction-scene-lamp)" strokeWidth="5" />
        <path d="M280 55 235 179H325Z" fill="var(--direction-scene-moon)" opacity=".15" />
        <rect x="158" y="154" width="99" height="9" rx="3" fill="var(--direction-scene-bench)" />
        <path d="M169 162v18m76-18v18" stroke={ink} strokeWidth="5" />
        <Figure x={step === 3 ? 100 : 84 + step * 8} y={106} color="var(--direction-scene-warm-coat)" reach={step === 1} happy={step === 3} />
        {step >= 2 && <Figure x={step === 3 ? 220 : 242} y={109} color="var(--direction-scene-mint-coat)" reach happy />}
        <g transform={step === 0 ? "translate(112 129)" : step === 1 ? "translate(184 91) rotate(-24)" : step === 2 ? "translate(284 112)" : "translate(144 132)"}>
          <rect x="-14" y="-8" width="29" height="17" rx="2" fill="var(--direction-scene-ticket)" stroke={ink} strokeWidth="2" />
          <path d="M-8-3H7M-8 2H2" stroke="var(--direction-scene-pencil)" strokeWidth="2" />
        </g>
        {step === 1 && <path d="M153 99q-20-14-31 0m43 21q-24-9-37 6" fill="none" stroke="var(--direction-scene-wind)" strokeWidth="2" />}
      </> : story === "letter" ? <>
        <path d="M0 178H360V240H0Z" fill="var(--direction-scene-floor)" />
        {[20, 100, 180].map((x) => <g key={x}>
          <rect x={x} y="20" width="65" height="137" fill="var(--direction-scene-shelf)" stroke={ink} strokeWidth="3" />
          {[33, 80, 125].map((y) => <g key={y}><path d={`M${x + 4} ${y + 25}h57`} stroke="var(--direction-scene-floor)" strokeWidth="4" />{[8, 24, 39, 52].map((offset) => <rect key={offset} x={x + offset} y={y} width="9" height="23" fill={offset % 3 ? "var(--direction-scene-book)" : "var(--direction-scene-warm-coat)"} />)}</g>)}
        </g>)}
        <rect x="284" y="20" width="57" height="158" fill="var(--direction-scene-door)" stroke={ink} strokeWidth="3" />
        <Figure x={84} y={119} color="var(--direction-scene-rose-coat)" happy={step >= 2} reach={step > 0} />
        <path d="M142 162h121v12H142Z" fill="var(--direction-scene-table)" stroke={ink} strokeWidth="3" />
        <path d="M152 174v38m99-38v38" stroke={ink} strokeWidth="5" />
        <path d="M160 146 187 135 214 146v13l-27-8-27 8Z" fill="var(--direction-scene-paper)" stroke={ink} strokeWidth="2" />
        {step >= 1 && <g transform={step > 1 ? "translate(186 108)" : "translate(197 135)"}>
          <rect x="-22" y="-15" width="44" height="31" rx="2" fill={step > 1 ? "var(--direction-scene-paper)" : "var(--direction-scene-envelope)"} stroke={ink} strokeWidth="2" />
          {step > 1 ? <path d="m0-10 3 7 8 1-6 5 2 7-7-4-7 4 2-7-6-5 8-1Z" fill="var(--direction-scene-star-ink)" /> : <path d="m-22-15 22 18 22-18" fill="none" stroke={ink} strokeWidth="2" />}
        </g>}
        {step === 3 && <Figure x={310} y={108} color="var(--direction-scene-teal-coat)" happy />}
      </> : <>
        <circle cx="285" cy="40" r="24" fill="var(--direction-scene-sun)" />
        <path d="M0 117q70-70 147-10 81-71 213 11v122H0Z" fill="var(--direction-scene-hill)" />
        <path d="M0 180q140-50 360 0v60H0Z" fill="var(--direction-scene-grass)" />
        <path d="M145 155h71l-10 61h-51Z" fill="var(--direction-scene-pot)" stroke={ink} strokeWidth="3" />
        <ellipse cx="181" cy="156" rx="36" ry="11" fill="var(--direction-scene-soil)" stroke={ink} strokeWidth="3" />
        {step >= 2 && <g stroke="var(--direction-scene-stem)" strokeWidth="4" fill="var(--direction-scene-leaf)">
          <path d={step === 2 ? "M181 158V120" : "M181 158V88"} />
          <path d="M181 144q-29 3-29-23 28-1 29 23m0-8q27 1 27-23-28 2-27 23" />
        </g>}
        {step === 3 && <g transform="translate(181 86)">{[0, 60, 120, 180, 240, 300].map((a) => <ellipse key={a} cy="-14" rx="10" ry="16" transform={`rotate(${a})`} fill="var(--direction-scene-petal)" stroke="var(--direction-scene-petal-line)" strokeWidth="1" />)}<circle r="10" fill="var(--direction-scene-flower-core)" /></g>}
        <Figure x={84} y={112} color="var(--direction-scene-gold-coat)" reach={step === 1} happy={step === 3} />
        {step === 1 && <g><path d="m128 110 24 2-3 24-27-3Z" fill="var(--direction-scene-can)" stroke={ink} strokeWidth="2" /><path d="m150 116 20 12-4 6-17-7" fill="var(--direction-scene-can)" stroke={ink} strokeWidth="2" /><path d="m169 137 6 8m3-8 6 7m-15 5 5 8" stroke="var(--direction-scene-water)" strokeWidth="3" /></g>}
        {step === 3 && <Figure x={284} y={119} color="var(--direction-scene-blue-coat)" happy />}
      </>}
      <path d="M8 8h344v224H8Z" fill="none" stroke={sketch ? "var(--direction-scene-sketch-ink)" : ink} strokeWidth="2" opacity=".3" />
    </svg>
  );
}
