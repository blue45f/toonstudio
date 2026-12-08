import type { ReactElement } from "react";

export function StudioBrushFilterVisualStrip({
  locale,
}: {
  readonly locale: "ko" | "en";
}): ReactElement {
  const items = [
    {
      id: "bezier-nib",
      title: locale === "ko" ? "필압 곡선 · 손떨림 보정" : "Pressure & Stabilizer",
      caption: locale === "ko" ? "3차 베지어 예측 보간" : "Cubic Bezier Fitting",
      svg: (
        <svg viewBox="0 0 120 46" className="h-11 w-full" aria-hidden="true">
          <path d="M 8 34 Q 36 8, 62 24 T 112 14" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.2" strokeDasharray="3 2" />
          <path d="M 8 34 C 28 12, 52 28, 72 22 C 92 16, 102 18, 112 14" fill="none" stroke="var(--color-accent)" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="8" cy="34" r="3" fill="var(--color-accent)" />
          <circle cx="112" cy="14" r="2.2" fill="var(--color-fg)" />
        </svg>
      ),
    },
    {
      id: "km7-spectral",
      title: locale === "ko" ? "7밴드 분광 안료 혼색" : "7-Band KM Spectral Mix",
      caption: locale === "ko" ? "탁색 없는 Kubelka-Munk" : "Clean Subtractive Pigment",
      svg: (
        <svg viewBox="0 0 120 46" className="h-11 w-full" aria-hidden="true">
          <circle cx="42" cy="23" r="14" fill="var(--color-cool)" opacity="0.65" />
          <circle cx="78" cy="23" r="14" fill="var(--color-warn)" opacity="0.65" />
          <ellipse cx="60" cy="23" rx="9" ry="12" fill="var(--color-accent)" opacity="0.9" />
        </svg>
      ),
    },
    {
      id: "halftone-worker",
      title: locale === "ko" ? "망점·스마트 필터 Worker" : "Halftone & Smart Filter",
      caption: locale === "ko" ? "원본 비파괴 · 16ms 미만" : "Non-destructive Worker FX",
      svg: (
        <svg viewBox="0 0 120 46" className="h-11 w-full" aria-hidden="true">
          {[18, 34, 50, 66, 82, 98].map((x, i) => (
            <g key={x}>
              <circle cx={x} cy="15" r={2 + (i % 3)} fill="var(--color-fg-2)" opacity="0.7" />
              <circle cx={x + 6} cy="30" r={1.8 + ((i + 1) % 3)} fill="var(--color-accent)" opacity="0.75" />
            </g>
          ))}
        </svg>
      ),
    },
  ];

  return (
    <div
      data-testid="brush-filter-visual-strip"
      className="mt-4 grid gap-3 sm:grid-cols-3"
    >
      {items.map((item) => (
        <div
          key={item.id}
          className="flex flex-col gap-1.5 rounded-2xl border border-line bg-card p-3"
        >
          {item.svg}
          <p className="text-xs font-bold text-fg">{item.title}</p>
          <p className="text-[11px] text-fg-3">{item.caption}</p>
        </div>
      ))}
    </div>
  );
}
