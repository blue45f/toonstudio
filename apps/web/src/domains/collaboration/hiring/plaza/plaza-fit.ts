/**
 * 고른 자리와 사람의 적합. 네 축(직군·장르·도구·예산)을 아는 만큼만 판정하고 점수 숫자는 화면에 내지 않는다.
 * 장르는 서버가 준 값을 쓰지 않는다: `post.genre`는 이 기기 기록(내 모집)이나 예시 모집에만 채워진다.
 */

import { getDetailedWebtoonRole } from "../mmorpg-plaza-matching";

import type {
  FitAxis,
  FitLevel,
  FitReasonCode,
  InviteGate,
  PlazaActor,
  PlazaAssignBlocker,
  PlazaFit,
  PlazaFitReason,
  PlazaPerson,
  PlazaPost,
  PlazaSlot,
} from "./plaza-types";

export const FIT_AXES: readonly FitAxis[] = Object.freeze(["role", "genre", "tools", "budget"]);

/** 예산의 1.15배까지는 '조금 넘음'. */
export const BUDGET_PARTLY_RATIO = 1.15;

const LEVEL_SCORE: Readonly<Record<FitLevel, number>> = { fits: 3, partly: 2, unknown: 1, no: 0 };

export function isSlotFull(slot: PlazaSlot): boolean {
  return slot.filledIds.length >= slot.requiredCount;
}

function judgeRole(slot: PlazaSlot, person: PlazaPerson): { level: FitLevel; code: FitReasonCode } {
  if (person.roleCode === slot.roleCode) return { level: "fits", code: "role.same" };
  const guild = getDetailedWebtoonRole(slot.roleCode).guild;
  if (getDetailedWebtoonRole(person.roleCode).guild === guild || person.secondaryRoleCodes.includes(slot.roleCode)) {
    return { level: "partly", code: "role.guild" };
  }
  return { level: "no", code: "role.other" };
}

function judgeGenre(post: PlazaPost, person: PlazaPerson): { level: FitLevel; code: FitReasonCode } {
  if (post.genre === null || person.genres === undefined) return { level: "unknown", code: "genre.unknown" };
  return person.genres.includes(post.genre) ? { level: "fits", code: "genre.match" } : { level: "no", code: "genre.other" };
}

function judgeTools(slot: PlazaSlot, person: PlazaPerson): { level: FitLevel; code: FitReasonCode | null } {
  if (person.tools.length === 0) return { level: "unknown", code: null };
  const needed = getDetailedWebtoonRole(slot.roleCode).primaryTools;
  const have = needed.filter((tool) => person.tools.includes(tool)).length;
  if (have === needed.length) return { level: "fits", code: "tools.all" };
  if (have > 0) return { level: "partly", code: "tools.some" };
  return { level: "no", code: "tools.none" };
}

function judgeBudget(slot: PlazaSlot, person: PlazaPerson): { level: FitLevel; code: FitReasonCode; amount?: number } {
  const rate = person.cutRateKrw;
  if (rate === undefined) return { level: "unknown", code: "budget.unknown" };
  const budget = slot.budgetPerCutKrw;
  if (rate <= budget) return { level: "fits", code: "budget.ok" };
  const amount = rate - budget;
  if (rate <= budget * BUDGET_PARTLY_RATIO) return { level: "partly", code: "budget.over-small", amount };
  return { level: "no", code: "budget.over", amount };
}

/**
 * 자리에 넣을 수 없는 이유. 판정 순서: example → not-mine → deadline → full → no-slot.
 * 서버는 소유자·동의를 확인하지 않으므로 '내 모집만'은 클라이언트가 지키는 약속이다.
 */
export function plazaAssignBlocker(
  post: PlazaPost | null | undefined,
  slot: PlazaSlot | null | undefined,
  person: PlazaPerson,
): PlazaAssignBlocker | undefined {
  if (person.provenance === "example" || post?.provenance === "example") return "example";
  if (post && !post.mine) return "not-mine";
  if (person.availability === "on-deadline") return "deadline";
  if (slot && isSlotFull(slot)) return "full";
  if (!post || !slot) return "no-slot";
  return undefined;
}

export interface PlazaAssignGateInput {
  readonly post: PlazaPost | null | undefined;
  readonly slot: PlazaSlot | null | undefined;
  readonly person: PlazaPerson;
  readonly actor: PlazaActor;
  readonly online: boolean;
}

