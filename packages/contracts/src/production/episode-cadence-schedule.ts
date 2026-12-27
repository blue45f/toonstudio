/**
 * 연재 요일 기준 일괄 회차 일정 계산기 (순수 함수).
 *
 * 호스트 OS 시간대에 의존하지 않도록 모든 날짜·요일·공개 시각 계산을
 * 한국 표준시(KST, UTC+09:00) 달력 기준으로 수행하고, 결과 `releaseAt`만 UTC ISO 문자열로 반환한다.
 */
export const KST_UTC_OFFSET_MS = 9 * 60 * 60 * 1_000;
export const DAY_MS = 86_400_000;
export const MAX_CADENCE_EPISODE_COUNT = 52;
export const DEFAULT_CADENCE_RELEASE_TIME = "22:00";

export type CadenceWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type CadenceSkipReason = "existing-episode" | "existing-release-date";

export interface PlanCadenceEpisodeScheduleInput {
  /** KST(+09:00) 시작 날짜 (YYYY-MM-DD). */
  readonly startDate: string;
  /** KST(+09:00) 공개 시각 (HH:mm). 생략 시 22:00. */
  readonly releaseTime?: string;
  /** 연재 요일 목록 (0=일 ~ 6=토). 1개 이상 필수. */
  readonly weekdays: readonly number[];
  /** 생성할 후보 회차 수 (1~52). */
  readonly episodeCount: number;
  /** 시작 화수 (1 이상 정수). */
  readonly startEpisodeNumber: number;
  /** 회차 제목 템플릿 (`{n}` 자리표시 지원). 생략 시 `{n}화 제목 미정`. */
  readonly titleTemplate?: string;
  /** 이미 존재하는 회차 ID 목록. */
  readonly existingEpisodeIds?: Iterable<string>;
  /** 이미 존재하는 화수 목록. */
  readonly existingEpisodeNumbers?: Iterable<number>;
  /** 이미 존재하는 공개 시각(ISO) 또는 KST 날짜(YYYY-MM-DD) 목록. */
  readonly existingReleaseDates?: Iterable<string>;
}

export interface PlannedCadenceEpisodeSlot {
  readonly episodeNumber: number;
  readonly episodeId: string;
  readonly title: string;
  readonly releaseAt: string;
  readonly releaseDateKst: string;
  readonly releaseTimeKst: string;
  readonly weekday: CadenceWeekday;
  readonly skipped: boolean;
  readonly skipReason: CadenceSkipReason | null;
}

export interface CadenceEpisodeSchedulePlan {
  readonly slots: readonly PlannedCadenceEpisodeSlot[];
  readonly createSlots: readonly PlannedCadenceEpisodeSlot[];
  readonly skippedCount: number;
  readonly createCount: number;
}

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;
const TIME_KEY_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/u;

function parseDateKey(value: string): { year: number; month: number; day: number } {
  const match = DATE_KEY_PATTERN.exec(value.trim());
  if (!match) throw new Error("시작 날짜는 YYYY-MM-DD 형식으로 입력해 주세요.");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() !== month - 1
    || probe.getUTCDate() !== day
  ) {
    throw new Error("유효한 날짜가 아니에요.");
  }
  return { year, month, day };
}

function parseReleaseTime(value: string): { hour: number; minute: number; normalized: string } {
  const trimmed = value.trim();
  const match = TIME_KEY_PATTERN.exec(trimmed);
  if (!match) throw new Error("공개 시각은 HH:mm 형식으로 입력해 주세요.");
  return { hour: Number(match[1]), minute: Number(match[2]), normalized: trimmed };
}

function normalizeWeekdays(weekdays: readonly number[]): readonly CadenceWeekday[] {
  const unique = new Set<CadenceWeekday>();
  for (const weekday of weekdays) {
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      throw new Error("연재 요일은 0(일)~6(토) 사이 정수여야 해요.");
    }
    unique.add(weekday as CadenceWeekday);
  }
  if (unique.size === 0) throw new Error("연재 요일을 1개 이상 선택해 주세요.");
  return [...unique].sort((left, right) => left - right);
}

