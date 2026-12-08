import { AudioWaveform, Download, Globe2, Languages, Subtitles, Volume2 } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { PromoLocalePlan, PromoLocaleSummary } from "./promo-locale-batch";

const CORE_LOCALES = [
  { code: "ko", badge: "KO", labelKo: "한국어 원문", labelEn: "Korean" },
  { code: "en", badge: "EN", labelKo: "영어", labelEn: "English" },
  { code: "ja", badge: "JA", labelKo: "일본어", labelEn: "Japanese" },
  { code: "zh", badge: "ZH", labelKo: "중국어", labelEn: "Chinese" },
] as const;

export function PromoLocaleTextFitDiagram({ sourceCaptions, summaries, plans }: {
  readonly sourceCaptions: readonly string[];
  readonly summaries: Readonly<Record<string, PromoLocaleSummary>>;
  readonly plans: Readonly<Record<string, PromoLocalePlan>>;
}) {
  const bt = useBilingual("PromoLocaleBatch");
  const nonEmpty = sourceCaptions.filter((caption) => caption.trim().length > 0);
  const koFitCount = nonEmpty.filter((caption) => caption.trim().length <= 120).length;

  const rows = CORE_LOCALES.map((item) => {
    if (item.code === "ko") {
      const total = nonEmpty.length;
      const pct = total > 0 ? Math.round((koFitCount / total) * 100) : 0;
      return { ...item, pct, color: total > 0 ? "var(--color-accent)" : "var(--color-line)", note: total > 0 ? `${koFitCount}/${total}` : bt("자막 없음", "Empty") };
    }
    const plan = plans[item.code];
    if (plan) {
      const total = plan.summary.captioned;
      const overflow = plan.warnings.filter((warning) => warning.code === "overflow").length;
      const fit = Math.max(0, total - overflow);
      const pct = total > 0 ? Math.round((fit / total) * 100) : 0;
      return { ...item, pct, color: overflow > 0 ? "var(--color-warn)" : "var(--color-good)", note: total > 0 ? `${pct}% · ${fit}/${total}` : "0%" };
    }
    const summary = summaries[item.code];
    if (summary) {
      const pct = summary.captioned > 0 ? Math.round((summary.counts.approved / summary.captioned) * 100) : 0;
      return { ...item, pct, color: summary.ready ? "var(--color-good)" : "var(--color-cool)", note: `${bt("승인", "Approved")} ${pct}%` };
    }
    return { ...item, pct: 0, color: "var(--color-line)", note: bt("대기", "Pending") };
  });

  const pipelineSteps = [
    { icon: Globe2, label: bt("언어 선택", "Locales") },
    { icon: Languages, label: bt("대사 치환", "Swap") },
    { icon: Subtitles, label: "SRT·VTT" },
    { icon: Volume2, label: bt("음성 확인", "Voice") },
    { icon: Download, label: "ZIP" },
  ];

  return (
    <div className="my-3 space-y-2.5 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center gap-1.5" aria-label={bt("로케일 출력 파이프라인", "Locale export pipeline")}>
        {pipelineSteps.map(({ icon: Icon, label }) => (
          <span key={label} className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">
            <Icon size={13} className="shrink-0 text-accent" aria-hidden />
            {label}
          </span>
        ))}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-fg [word-break:keep-all]">{bt("4개 언어 말풍선 자막 적합률 (KO · EN · JA · ZH)", "4-locale caption fit meter (KO · EN · JA · ZH)")}</span>
          <span className="tabular-nums text-fg-3">{bt("컷", "Cuts")} {sourceCaptions.length}</span>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.code} className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-semibold text-fg"><span className="mr-1.5 font-mono text-accent">{row.badge}</span>{bt(row.labelKo, row.labelEn)}</span>
                <span className="tabular-nums text-fg-2">{row.note}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <div style={{ width: `${row.pct}%`, backgroundColor: row.color }} className="h-full rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PromoVoiceCadenceVisualizer({ totalSec, clips, speakersCount, overrunCount, overlapCount, activePreview }: {
  readonly totalSec: number;
  readonly clips: readonly { readonly id: string; readonly startSec: number; readonly durationSec: number }[];
  readonly speakersCount: number;
  readonly overrunCount: number;
  readonly overlapCount: number;
  readonly activePreview: string | null;
}) {
  const safeTotal = Math.max(1, totalSec);
  const tone = overrunCount > 0 || overlapCount > 0 ? "var(--color-bad)" : activePreview !== null ? "var(--color-good)" : "var(--color-accent)";

  return (
    <div className="my-2.5 rounded-xl border border-line bg-card p-3">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
          <AudioWaveform size={14} className="text-accent" aria-hidden />
          음성 파형 리듬 · 구간 배치
        </span>
        <span className="tabular-nums text-fg-2">화자 {speakersCount}명 · 클립 {clips.length}개 · {safeTotal.toFixed(1)}초</span>
      </div>
      <svg viewBox="0 0 420 44" className="h-11 w-full" role="img" aria-label="대사 클립 시간 배치와 음성 파형 리듬 막대">
        <line x1="8" y1="22" x2="412" y2="22" stroke="var(--color-line)" strokeWidth="1.2" />
        {clips.length === 0 ? (
          Array.from({ length: 18 }, (_, idx) => (
            <rect key={idx} x={14 + idx * 22} y={19} width="4" height="6" rx="2" fill="var(--color-line)" />
          ))
        ) : clips.map((clip, idx) => {
          const x = 8 + (clip.startSec / safeTotal) * 404;
          const width = Math.max(10, (clip.durationSec / safeTotal) * 404);
          const bars = Math.max(3, Math.min(8, Math.floor(width / 6)));
          return (
            <g key={clip.id}>
              <rect x={x} y={6} width={width} height={32} rx="4" fill={tone} fillOpacity={0.14} stroke={tone} strokeOpacity={0.55} strokeWidth="1" />
              {Array.from({ length: bars }, (_, b) => {
                const height = 8 + ((idx * 5 + b * 7) % 16);
                const bx = x + 3 + b * ((width - 6) / bars);
                return <rect key={b} x={bx} y={22 - height / 2} width="2.5" height={height} rx="1" fill={tone} fillOpacity={0.85} />;
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