/** 카드·줄의 [자리에 넣기] 가능 여부. 순서: example → guest → offline → 나머지 blocker. */
export function plazaAssignGate({ post, slot, person, actor, online }: PlazaAssignGateInput): InviteGate {
  const blocker = plazaAssignBlocker(post, slot, person);
  if (blocker === "example") return { ok: false, reason: "example" };
  if (!actor.userId) return { ok: false, reason: "guest" };
  if (!online) return { ok: false, reason: "offline" };
  return blocker ? { ok: false, reason: blocker } : { ok: true };
}

const WORST_AXIS_ORDER: readonly FitAxis[] = ["role", "budget", "tools", "genre"];

export function evaluatePlazaFit(post: PlazaPost, slot: PlazaSlot, person: PlazaPerson): PlazaFit {
  const role = judgeRole(slot, person);
  const genre = judgeGenre(post, person);
  const tools = judgeTools(slot, person);
  const budget = judgeBudget(slot, person);

  const reasons: PlazaFitReason[] = [{ code: role.code }, { code: genre.code }];
  if (tools.code) reasons.push({ code: tools.code });
  reasons.push(budget.amount === undefined ? { code: budget.code } : { code: budget.code, amount: budget.amount });

  const byAxis: Readonly<Record<FitAxis, { level: FitLevel; code: FitReasonCode | null; amount?: number }>> = {
    role,
    genre,
    tools,
    budget,
  };
  let worst: PlazaFit["worst"];
  for (const wanted of ["no", "partly"] as const) {
    const axis = WORST_AXIS_ORDER.find((a) => byAxis[a].level === wanted);
    if (axis) {
      const hit = byAxis[axis];
      if (hit.code) worst = hit.amount === undefined ? { axis, code: hit.code } : { axis, code: hit.code, amount: hit.amount };
      break;
    }
  }

  const blocker = plazaAssignBlocker(post, slot, person);
  const rank =
    LEVEL_SCORE[role.level] * 1000 + LEVEL_SCORE[budget.level] * 100 + LEVEL_SCORE[tools.level] * 10 + LEVEL_SCORE[genre.level];

  return {
    role: role.level,
    genre: genre.level,
    tools: tools.level,
    budget: budget.level,
    invitable: blocker === undefined,
    ...(blocker ? { blocker } : {}),
    ...(worst ? { worst } : {}),
    reasons,
    rank,
  };
}

/** 보이는 후보 전부가 '모름'인 축은 빼고, 아는 축만 순서대로. 후보가 없으면 빈 목록. */
export function visibleAxes(fits: readonly PlazaFit[]): readonly FitAxis[] {
  return FIT_AXES.filter((axis) => fits.some((fit) => fit[axis] !== "unknown"));
}

/** 적합 순서: rank(직군 → 예산 → 도구 → 장르) 내림차순, 같으면 최근 소식 먼저, 그다음 id. */
export function comparePlazaCandidates(
  a: { readonly person: PlazaPerson; readonly fit: PlazaFit | undefined },
  b: { readonly person: PlazaPerson; readonly fit: PlazaFit | undefined },
): number {
  const rankDiff = (b.fit?.rank ?? -1) - (a.fit?.rank ?? -1);
  if (rankDiff !== 0) return rankDiff;
  const timeDiff = b.person.updatedAtMs - a.person.updatedAtMs;
  if (timeDiff !== 0) return timeDiff;
  return a.person.id < b.person.id ? -1 : a.person.id > b.person.id ? 1 : 0;
}

export function sortPeopleByFit(
  people: readonly PlazaPerson[],
  fitFor: (personId: string) => PlazaFit | undefined,
): PlazaPerson[] {
  return people
    .map((person) => ({ person, fit: fitFor(person.id) }))
    .sort(comparePlazaCandidates)
    .map((entry) => entry.person);
}

/** 고른 자리에 맞는 사람(직군이 같거나 같은 분야). 바닥의 accent 고리 대상. */
export function matchingPersonIds(
  people: readonly PlazaPerson[],
  fitFor: (personId: string) => PlazaFit | undefined,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const person of people) {
    const fit = fitFor(person.id);
    if (fit && fit.role !== "no") ids.add(person.id);
  }
  return ids;
}
