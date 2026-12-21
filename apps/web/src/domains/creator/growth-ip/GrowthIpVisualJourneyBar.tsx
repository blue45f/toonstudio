import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import type { GrowthSectionId } from "./growth-ip-labels";
import { bi } from "./growth-ip-shared";

export interface GrowthIpVisualJourneyBarProps {
  readonly activeSection: GrowthSectionId;
  readonly counts: Readonly<Partial<Record<GrowthSectionId, number>>>;
  readonly guideSpeaking: boolean;
  readonly pulseKey: number;
  readonly onSelectSection: (id: GrowthSectionId) => void;
}

const CLUSTERS: readonly {
  readonly id: GrowthSectionId;
  readonly members: readonly GrowthSectionId[];
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "age", members: ["age"], labelKo: "1 · 연령 보호", labelEn: "1 · Age Safety" },
  { id: "support", members: ["support", "assistants"], labelKo: "2 · 발굴·어시스트", labelEn: "2 · Support & Crew" },
  { id: "story", members: ["story", "voice"], labelKo: "3 · 각색·음성", labelEn: "3 · Story & Voice" },
  { id: "rights", members: ["rights", "share"], labelKo: "4 · 판권·확산", labelEn: "4 · IP & Share" },
  { id: "environment", members: ["environment", "education"], labelKo: "5 · 환경·교육", labelEn: "5 · Env & Learn" },
];

export function GrowthIpVisualJourneyBar({
  activeSection,
  counts,
  guideSpeaking,
  pulseKey,
  onSelectSection,
}: GrowthIpVisualJourneyBarProps) {
  const totalRecords = Object.values(counts).reduce<number>((sum, n) => sum + (n ?? 0), 0);

  return (
    <div
      data-testid="growth-ip-visual-journey-bar"
      className="mt-4 rounded-xl border border-line bg-panel/65 p-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-fg">
          {bi("5축 IP 밸류체인 파이프라인", "5-stage IP value-chain map")}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-fg-2">
            {bi(`누적 기록 ${totalRecords}건`, `${totalRecords} saved records`)}
          </span>
          <AudioSpectrumMeter
            active={guideSpeaking}
            pulseKey={pulseKey}
            bpm={108}
            bars={6}
            mode="speech"
            size="compact"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {CLUSTERS.map((cluster, idx) => {
          const isCurrent = cluster.members.includes(activeSection);
          const clusterCount = cluster.members.reduce<number>(
            (sum, member) => sum + (counts[member] ?? 0),
            0,
          );
          return (
            <button
              key={cluster.id}
              type="button"
              onClick={() => onSelectSection(cluster.id)}
              className={
                isCurrent
                  ? "flex min-h-11 items-center justify-between gap-1.5 rounded-lg border border-accent bg-accent-soft px-2.5 py-1.5 text-left text-xs font-bold text-fg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                  : "flex min-h-11 items-center justify-between gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
              }
            >
              <span className="truncate">{bi(cluster.labelKo, cluster.labelEn)}</span>
              <span className="shrink-0 rounded-full bg-panel px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-fg-2">
                {clusterCount > 0 ? clusterCount : `0${idx + 1}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
