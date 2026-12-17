/**
 * 연재·독자 발견 연결 골격. 독자 플랫폼을 직접 만들지 않고, 외부
 * 연재처로 나가는 예약 공개 계획과 독자 반응 지표 자리, 공모전 제출
 * 패키지만 세운다. 연결되지 않은 지표는 숫자로 지어내지 않는다.
 */

export interface SerialReleasePlan {
  readonly scheduledAt: string | null;
  readonly status: "unscheduled" | "invalid" | "past" | "scheduled";
  readonly checklist: readonly {
    readonly id: string;
    readonly labelKo: string;
    readonly done: boolean;
  }[];
  readonly summaryKo: string;
}

export function buildSerialReleasePlan(input: {
  readonly scheduledAt?: string | null;
  readonly now: Date;
  readonly packageReady?: boolean;
  readonly aiRecordAttached?: boolean;
}): SerialReleasePlan {
  const raw = input.scheduledAt?.trim() ? input.scheduledAt.trim() : null;
  const parsed = raw === null ? null : new Date(raw);
  const status = raw === null
    ? "unscheduled"
    : parsed === null || Number.isNaN(parsed.getTime())
      ? "invalid"
      : parsed.getTime() <= input.now.getTime()
        ? "past"
        : "scheduled";
  return {
    scheduledAt: status === "scheduled" ? parsed!.toISOString() : null,
    status,
    checklist: [
      { id: "package", labelKo: "출고 패키지 준비", done: input.packageReady === true },
      { id: "ai-record", labelKo: "AI 사용 기록 첨부", done: input.aiRecordAttached === true },
      { id: "schedule", labelKo: "예약 공개 시각", done: status === "scheduled" },
      { id: "platform", labelKo: "연재처 등록 화면에서 최종 확인", done: false },
    ],
    summaryKo: status === "scheduled"
      ? "예약 공개 계획이 잡혔어요. 실제 등록은 연재처에서 확인해요."
      : status === "past"
        ? "지난 시각이에요. 공개 시각을 다시 골라 주세요."
        : status === "invalid"
          ? "공개 시각 형식이 올바르지 않아요."
          : "공개 시각을 정하면 예약 계획이 잡혀요.",
  };
}

export interface ReaderMetricSlot {
  readonly id: string;
  readonly labelKo: string;
  /** 연재처와 연결돼 실제 값을 받기 전에는 null. */
  readonly value: number | null;
  readonly noteKo: string;
}

export function readerMetricSlots(
  connected: Partial<Record<string, number>> = {},
): readonly ReaderMetricSlot[] {
  const slot = (id: string, labelKo: string): ReaderMetricSlot => {
    const value = connected[id];
    const valid = typeof value === "number" && Number.isFinite(value) && value >= 0;
    return {
      id, labelKo,
      value: valid ? value : null,
      noteKo: valid ? "연재처에서 받은 값이에요." : "연재처 연결 전이라 아직 없어요.",
    };
  };
  return [
    slot("views", "조회"),
    slot("likes", "좋아요"),
    slot("comments", "댓글"),
    slot("completion", "완독"),
  ];
}

export function contestSubmissionChecklist(input: {
  readonly hasManuscriptFile: boolean;
  readonly aiRecordAttached: boolean;
  readonly rightsConfirmed: boolean;
}): readonly { readonly id: string; readonly labelKo: string; readonly done: boolean }[] {
  return [
    { id: "manuscript", labelKo: "제출 원고 파일", done: input.hasManuscriptFile },
    { id: "ai-record", labelKo: "AI 사용 기록", done: input.aiRecordAttached },
    { id: "rights", labelKo: "권리 확인", done: input.rightsConfirmed },
    { id: "spec", labelKo: "공모 요강 규격 확인", done: false },
  ];
}
