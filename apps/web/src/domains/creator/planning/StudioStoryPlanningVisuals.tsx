import { BookOpen, Layers, MapPin, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import type { StudioLoreEntryKind } from "./studio-world-lore";

const SEED_BEATS = [
  { label: "도입", tone: "var(--color-cool)", x: 40, y: 46 },
  { label: "단서", tone: "var(--color-accent)", x: 135, y: 34 },
  { label: "선택", tone: "var(--color-warn)", x: 230, y: 20 },
  { label: "대가", tone: "var(--color-bad)", x: 325, y: 30 },
  { label: "다음 질문", tone: "var(--color-good)", x: 420, y: 14 },
] as const;

export function StorySeedFiveCutArcDiagram({ genre, tone, keywordCount, hasDraft }: {
  readonly genre: string; readonly tone: string; readonly keywordCount: number; readonly hasDraft: boolean;
}) {
  const ready = (genre.trim() ? 2 : 0) + (keywordCount > 0 ? 1 : 0) + (tone.trim() ? 1 : 0) + (hasDraft ? 1 : 0);
  return (
    <div className="mb-3 grid gap-3 rounded-xl border border-line bg-card/75 p-3 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <div className="overflow-hidden rounded-lg border border-line bg-panel">
        <img src="/brand/workflow-20260928/plan-640.webp" alt="이야기 씨앗을 5컷 골격으로 펼치는 기획 이미지" loading="lazy" decoding="async" className="h-24 w-full object-cover" />
      </div>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-fg [word-break:keep-all]">5컷 이야기 흐름 · 도입 → 단서 → 선택 → 대가 → 다음 질문</span>
          <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">준비 {ready}/5</span>
        </div>
        <svg viewBox="0 0 460 70" className="h-16 w-full" role="img" aria-label="도입에서 단서, 선택, 대가, 다음 질문으로 이어지는 5컷 스토리 아크">
          <path d="M40 46 Q 135 28, 230 20 T 420 14" fill="none" stroke="var(--color-line)" strokeWidth="2.5" strokeDasharray="4 4" />
          <path d="M40 46 Q 135 28, 230 20 T 420 14" fill="none" stroke="var(--color-accent)" strokeOpacity={hasDraft ? 0.9 : 0.45} strokeWidth="2.5" />
          {SEED_BEATS.map((beat, idx) => {
            const active = idx < ready || hasDraft;
            return (
              <g key={beat.label}>
                <circle cx={beat.x} cy={beat.y} r={active ? 8 : 6} fill="var(--color-panel)" stroke={beat.tone} strokeWidth="2.2" />
                <circle cx={beat.x} cy={beat.y} r={active ? 3.5 : 2} fill={beat.tone} fillOpacity={active ? 0.95 : 0.4} />
                <text x={beat.x} y="65" textAnchor="middle" fill="var(--color-fg-2)" fontSize="12" fontWeight="600">{beat.label}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function WorldLoreVisualHeaderAndGraph({ characterCount, kindCounts, linkCount, totalEntries }: {
  readonly characterCount: number; readonly kindCounts: Readonly<Record<StudioLoreEntryKind, number>>; readonly linkCount: number; readonly totalEntries: number;
}) {
  const ruleCount = kindCounts.rule + kindCounts.faction + kindCounts.species + kindCounts.artifact;
  const hubs = [
    { label: "인물", count: characterCount, x: 56, y: 28, color: "var(--color-cool)" },
    { label: "장소", count: kindCounts.place, x: 162, y: 16, color: "var(--color-accent)" },
    { label: "사건", count: kindCounts.event, x: 268, y: 40, color: "var(--color-good)" },
    { label: "규칙", count: ruleCount, x: 364, y: 22, color: "var(--color-warn)" },
  ];
  return (
    <div className="my-3 grid gap-3 overflow-hidden rounded-xl border border-line bg-card p-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <div className="overflow-hidden rounded-lg border border-line bg-panel">
        <img src="/brand/atelier-editorial/story-world-gallery.webp" alt="세계관 인물, 장소, 사건, 규칙을 잇는 아카이브 갤러리" loading="lazy" decoding="async" className="h-28 w-full object-cover sm:h-full" />
      </div>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-fg [word-break:keep-all]">세계관 요소 연결도 · 인물 · 장소 · 사건 · 규칙</span>
          <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 tabular-nums text-fg-2">항목 {totalEntries} · 연결 {linkCount}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 tabular-nums text-fg-2"><Users size={14} className="shrink-0 text-cool" aria-hidden /> 인물 {characterCount}</span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 tabular-nums text-fg-2"><MapPin size={14} className="shrink-0 text-accent" aria-hidden /> 장소 {kindCounts.place}</span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 tabular-nums text-fg-2"><BookOpen size={14} className="shrink-0 text-good" aria-hidden /> 사건 {kindCounts.event}</span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 tabular-nums text-fg-2"><ShieldAlert size={14} className="shrink-0 text-warn" aria-hidden /> 규칙·세력 {ruleCount}</span>
        </div>
        <svg viewBox="0 0 420 56" className="h-14 w-full" role="img" aria-label="인물, 장소, 사건, 규칙 항목 관계 구조도">
          <line x1="56" y1="28" x2="162" y2="16" stroke="var(--color-line)" strokeWidth="2" />
          <line x1="162" y1="16" x2="268" y2="40" stroke="var(--color-accent)" strokeOpacity="0.65" strokeWidth="2" />
          <line x1="268" y1="40" x2="364" y2="22" stroke="var(--color-cool)" strokeOpacity="0.7" strokeWidth="2" />
          <line x1="56" y1="28" x2="268" y2="40" stroke="var(--color-good)" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="3 3" />
          {hubs.map((node) => (
            <g key={node.label}>
              <rect x={node.x - 36} y={node.y - 13} width="72" height="26" rx="13" fill="var(--color-panel)" stroke={node.color} strokeWidth="1.6" />
              <text x={node.x} y={node.y + 4} textAnchor="middle" fill="var(--color-fg)" fontSize="12" fontWeight="600">{node.label} {node.count}</text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function CharacterCoverageBarChartSvg({ episodes, rows, selectedCharacterId }: {
  readonly episodes: readonly { readonly episodeId: string; readonly episodeNumber: number; readonly hasAnyRecord: boolean }[];
  readonly rows: readonly { readonly characterId: string; readonly cells: readonly { readonly episodeId: string; readonly state: string; readonly cutCount: number }[] }[];
  readonly selectedCharacterId?: string | null;
}) {
  const shown = episodes.slice(0, 14);
  if (shown.length === 0) return null;
  const totals = shown.map((ep) => {
    let total = 0;
    let selected = 0;
    for (const row of rows) {
      const cell = row.cells.find((item) => item.episodeId === ep.episodeId);
      if (cell?.state === "present") {
        total += cell.cutCount;
        if (row.characterId === selectedCharacterId) selected += cell.cutCount;
      }
    }
    return { ep, total, selected };
  });
  const peak = Math.max(1, ...totals.map((item) => item.total));
  const step = 480 / Math.max(1, shown.length);
  const barWidth = Math.min(26, Math.max(10, step - 8));
  return (
    <div className="rounded-xl border border-line bg-card/65 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-fg [word-break:keep-all]">회차별 컷 등장 비중 그래프</span>
        <span className="flex flex-wrap items-center gap-3 text-fg-3">
          <span className="inline-flex items-center gap-1"><Layers size={12} className="text-accent" aria-hidden /> 선택 캐릭터</span>
          <span className="tabular-nums">최대 {peak}컷</span>
        </span>
      </div>
      <svg viewBox="0 0 500 98" className="h-24 w-full" role="img" aria-label="회차별 전체 컷과 선택 캐릭터 등장 비중 막대 차트">
        <line x1="10" y1="74" x2="490" y2="74" stroke="var(--color-line)" strokeWidth="1.2" />
        {totals.map(({ ep, total, selected }, index) => {
          const cx = 10 + step * index + step / 2;
          const x = cx - barWidth / 2;
          const totalH = ep.hasAnyRecord ? Math.max(total > 0 ? 4 : 2, Math.round((total / peak) * 58)) : 3;
          const selH = selected > 0 ? Math.max(3, Math.round((selected / peak) * 58)) : 0;
          return (
            <g key={ep.episodeId}>
              <rect x={x} y={74 - totalH} width={barWidth} height={totalH} rx="3" fill={ep.hasAnyRecord ? "var(--color-cool)" : "var(--color-line)"} fillOpacity={ep.hasAnyRecord ? 0.35 : 0.45} />
              {selH > 0 ? <rect x={x} y={74 - selH} width={barWidth} height={selH} rx="3" fill="var(--color-accent)" /> : null}
              <text x={cx} y="92" textAnchor="middle" fill="var(--color-fg-3)" fontSize="12">{ep.episodeNumber}화</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function LoreNameCollisionStatusVisual({ dictionaryCount, summary }: {
  readonly dictionaryCount: number;
  readonly summary: { readonly findingCount: number; readonly variantCount: number; readonly aliasMixCount: number; readonly unregisteredCount: number } | null;
}) {
  const hasFindings = Boolean(summary && summary.findingCount > 0);
  const total = Math.max(1, summary?.findingCount ?? 1);
  return (
    <div className="my-2.5 rounded-xl border border-line bg-card/80 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
          {hasFindings ? <ShieldAlert size={15} className="text-warn" aria-hidden /> : <ShieldCheck size={15} className="text-good" aria-hidden />}
          {summary === null ? "고유명사 충돌 검사 대기" : hasFindings ? `검출 ${summary.findingCount}건 · 표기 확인 필요` : "표기 충돌 없음 · 사전 일치"}
        </span>
        <span className="tabular-nums text-fg-3">기준 사전 {dictionaryCount}개</span>
      </div>
      {summary && summary.findingCount > 0 ? (
        <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-panel" aria-hidden="true">
          <span style={{ width: `${(summary.variantCount / total) * 100}%`, backgroundColor: "var(--color-bad)" }} />
          <span style={{ width: `${(summary.aliasMixCount / total) * 100}%`, backgroundColor: "var(--color-warn)" }} />
          <span style={{ width: `${(summary.unregisteredCount / total) * 100}%`, backgroundColor: "var(--color-cool)" }} />
        </div>
      ) : null}
    </div>
  );
}

export function EpisodePacingVisualStrip({ episodes, selectedEpisodeId, title }: {
  readonly episodes: readonly { readonly episodeId: string; readonly episodeNumber: number; readonly turningPoints: readonly string[]; readonly synopsis?: string }[];
  readonly selectedEpisodeId?: string | null;
  readonly title?: string;
}) {
  const shown = episodes.slice(0, 10);
  const maxPoints = Math.max(2, ...shown.map((ep) => ep.turningPoints.length));
  const step = shown.length > 1 ? 260 / (shown.length - 1) : 0;
  const pts = shown.map((ep, idx) => ({
    ep,
    x: shown.length === 1 ? 140 : 14 + idx * step,
    y: Math.round(42 - (ep.turningPoints.length / maxPoints) * 28),
  }));
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card/80 p-3">
      <img src="/images/atelier-mindmap-story-stage.webp" alt="마인드맵과 회차 흐름으로 이야기의 전개를 설계하는 보드" loading="lazy" decoding="async" className="h-14 w-24 shrink-0 rounded-lg object-cover outline-1 -outline-offset-1 outline-line" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-fg [word-break:keep-all]">{title || "회차별 호흡 · 전환점 리듬"}</span>
          <span className="tabular-nums text-fg-3">회차 {episodes.length}개</span>
        </div>
        <svg viewBox="0 0 288 56" className="h-12 w-full" role="img" aria-label="회차별 전환점 밀도와 호흡을 보여 주는 미니 아크 그래프">
          {pts.length > 1 ? <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2" points={pts.map((p) => `${p.x},${p.y}`).join(" ")} /> : null}
          {pts.map(({ ep, x, y }) => {
            const active = ep.episodeId === selectedEpisodeId;
            return (
              <g key={ep.episodeId}>
                <circle cx={x} cy={y} r={active ? 5 : 3.5} fill={active ? "var(--color-accent)" : ep.synopsis?.trim() ? "var(--color-good)" : "var(--color-panel)"} stroke="var(--color-accent)" strokeWidth="1.5" />
                <text x={x} y="53" textAnchor="middle" fill={active ? "var(--color-fg)" : "var(--color-fg-3)"} fontSize="12">{ep.episodeNumber}화</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
