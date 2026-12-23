import { EngineeringSegmentBar } from "./EngineeringSegmentBar";
import { ENGINEERING_STATUS_TONES, engineeringStatusMenuIcon } from "./engineering-status-icons";
import { ENGINEERING_STATUS_META, type EngineeringStatus } from "./engineering-story-content";

import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringStoryUi", ko, en);

/** 상태 구성 띠. 단추에서 상태를 고르면 그 상태만 남는다. */
export function EngineeringStatusBar({ statuses, counts, ...rest }: {
  readonly label: string;
  readonly statuses: readonly EngineeringStatus[];
  readonly counts: Partial<Record<EngineeringStatus, number>>;
  readonly value: "all" | EngineeringStatus;
  readonly onSelect: (next: "all" | EngineeringStatus) => void;
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  return (
    <EngineeringSegmentBar
      {...rest}
      segments={statuses.map((status) => ({
        id: status,
        count: counts[status] ?? 0,
        tone: ENGINEERING_STATUS_TONES[status],
        icon: engineeringStatusMenuIcon(status),
        label: bi(ENGINEERING_STATUS_META[status].label.ko, ENGINEERING_STATUS_META[status].label.en),
      }))}
    />
  );
}
