import type { ReactElement } from "react";

export function StudioStyleDnaVisualDiagram({
  version,
  driftScore01,
  toneScore01,
  edgeSharpness01,
  allRegionsCompliant,
}: {
  readonly version: number;
  readonly driftScore01: number;
  readonly toneScore01: number;
  readonly edgeSharpness01: number;
  readonly allRegionsCompliant: boolean;
}): ReactElement {
  const driftPct = Math.round(Math.max(0, Math.min(1, driftScore01)) * 100);
  const tonePct = Math.round(Math.max(0, Math.min(1, toneScore01)) * 100);
  const edgePct = Math.round(Math.max(0, Math.min(1, edgeSharpness01)) * 100);
  const stabilityPct = Math.max(0, 100 - driftPct);

  const stages = [
    { id: "extract", title: "1. 화풍 추출", sub: `DNA v${version}` },
    { id: "stage3d", title: "2. 대본→3D", sub: "앵글·선화" },
    { id: "balloon", title: "3. 다국어 심의", sub: allRegionsCompliant ? "4권역 적합" : "주의 점검" },
    { id: "vault", title: "4. AES-GCM", sub: "로컬 봉인" },
  ] as const;

  return (
    <div
      data-testid="style-dna-visual-diagram"
      className="grid gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-[1.2fr_1fr] [word-break:keep-all]"
    >
      <svg
        viewBox="0 0 420 74"
        className="h-auto w-full"
        role="img"
        aria-label={`화풍 DNA v${version} 파이프라인 단계별 상태`}
      >
        {stages.map((st, idx) => {
          const x = 4 + idx * 104;
          const warn = idx === 2 && !allRegionsCompliant;
          return (
            <g key={st.id}>
              {idx < stages.length - 1 ? (
                <line x1={x + 94} y1="37" x2={x + 104} y2="37" stroke="var(--color-line-strong)" strokeWidth="1.6" />
              ) : null}
              <rect
                x={x}
                y="8"
                width="94"
                height="58"
                rx="9"
                fill={warn ? "var(--color-bad)" : "var(--color-panel)"}
                fillOpacity={warn ? 0.14 : undefined}
                stroke={warn ? "var(--color-bad)" : "var(--color-accent)"}
                strokeWidth="1.2"
              />
              <text x={x + 47} y="30" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-fg)">
                {st.title}
              </text>
              <text x={x + 47} y="49" textAnchor="middle" fontSize="9.5" fill={warn ? "var(--color-bad)" : "var(--color-accent)"}>
                {st.sub}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="space-y-1.5 text-[11px]">
        {[
          { label: "화풍 일관도", pct: stabilityPct, tone: "bg-accent" },
          { label: "선화 선명도", pct: edgePct, tone: "bg-cool" },
          { label: "색조·명암 일치", pct: tonePct, tone: "bg-good" },
        ].map((bar) => (
          <div key={bar.label} className="space-y-0.5">
            <div className="flex justify-between font-medium text-fg-2">
              <span>{bar.label}</span>
              <span className="font-mono tabular-nums text-fg">{bar.pct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-raised">
              <div className={`h-full rounded-full ${bar.tone}`} style={{ width: `${bar.pct}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
