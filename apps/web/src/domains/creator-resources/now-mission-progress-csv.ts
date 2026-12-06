import {
  NOW_PROGRESS_STEPS,
  type DailyTheme,
  type DirectingMode,
  type KstDay,
  type NowProgressStepId,
  type NowState,
  type StoryBeat,
} from "./now";
import {
  SESSION_PRESETS,
  type ArchiveEntry,
  type ArchiveFilterId,
  type SessionPreset,
  type SessionPresetId,
} from "./now-page/config";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeNowCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseSessionPresetParam(raw: string | null): SessionPresetId {
  if (raw && SESSION_PRESETS.some((preset) => preset.id === raw)) {
    return raw as SessionPresetId;
  }
  return "focus";
}

export function parseArchiveFilterParam(raw: string | null): ArchiveFilterId {
  if (raw === "saved" || raw === "completed") {
    return raw;
  }
  return "all";
}

export interface BuildNowMissionProgressCsvInput {
  readonly selectedDay: KstDay;
  readonly theme: DailyTheme;
  readonly mode: DirectingMode;
  readonly sessionPreset: SessionPreset;
  readonly storyBeats: readonly StoryBeat[];
  readonly selectedProgress: readonly NowProgressStepId[];
  readonly archive: readonly ArchiveEntry[];
  readonly state: NowState;
  readonly streak: number;
}

export function buildNowMissionProgressCsv(input: BuildNowMissionProgressCsvInput): string {
  const {
    selectedDay,
    theme,
    mode,
    sessionPreset,
    storyBeats,
    selectedProgress,
    archive,
    state,
    streak,
  } = input;

  const header = [
    "구분",
    "날짜",
    "항목ID",
    "제목",
    "세부내용",
    "연출모드",
    "세션프리셋",
    "저장여부",
    "완주여부",
    "진행률(%)",
    "연속완주(일)",
  ];

  const selectedSaved = state.savedDates.includes(selectedDay.iso) ? "저장됨" : "미저장";
  const selectedCompleted = state.completedDates.includes(selectedDay.iso) ? "완주" : "진행중";
  const selectedPercent = Math.round((selectedProgress.length / NOW_PROGRESS_STEPS.length) * 100);
  const presetLabel = `${sessionPreset.minutes}분 ${sessionPreset.label}`;

  const beatRows = storyBeats.map((beat) => [
    "5컷비트",
    selectedDay.iso,
    beat.id,
    `${beat.label} ${beat.title}`,
    beat.body,
    mode.label,
    presetLabel,
    selectedSaved,
    selectedCompleted,
    selectedPercent,
    streak,
  ]);

  const stepRows = NOW_PROGRESS_STEPS.map((step) => [
    "진행단계",
    selectedDay.iso,
    step.id,
    step.label,
    step.detail,
    mode.label,
    presetLabel,
    selectedSaved,
    selectedProgress.includes(step.id) ? "체크완료" : "미체크",
    selectedPercent,
    streak,
  ]);

  const archiveRows = archive.map(({ day, theme: entryTheme }) => {
    const steps = state.progressByDate[day.iso] ?? [];
    const pct = Math.round((steps.length / NOW_PROGRESS_STEPS.length) * 100);
    return [
      "아카이브",
      day.iso,
      entryTheme.id,
      entryTheme.title,
      entryTheme.mission,
      mode.label,
      day.iso === selectedDay.iso ? presetLabel : `${theme.id === entryTheme.id ? presetLabel : "-"}`,
      state.savedDates.includes(day.iso) ? "저장됨" : "미저장",
      state.completedDates.includes(day.iso) ? "완주" : "미완주",
      pct,
      streak,
    ];
  });

  const lines = [header, ...beatRows, ...stepRows, ...archiveRows].map((cols) =>
    cols.map(escapeNowCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}
