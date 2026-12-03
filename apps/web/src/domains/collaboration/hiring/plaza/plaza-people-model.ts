/**
 * 사람 탭·후보 줄·24시간 띠·직군 고르개가 쓰는 순수 함수. 화면 컴포넌트 파일은 컴포넌트만 내보낸다.
 */

import { DETAILED_WEBTOON_ROLES } from "../mmorpg-plaza-matching";

import { ROLE_COPY } from "./plaza-copy";
import { zoneOfRole } from "./plaza-guild-icons";
import type {
  ExtendedWebtoonRoleCode,
  FitAxis,
  PlazaFit,
  PlazaFitReason,
  PlazaPerson,
  PlazaWriteError,
  PlazaZoneId,
} from "./plaza-types";

const ALL_ROLE_CODES: readonly ExtendedWebtoonRoleCode[] = DETAILED_WEBTOON_ROLES.map((role) => role.code);

export function rolesInZone(zone: PlazaZoneId): readonly ExtendedWebtoonRoleCode[] {
  return ALL_ROLE_CODES.filter((code) => zoneOfRole(code) === zone);
}

/** 이름(ko·en)·짧은 이름·설명에 검색어가 들어간 직군. 대소문자·공백 무시. */
export function searchRoles(query: string): readonly ExtendedWebtoonRoleCode[] {
  const needle = query.trim().toLowerCase().replace(/\s+/g, "");
  if (!needle) return [];
  return ALL_ROLE_CODES.filter((code) => {
    const copy = ROLE_COPY[code];
    const hay = [copy.labelKo, copy.labelEn, copy.shortKo, copy.shortEn, copy.summaryKo, copy.summaryEn]
      .join("|")
      .toLowerCase()
      .replace(/\s+/g, "");
    return hay.includes(needle);
  });
}

export interface PlazaWorkHours {
  readonly start: number;
  readonly end: number;
}

const SEOUL_OFFSET = 9;
const DEFAULT_HOURS: PlazaWorkHours = { start: 10, end: 22 };
const MY_HOURS_KEY = "toonstudio.plaza.myHours";

function isHour(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 24;
}

function readStoredHours(): string | null {
  try {
    return globalThis.localStorage.getItem(MY_HOURS_KEY);
  } catch {
    return null;
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** 이 기기에 저장한 내 작업 시간(서울 기준). 없거나 망가졌으면 10–22시. */
export function readMyHours(): PlazaWorkHours {
  const raw = readStoredHours();
  const parsed = raw ? parseJson(raw) : null;
  if (parsed && typeof parsed === "object") {
    const { start, end } = parsed as { start?: unknown; end?: unknown };
    if (isHour(start) && isHour(end) && start !== end) return { start, end };
  }
  return DEFAULT_HOURS;
}

export function writeMyHours(hours: PlazaWorkHours): void {
  try {
    globalThis.localStorage.setItem(MY_HOURS_KEY, JSON.stringify(hours));
  } catch {
    // 저장소를 못 쓰는 창(사파리 비공개 등)에서는 이번 화면에서만 바꾼다.
  }
}

/** 하루 24칸(서울 시) 중 [start, end) 가 켜진 칸. end < start 면 자정을 넘긴다. */
function hoursMask(start: number, end: number, shift: number): boolean[] {
  const mask = new Array<boolean>(24).fill(false);
  const span = (end - start + 24) % 24 || 24;
  for (let i = 0; i < span; i += 1) mask[(((start + i + shift) % 24) + 24) % 24] = true;
  return mask;
}

export interface PlazaDayOverlap {
  readonly mine: readonly boolean[];
  readonly theirs: readonly boolean[];
  readonly hours: number;
  /** 겹치는 첫 시각과 끝 시각(서울). 겹침이 없으면 null. */
  readonly range: { readonly from: number; readonly to: number } | null;
}

export function computeDayOverlap(my: PlazaWorkHours, theirOffsetHours: number): PlazaDayOverlap {
  const mine = hoursMask(my.start, my.end, 0);
  const theirs = hoursMask(DEFAULT_HOURS.start, DEFAULT_HOURS.end, SEOUL_OFFSET - theirOffsetHours);
  const both = mine.map((on, i) => on && theirs[i]);
  const hours = both.filter(Boolean).length;
  if (hours === 0) return { mine, theirs, hours, range: null };
  // 겹침 구간의 시작 = 앞 칸이 겹치지 않는 첫 겹침 칸(하루 전체가 겹치면 0시).
  let from = both.findIndex((on, i) => on && !both[(i + 23) % 24]);
  if (from < 0) from = 0;
  return { mine, theirs, hours, range: { from, to: (from + hours) % 24 || 24 } };
}

const WRITE_ERRORS: readonly PlazaWriteError[] = ["slot-full", "not-found", "rejected", "server", "offline", "timeout"];

/** throw 된 값에서 PlazaWriteError 를 꺼낸다. 문자열 그대로, 또는 code·reason·error·message 필드. 모르면 server. */
export function readPlazaWriteError(error: unknown): PlazaWriteError {
  const candidates: unknown[] = [error];
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    candidates.push(record.code, record.reason, record.error, record.message, record.cause);
  }
  for (const value of candidates) {
    if (typeof value === "string" && (WRITE_ERRORS as readonly string[]).includes(value)) return value as PlazaWriteError;
  }
  return "server";
}

const AXIS_OF: Readonly<Record<string, FitAxis>> = { role: "role", genre: "genre", tools: "tools", budget: "budget" };
const LEVEL_ORDER = { no: 0, partly: 1, unknown: 2, fits: 3 } as const;

/** 펼침에 보일 이유 2–3줄: 보이는 축의 이유만, 안 맞는 것부터. '모름'인 장르 이유는 빼고 셋까지. */
export function pickRowReasons(fit: PlazaFit, axes: readonly FitAxis[]): readonly PlazaFitReason[] {
  return fit.reasons
    .filter((reason) => {
      const axis = AXIS_OF[reason.code.split(".")[0]];
      return axes.includes(axis) && reason.code !== "genre.unknown";
    })
    .map((reason) => ({ reason, level: LEVEL_ORDER[fit[AXIS_OF[reason.code.split(".")[0]]]] }))
    .sort((a, b) => a.level - b.level)
    .slice(0, 3)
    .map((entry) => entry.reason);
}

/** 확인된 인계 기록이 3회 이상인 서버 사람만. */
export function showsTrust(person: PlazaPerson): boolean {
  return person.provenance === "server" && person.trust !== undefined && person.trust.handoffs >= 3;
}
