import { EngineeringSegmentBar } from "./EngineeringSegmentBar";
import { EngineeringStatusBadge } from "./EngineeringStoryUi";
import type { EngineeringStatus } from "./engineering-story-content";

const STATUS_TONES: Record<EngineeringStatus, string> = {
  live: "bg-good",
  configured: "bg-accent",
  experimental: "bg-warn",
  documented: "bg-line-strong",
  planned: "bg-cool",
  retired: "bg-bad",
  "reference-only": "bg-line",
};

/** 상태 구성 띠. 배지를 누르면 그 상태만 남는다. */
export function EngineeringStatusBar({ statuses, counts, value, ...rest }: {
  readonly label: string;
  readonly statuses: readonly EngineeringStatus[];
  readonly counts: Partial<Record<EngineeringStatus, number>>;
  readonly value: "all" | EngineeringStatus;
  readonly onSelect: (next: "all" | EngineeringStatus) => void;
  readonly testIdPrefix?: string;
  readonly className?: string;
}) {
  return (
    <EngineeringSegmentBar
      {...rest}
      value={value}
      segments={statuses.map((status) => ({
        id: status,
        count: counts[status] ?? 0,
        tone: STATUS_TONES[status],
        label: <EngineeringStatusBadge status={status} className={value === status ? "ring-2 ring-current" : undefined} />,
      }))}
    />
  );
}
