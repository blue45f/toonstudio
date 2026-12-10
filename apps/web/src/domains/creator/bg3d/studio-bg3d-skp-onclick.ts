/** OnClick의 유한한 변환 상태 목록만 해석한다. 문자열을 JavaScript로 실행하지 않는다. */
export const STUDIO_BG3D_SKP_ACTION_ATTRIBUTES = ["x", "y", "z", "rotx", "roty", "rotz"] as const;
export type StudioBg3dSkpActionAttribute = (typeof STUDIO_BG3D_SKP_ACTION_ATTRIBUTES)[number];
export type StudioBg3dSkpActionValues = Readonly<Record<StudioBg3dSkpActionAttribute, number>>;

export interface StudioBg3dSkpOnClickAction {
  readonly attribute: StudioBg3dSkpActionAttribute;
  readonly states: readonly number[];
  readonly durationSeconds: number;
  readonly easeIn: number;
  readonly easeOut: number;
}
export type StudioBg3dSkpOnClickProgram =
  | { readonly ok: true; readonly actions: readonly StudioBg3dSkpOnClickAction[] }
  | { readonly ok: false; readonly reason: "empty" | "budget" | "syntax" | "function" | "attribute" | "states" | "easing" | "duplicate-attribute"; readonly messageKo: string };

function failure(reason: Exclude<StudioBg3dSkpOnClickProgram, { ok: true }>["reason"], messageKo: string): StudioBg3dSkpOnClickProgram {
  return { ok: false, reason, messageKo };
}
function attribute(value: string): StudioBg3dSkpActionAttribute | null {
  const normalized = value.trim().replace(/^(["'])([a-z]+)\1$/iu, "$2").toLowerCase();
  return STUDIO_BG3D_SKP_ACTION_ATTRIBUTES.find((item) => item === normalized) ?? null;
}
function finiteLiteral(value: string): number | null {
  const trimmed = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(trimmed)) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) && Math.abs(number) <= 1_000_000 ? number : null;
}

export function readStudioBg3dSkpOnClick(properties: Readonly<Record<string, string>>): string | null {
  const entries = Object.entries(properties);
  return entries.find(([key]) => key.toLowerCase() === "onclick")?.[1]
    ?? entries.find(([key]) => key.toLowerCase() === "_onclick_formula")?.[1] ?? null;
}

export function compileStudioBg3dSkpOnClick(source: unknown): StudioBg3dSkpOnClickProgram {
  if (typeof source !== "string" || !source.trim()) return failure("empty", "이 구성요소에는 클릭 동작이 없어요.");
  if (source.length > 4096) return failure("budget", "클릭 수식이 허용 길이를 넘어요.");
  const text = source.trim().replace(/^=/u, "").trim();
  const commands = text.split(";").map((command) => command.trim()).filter(Boolean);
  if (commands.length === 0 || commands.length > 8) return failure("budget", "클릭 동작은 1~8개까지 사용할 수 있어요.");
  const actions: StudioBg3dSkpOnClickAction[] = [];
  const used = new Set<StudioBg3dSkpActionAttribute>();
  for (const command of commands) {
    const matched = /^([a-z]+)\s*\(([^()]*)\)$/iu.exec(command);
    if (!matched) return failure("syntax", "숫자 상태 목록으로 된 클릭 수식만 조작할 수 있어요.");
    const name = matched[1].toUpperCase();
    const tokens = matched[2].split(",");
    const target = attribute(tokens.shift() ?? "");
    if (!target) return failure("attribute", "위치 X·Y·Z와 회전 RotX·RotY·RotZ 동작을 지원해요.");
    if (used.has(target)) return failure("duplicate-attribute", "한 번의 클릭에서 같은 속성을 두 번 바꾸는 수식은 아직 지원하지 않아요.");
    const durations: Readonly<Record<string, number>> = { ANIMATE: 0.5, ANIMATESLOW: 1, ANIMATEFAST: 0.25, SET: 0 };
    let durationSeconds = durations[name], easeIn = 0, easeOut = 100;
    if (name === "ANIMATECUSTOM") {
      const duration = finiteLiteral(tokens.shift() ?? ""), incoming = finiteLiteral(tokens.shift() ?? ""), outgoing = finiteLiteral(tokens.shift() ?? "");
      if (duration === null || duration <= 0 || duration > 60 || incoming === null || outgoing === null
        || incoming < 0 || incoming > 100 || outgoing < 0 || outgoing > 100) return failure("easing", "지속 시간은 0~60초, 가감속은 0~100 범위로 지정해 주세요.");
      durationSeconds = duration; easeIn = incoming; easeOut = outgoing;
    } else if (!Object.hasOwn(durations, name)) return failure("function", "ANIMATE·ANIMATESLOW·ANIMATEFAST·ANIMATECUSTOM·SET 동작을 지원해요.");
    const states: number[] = [];
    if (tokens.length < 1 || tokens.length > 32) return failure("states", "클릭 동작에는 1~32개 숫자 상태가 필요해요.");
    for (const token of tokens) {
      const value = finiteLiteral(token);
      if (value === null) return failure("states", "속성 참조·계산식 대신 유한한 숫자 상태 목록이 필요해요.");
      states.push(value);
    }
    used.add(target);
    actions.push({ attribute: target, states, durationSeconds, easeIn, easeOut });
  }
  return { ok: true, actions };
}

export function resolveStudioBg3dSkpActionValue(action: StudioBg3dSkpOnClickAction, initial: number, clicks: number): number {
  if (clicks === 0) return initial;
  if (!Number.isSafeInteger(clicks) || clicks < 0 || !Number.isFinite(initial)) throw new TypeError("클릭 단계가 올바르지 않아요.");
  const first = action.states.findIndex((value) => Math.abs(value - initial) <= 1e-7);
  const index = ((first < 0 ? -1 : first) + clicks) % action.states.length;
  const result = action.states[index];
  if (result === undefined) throw new TypeError("클릭 상태 목록이 비어 있어요.");
  return result;
}

/** 공개된 가감속 범위를 독립적인 단조 Hermite 곡선으로 해석한다. 원본 앱의 곡선과 동일하다고 보지 않는다. */
export function sampleStudioBg3dSkpActionProgress(fraction: number, easeIn: number, easeOut: number): number {
  const t = Math.min(1, Math.max(0, fraction));
  const incoming = 1 - Math.min(100, Math.max(0, easeIn)) / 100;
  const outgoing = 1 - Math.min(100, Math.max(0, easeOut)) / 100;
  return (t * t * t - 2 * t * t + t) * incoming + (-2 * t * t * t + 3 * t * t) + (t * t * t - t * t) * outgoing;
}
