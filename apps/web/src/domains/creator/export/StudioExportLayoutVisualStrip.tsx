import type { ReactElement } from "react";

export function StudioExportLayoutVisualStrip({
  exportFormat,
  exportPresetId,
  pageCount,
}: {
  readonly exportFormat: string;
  readonly exportPresetId: string | null;
  readonly pageCount: number;
}): ReactElement {
  const cards = [
    {
      id: "scroll-916",
      title: "9:16 모바일 스크롤",
      detail: exportPresetId ? "플랫폼 규격 분할" : "세로 컷 뷰포트 맞춤",
      svg: (
        <svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true">
          <rect x="6" y="2" width="24" height="40" rx="4" fill="var(--color-panel)" stroke="var(--color-accent)" strokeWidth="1.4" />
          <rect x="10" y="7" width="16" height="11" rx="2" fill="var(--color-accent-soft)" />
          <line x1="8" y1="22" x2="28" y2="22" stroke="var(--color-warn)" strokeWidth="1.3" strokeDasharray="3 2" />
          <rect x="10" y="25" width="16" height="12" rx="2" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="0.9" />
        </svg>
      ),
    },
    {
      id: "smart-slice",
      title: "말풍선 회피 분할",
      detail: "대사·얼굴 자름 방지",
      svg: (
        <svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true">
          <rect x="4" y="4" width="28" height="36" rx="3" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
          <ellipse cx="18" cy="14" rx="8" ry="5" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.2" />
          <path d="M4 25 H32" stroke="var(--color-good)" strokeWidth="1.6" />
          <rect x="8" y="28" width="20" height="8" rx="1.5" fill="var(--color-raised)" />
        </svg>
      ),
    },
    {
      id: "layer-pack",
      title: `${pageCount}p / ${exportFormat.toUpperCase()}`,
      detail: "레이어·투명도 보존",
      svg: (
        <svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true">
          <rect x="6" y="22" width="24" height="14" rx="2.5" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.1" />
          <rect x="6" y="14" width="24" height="14" rx="2.5" fill="var(--color-panel)" stroke="var(--color-fg-3)" strokeWidth="1.1" />
          <rect x="6" y="6" width="24" height="14" rx="2.5" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.3" />
        </svg>
      ),
    },
  ];

  return (
    <div
      data-testid="export-layout-visual-strip"
      className="grid grid-cols-3 gap-1.5 rounded-xl border border-line/70 bg-panel/50 p-2"
    >
      {cards.map((card) => (
        <div
          key={card.id}
          className="flex flex-col items-center gap-1 rounded-lg border border-line/60 bg-card px-1.5 py-2 text-center [word-break:keep-all]"
        >
          {card.svg}
          <span className="text-[11px] font-semibold leading-tight text-fg tabular-nums">{card.title}</span>
          <span className="text-[10px] leading-tight text-fg-3">{card.detail}</span>
        </div>
      ))}
    </div>
  );
}
