import {
  buildSerialReleasePlan,
  contestSubmissionChecklist,
  readerMetricSlots,
} from "./serial-release-plan";

/**
 * 예약 공개·독자 지표·공모전 패키지 자리. 독자 플랫폼을 직접 만들지
 * 않고 외부 연재처 연결을 전제로 표시한다.
 */
export function StudioSerialReleaseSection({
  aiRecordAttached,
}: {
  readonly aiRecordAttached: boolean;
}) {
  const plan = buildSerialReleasePlan({ now: new Date(), aiRecordAttached });
  const metrics = readerMetricSlots();
  const contest = contestSubmissionChecklist({
    hasManuscriptFile: false,
    aiRecordAttached,
    rightsConfirmed: false,
  });
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <h4 className="text-xs font-bold text-fg">연재·독자 발견 연결</h4>
      <p className="text-xs leading-relaxed text-fg-3 break-keep">
        {plan.summaryKo} 독자 반응은 연재처와 연결한 뒤에만 보여줘요.
      </p>
      <ul className="flex flex-wrap gap-1.5 text-xs text-fg-2">
        {metrics.map((slot) => (
          <li key={slot.id} className="rounded-full border border-line px-2.5 py-1.5">
            {slot.labelKo} {slot.value === null ? "연결 전" : slot.value}
          </li>
        ))}
      </ul>
      <ul className="space-y-1 text-xs text-fg-2">
        {contest.map((item) => (
          <li key={item.id}>{item.done ? "✓" : "○"} 공모전 · {item.labelKo}</li>
        ))}
      </ul>
    </div>
  );
}
