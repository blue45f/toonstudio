export const SCENARIO_BEAT_TYPES = [
  "setup",
  "inciting",
  "escalation",
  "turn",
  "climax",
  "resolution",
  "transition",
] as const;

export type ScenarioBeatType = (typeof SCENARIO_BEAT_TYPES)[number];

export const SCENARIO_BEAT_LABELS: Record<ScenarioBeatType, string> = {
  setup: "도입",
  inciting: "사건 발생",
  escalation: "고조",
  turn: "전환",
  climax: "절정",
  resolution: "해결",
  transition: "연결",
};

const SCENARIO_BEATS_EN: Readonly<Record<ScenarioBeatType, string>> = {
  setup: "Setup",
  inciting: "Inciting event",
  escalation: "Rising action",
  turn: "Turn",
  climax: "Climax",
  resolution: "Resolution",
  transition: "Transition",
};

/** 화면 언어로 보여 줄 이야기 비트 이름. */
export function scenarioBeatName(bt: (ko: string, en: string) => string, type: ScenarioBeatType): string {
  return bt(SCENARIO_BEAT_LABELS[type], SCENARIO_BEATS_EN[type]);
}

const SCENARIO_BEAT_TYPE_SET = new Set<string>(SCENARIO_BEAT_TYPES);

export function normalizeScenarioBeatType(value: unknown): ScenarioBeatType {
  return typeof value === "string" && SCENARIO_BEAT_TYPE_SET.has(value)
    ? (value as ScenarioBeatType)
    : "transition";
}