/** UTC 시각(ISO 문자열) 또는 `YYYY-MM-DD`를 KST(+09:00) 달력 날짜 키로 바꾼다. */
export function toKstDateKey(value: string | Date): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (DATE_KEY_PATTERN.test(trimmed)) {
      try {
        const parsed = parseDateKey(trimmed);
        return `${String(parsed.year).padStart(4, "0")}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
      } catch {
        return null;
      }
    }
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) return null;
    const kst = new Date(ms + KST_UTC_OFFSET_MS);
    return `${String(kst.getUTCFullYear()).padStart(4, "0")}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
  }
  const ms = value.getTime();
  if (!Number.isFinite(ms)) return null;
  const kst = new Date(ms + KST_UTC_OFFSET_MS);
  return `${String(kst.getUTCFullYear()).padStart(4, "0")}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
}

function formatUtcDateKey(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

/**
 * KST(+09:00) 연재 요일과 공개 시각으로 최대 52화 분량의 게시 일정을 계산한다.
 * 기존 회차 ID·화수·같은 KST 공개 날짜는 `skipped: true`로 표시해 호출부가 안전하게 건너뛸 수 있게 한다.
 */
export function planCadenceEpisodeSchedule(
  input: PlanCadenceEpisodeScheduleInput,
): CadenceEpisodeSchedulePlan {
  const start = parseDateKey(input.startDate);
  const time = parseReleaseTime(input.releaseTime ?? DEFAULT_CADENCE_RELEASE_TIME);
  const weekdays = new Set(normalizeWeekdays(input.weekdays));
  if (!Number.isInteger(input.episodeCount) || input.episodeCount < 1 || input.episodeCount > MAX_CADENCE_EPISODE_COUNT) {
    throw new Error(`생성할 회차 수는 1~${MAX_CADENCE_EPISODE_COUNT} 사이 정수여야 해요.`);
  }
  if (!Number.isSafeInteger(input.startEpisodeNumber) || input.startEpisodeNumber < 1) {
    throw new Error("시작 화수는 1 이상 정수여야 해요.");
  }
  const titleTemplate = (input.titleTemplate?.trim() || "{n}화 제목 미정").slice(0, 160);
  const existingIds = new Set(input.existingEpisodeIds ?? []);
  const existingNumbers = new Set(input.existingEpisodeNumbers ?? []);
  const existingDates = new Set<string>();
  for (const raw of input.existingReleaseDates ?? []) {
    const key = toKstDateKey(raw);
    if (key) existingDates.add(key);
  }

  const slots: PlannedCadenceEpisodeSlot[] = [];
  let cursorMs = Date.UTC(start.year, start.month - 1, start.day);
  let episodeNumber = input.startEpisodeNumber;
  while (slots.length < input.episodeCount) {
    const cursorDate = new Date(cursorMs);
    const weekday = cursorDate.getUTCDay() as CadenceWeekday;
    if (weekdays.has(weekday)) {
      const releaseDateKst = formatUtcDateKey(cursorDate);
      const releaseUtcMs =
        Date.UTC(cursorDate.getUTCFullYear(), cursorDate.getUTCMonth(), cursorDate.getUTCDate(), time.hour, time.minute)
        - KST_UTC_OFFSET_MS;
      const episodeId = `episode-${episodeNumber}`;
      const skipReason: CadenceSkipReason | null =
        existingIds.has(episodeId) || existingNumbers.has(episodeNumber)
          ? "existing-episode"
          : existingDates.has(releaseDateKst)
            ? "existing-release-date"
            : null;
      const title = (titleTemplate.includes("{n}")
        ? titleTemplate.replaceAll("{n}", String(episodeNumber))
        : `${episodeNumber}화 ${titleTemplate}`).slice(0, 160);
      slots.push({
        episodeNumber,
        episodeId,
        title,
        releaseAt: new Date(releaseUtcMs).toISOString(),
        releaseDateKst,
        releaseTimeKst: time.normalized,
        weekday,
        skipped: skipReason !== null,
        skipReason,
      });
      episodeNumber += 1;
    }
    cursorMs += DAY_MS;
  }

  const createSlots = slots.filter((slot) => !slot.skipped);
  return {
    slots,
    createSlots,
    skippedCount: slots.length - createSlots.length,
    createCount: createSlots.length,
  };
}
