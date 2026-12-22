import {
  DRAWING_SUPPORT_STATUS_META,
  DRAWING_TOOL_PROFILES,
  countToolSupportStats,
  type DrawingSupportStatus,
  type DrawingToolId,
} from "./drawing-tool-comparison-data";

import { spokenName } from "@/shared/components/scene/spoken-name";
import { cx } from "@/shared/lib/cx";

const PARTS = [
  { status: "supported", tone: "bg-good" },
  { status: "partial", tone: "bg-warn" },
  { status: "plugin", tone: "bg-accent" },
  { status: "unsupported", tone: "bg-line-strong" },
] as const satisfies readonly { status: DrawingSupportStatus; tone: string }[];

/** 도구마다 한 줄씩, 비교 항목을 얼마나 지원하는지 쌓은 막대. 줄을 누르면 그 도구에 초점을 둔다. */
export function EngineeringSupportBars({ locale, value, onSelect, className }: {
  readonly locale: "ko" | "en";
  readonly value: DrawingToolId | "";
  readonly onSelect: (toolId: DrawingToolId) => void;
  readonly className?: string;
}) {
  const statusLabel = (status: DrawingSupportStatus): string => DRAWING_SUPPORT_STATUS_META[status].label[locale];
  return (
    <div role="group" aria-label={locale === "ko" ? "도구별 지원 분포" : "Support by tool"} className={cx("grid gap-1", className)}>
      {DRAWING_TOOL_PROFILES.map((profile) => {
        const stats = countToolSupportStats(profile.id);
        const active = value === profile.id;
        return (
          <button
            key={profile.id}
            type="button"
            data-testid={`drawing-support-bar-${profile.id}`}
            aria-pressed={active}
            aria-label={`${spokenName(profile.shortName, profile.name)}: ${PARTS.map(({ status }) => `${statusLabel(status)} ${String(stats[status])}`).join(", ")}`}
            onClick={() => onSelect(profile.id)}
            className={cx(
              "grid min-h-11 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none sm:grid-cols-[9rem_minmax(0,1fr)]",
              active && "bg-raised",
            )}
          >
            <span className={cx("truncate text-sm font-bold", active ? "text-accent" : "text-fg")}>{profile.shortName}</span>
            <span aria-hidden="true" className={cx("flex h-5 gap-0.5 overflow-hidden rounded-full transition-opacity motion-reduce:transition-none", value !== "" && !active && "opacity-40")}>
              {PARTS.map(({ status, tone }) => stats[status] > 0
                ? <span key={status} className={cx("min-w-0", tone)} style={{ flexGrow: stats[status], flexBasis: 0 }} />
                : null)}
            </span>
          </button>
        );
      })}
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 px-2 text-xs font-bold text-fg-3">
        {PARTS.map(({ status, tone }) => (
          <li key={status} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cx("size-2.5 rounded-full", tone)} />
            {statusLabel(status)}
          </li>
        ))}
      </ul>
    </div>
  );
}
