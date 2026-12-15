const INK = "currentColor";
const PAPER = "var(--color-panel)";
const CANVAS = "var(--color-canvas)";
const RAISED = "var(--color-raised)";
const ACCENT = "var(--color-accent)";
const ACCENT_SOFT = "var(--color-accent-soft)";

function clamp(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.min(max, Math.max(min, safe));
}

function n(value: number): string {
  const rounded = Math.round(clamp(value, -9999, 9999) * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function headPath(cx: number, cy: number, w: number, h: number, cheek: number, chin: number): string {
  const top = cy - h;
  const chinY = cy + h * (0.3 + 0.6 * chin);
  const chinW = w * clamp(0.5 - (chin - 1) * 1.1, 0.3, 0.72);
  const jawW = w * (0.92 + (cheek - 0.35) * 0.4);
  return [
    `M${n(cx)} ${n(top)}`,
    `C${n(cx + w * 0.56)} ${n(top)} ${n(cx + w)} ${n(cy - h * 0.55)} ${n(cx + w)} ${n(cy - h * 0.08)}`,
    `C${n(cx + jawW)} ${n(cy + h * 0.5)} ${n(cx + chinW)} ${n(chinY)} ${n(cx)} ${n(chinY)}`,
    `C${n(cx - chinW)} ${n(chinY)} ${n(cx - jawW)} ${n(cy + h * 0.5)} ${n(cx - w)} ${n(cy - h * 0.08)}`,
    `C${n(cx - w)} ${n(cy - h * 0.55)} ${n(cx - w * 0.56)} ${n(top)} ${n(cx)} ${n(top)}`,
    "Z",
  ].join(" ");
}

/** 캐릭터 표정 슬롯 4:5 SVG 미리보기 아트. */
export function ExpressionArt({
  weights,
  selected,
  idBase = "exp",
}: {
  readonly weights: Readonly<Record<string, number>>;
  readonly selected: boolean;
  readonly idBase?: string;
}) {
  const w = (name: string) => clamp(weights[name] ?? 0, 0, 1);
  const happy = w("happy");
  const angry = w("angry");
  const sad = w("sad");
  const relaxed = w("relaxed");
  const surprised = w("surprised");
  const blink = w("blink");
  const aa = w("aa");
  const ih = w("ih");
  const ou = w("ou");
  const ee = w("ee");
  const oh = w("oh");
  const lookX = (w("lookLeft") - w("lookRight")) * 2.6;
  const lookY = (w("lookDown") - w("lookUp")) * 2.2;
  const cx = 40;
  const eyeY = 47;
  const eyeGap = 9.5;
  const eyeOpen = clamp(1 + 0.55 * surprised - 0.55 * relaxed - 0.35 * happy, 0.15, 1.6);
  const ink = selected ? ACCENT : INK;

  const renderEye = (side: -1 | 1) => {
    const closed = Math.max(blink, side === 1 ? w("blinkLeft") : w("blinkRight"));
    const ex = cx + side * eyeGap;
    const rx = 5.2 * (1 + 0.15 * surprised);
    const ry = 4.4 * eyeOpen * (1 - closed);
    if (ry < 1.1) {
      const curl = happy > 0.4 ? -3.2 : 1.6;
      return <path key={`eye-${side}`} d={`M${n(ex - rx)} ${eyeY} Q${n(ex)} ${n(eyeY + curl)} ${n(ex + rx)} ${eyeY}`} fill="none" stroke={ink} strokeLinecap="round" strokeWidth={1.8} />;
    }
    const pupil = 2.3 + 0.6 * surprised;
    return (
      <g key={`eye-${side}`}>
        <ellipse cx={ex} cy={eyeY} fill={CANVAS} rx={rx} ry={ry} stroke={INK} strokeOpacity={0.65} strokeWidth={0.9} />
        <circle cx={clamp(ex + lookX, ex - rx * 0.5, ex + rx * 0.5)} cy={clamp(eyeY + lookY, eyeY - ry * 0.5, eyeY + ry * 0.5)} fill={INK} r={Math.min(pupil, ry * 0.85)} />
        <circle cx={clamp(ex + lookX, ex - rx * 0.5, ex + rx * 0.5) - 0.9} cy={clamp(eyeY + lookY, eyeY - ry * 0.5, eyeY + ry * 0.5) - 0.9} fill={PAPER} r={0.8} />
        <path d={`M${n(ex - rx)} ${eyeY} Q${n(ex)} ${n(eyeY - ry * 1.25)} ${n(ex + rx)} ${eyeY}`} fill="none" stroke={ink} strokeLinecap="round" strokeWidth={1.4} />
      </g>
    );
  };

  const renderBrow = (side: -1 | 1) => {
    const inner = cx + side * 3.5;
    const outer = cx + side * 14;
    const baseY = eyeY - 9 - 3 * surprised + 1 * relaxed;
    const innerY = baseY + 3.5 * angry - 3 * sad;
    const outerY = baseY - 1 * angry + 1.6 * sad;
    const controlY = Math.min(innerY, outerY) - 1.5 + 1.2 * angry;
    return (
      <path
        key={`brow-${side}`}
        d={`M${n(inner)} ${n(innerY)} Q${n(cx + side * 8.5)} ${n(controlY)} ${n(outer)} ${n(outerY)}`}
        fill="none"
        stroke={ink}
        strokeLinecap="round"
        strokeWidth={2}
      />
    );
  };

  const mouthY = 65;
  const halfWidth = clamp(7 + 5 * happy + 3.5 * ee + 3 * ih - 3 * ou - 1.5 * oh, 3, 14);
  const lift = 4.5 * happy - 3.5 * sad - 2 * angry;
  const openHeight = clamp(11 * aa + 5 * ih + 8 * oh + 6 * ou + 3 * ee + 7 * surprised, 0, 14);
  const mouth = openHeight > 1.4 ? (
    <ellipse cx={cx} cy={mouthY + openHeight * 0.3} fill={INK} fillOpacity={0.88} rx={Math.max(halfWidth * 0.6, 2.4)} ry={openHeight / 2} stroke={ink} strokeWidth={1.2} />
  ) : (
    <path
      d={`M${n(cx - halfWidth)} ${n(mouthY - lift)} Q${cx} ${n(mouthY + lift * 0.9 + 1)} ${n(cx + halfWidth)} ${n(mouthY - lift)}`}
      fill="none"
      stroke={ink}
      strokeLinecap="round"
      strokeWidth={2}
    />
  );

  const fillId = `${idBase}-exp-skin`;
  return (
    <>
      <defs>
        <radialGradient id={fillId} cx="46%" cy="38%" r="64%">
          <stop offset="0%" stopColor={CANVAS} />
          <stop offset="72%" stopColor={RAISED} />
          <stop offset="100%" stopColor={ACCENT_SOFT} />
        </radialGradient>
      </defs>
      <path d={headPath(cx, 50, 23, 26, 0.45, 1)} fill={`url(#${fillId})`} stroke={INK} strokeOpacity={0.78} strokeWidth={1.3} />
      <ellipse cx={cx - 12} cy={55.5} rx={3.8} ry={2} fill={ACCENT} opacity={0.16 + 0.14 * happy} />
      <ellipse cx={cx + 12} cy={55.5} rx={3.8} ry={2} fill={ACCENT} opacity={0.16 + 0.14 * happy} />
      {renderBrow(-1)}
      {renderBrow(1)}
      {renderEye(-1)}
      {renderEye(1)}
      {mouth}
      {sad > 0.6 ? <path d="M32.5 53 q-1.4 4 0 7" fill="none" stroke={INK} strokeLinecap="round" strokeOpacity={0.6} strokeWidth={1.1} /> : null}
    </>
  );
}
