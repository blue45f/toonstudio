import type { EpisodeCollaboration } from "@toonstudio/contracts/production";
import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";

/** 원고 한 장이 얼마나 채워졌는지. 빈 종이 → 선 → 색 → 도장. */
export type WallStage = "blank" | "pencil" | "color" | "stamp";
export const WALL_STAGES: readonly WallStage[] = ["blank", "pencil", "color", "stamp"];

export interface WallPage {
  readonly id: string;
  /** 회차 번호처럼 짧은 이름(예: 12화). */
  readonly label: string;
  readonly projectTitle: string;
  /** 마감일(현지 날짜, YYYY-MM-DD). */
  readonly day: string;
  readonly stage: WallStage;
  readonly href: string;
}

/** 작품이 공개되는 날. 벽 위에 깃발로 꽂힌다. */
export interface WallRelease {
  readonly id: string;
  readonly projectTitle: string;
  readonly day: string;
  readonly href: string;
}

export function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + amount);
  return next;
}

/** 오늘이 든 주의 월요일부터 일요일까지. */
export function weekDays(today: Date): readonly string[] {
  const offset = (today.getDay() + 6) % 7;
  const monday = addDays(today, -offset);
  return Array.from({ length: 7 }, (_, index) => dayKey(addDays(monday, index)));
}

/** 늦은 원고: 마감이 지났는데 도장이 아직 없다. */
export function isLate(page: Pick<WallPage, "day" | "stage">, today: string): boolean {
  return page.stage !== "stamp" && page.day < today;
}

/** 벽의 칸. 주 밖의 원고는 가장 가까운 끝 칸에 걸고, 늦은 것은 삐져나오게 둔다. */
export function columnOf(day: string, days: readonly string[]): number {
  const first = days[0] ?? day;
  const last = days[days.length - 1] ?? day;
  if (day < first) return 0;
  if (day > last) return days.length - 1;
  return Math.max(0, days.indexOf(day));
}

/** 멈춤·막힘·취소는 채워진 정도를 말하지 않으므로 빈 종이로 본다. */
const STAGE_BY_STATE: Readonly<Partial<Record<EpisodeCollaboration["state"], WallStage>>> = {
  "episode-planning": "blank",
  "story-drafting": "blank",
  "story-review": "blank",
  "story-ready-for-art": "pencil",
  "art-clarification": "pencil",
  thumbnailing: "pencil",
  "thumbnail-joint-review": "pencil",
  "thumbnail-locked": "pencil",
  "final-art-production": "color",
  "lettering-and-integration": "color",
  "joint-proof": "color",
  "publish-ready": "stamp",
  published: "stamp",
};

export function stageFromEpisodeState(state: EpisodeCollaboration["state"]): WallStage {
  return STAGE_BY_STATE[state] ?? "blank";
}

const PENCIL = new Set(["storyboard", "name-board", "sketch", "line-art", "ink", "background", "background-draft"]);
const COLOR = new Set(["background-compose", "undercolor", "color", "tone", "lettering", "first-proof", "proof-revision"]);
const STAMP = new Set(["final-proof", "rights-preflight", "joint-proof", "publication"]);

/** 지금 붙들고 있는 공정이 곧 원고가 채워진 정도다. */
export function stageFromProcessKey(processKey: string): WallStage {
  const key = canonicalProductionProcessKey(processKey);
  if (STAMP.has(key)) return "stamp";
  if (COLOR.has(key)) return "color";
  if (PENCIL.has(key)) return "pencil";
  return "blank";
}

export function episodeLabel(episodeId: string, locale: "ko" | "en"): string {
  const number = /(\d+)\s*$/u.exec(episodeId)?.[1];
  if (!number) return locale === "ko" ? "회차" : "Ep";
  return locale === "ko" ? `${Number(number)}화` : `Ep ${Number(number)}`;
}

const SAMPLE_PROJECT = "sample-project";

/** 예시 팀의 회차를 이번 주에 걸어 본다. 화면에는 "예시"라고 함께 적는다. */
export function exampleWall(
  episodes: readonly Pick<EpisodeCollaboration, "episodeId" | "state" | "openBlockerCount">[],
  projectTitle: string,
  today: Date,
  locale: "ko" | "en",
): readonly WallPage[] {
  const days = weekDays(today);
  const todayIndex = days.indexOf(dayKey(today));
  // 지난 화는 주 초에, 막힌 화는 어제(늦음), 다음 화는 며칠 뒤에 건다.
  const offsets = [-todayIndex, -1, 3];
  return episodes.slice(0, 3).map((episode, index) => {
    const stage = stageFromEpisodeState(episode.state);
    const offset = episode.openBlockerCount > 0 ? -1 : offsets[index] ?? 0;
    return {
      id: `example:${episode.episodeId}`,
      label: episodeLabel(episode.episodeId, locale),
      projectTitle,
      day: dayKey(addDays(today, offset)),
      stage,
      href: `/production/projects/${SAMPLE_PROJECT}/episodes/${encodeURIComponent(episode.episodeId)}`,
    };
  });
}

const PROCESS_ORDER = ["blank", "pencil", "color", "stamp"] as const;

/** 내가 맡은 일을 회차별로 묶어 한 장씩 건다. 마감이 없는 일은 벽에 걸지 않는다. */
export function wallFromTasks(items: readonly ProductionPersonalInboxItem[], locale: "ko" | "en"): readonly WallPage[] {
  const byEpisode = new Map<string, { item: ProductionPersonalInboxItem; due: string; stage: WallStage }>();
  for (const item of items) {
    if (!item.episodeId || !item.dueAt) continue;
    const due = new Date(item.dueAt);
    if (Number.isNaN(due.getTime())) continue;
    const key = `${item.projectId}:${item.episodeId}`;
    const stage = stageFromProcessKey(item.processKey);
    const day = dayKey(due);
    const current = byEpisode.get(key);
    // 가장 덜 채워진 공정과 가장 이른 마감이 그 회차의 얼굴이다.
    if (!current) byEpisode.set(key, { item, due: day, stage });
    else byEpisode.set(key, {
      item: current.item,
      due: day < current.due ? day : current.due,
      stage: PROCESS_ORDER.indexOf(stage) < PROCESS_ORDER.indexOf(current.stage) ? stage : current.stage,
    });
  }
  return [...byEpisode.entries()].map(([key, { item, due, stage }]) => ({
    id: key,
    label: episodeLabel(item.episodeId ?? "", locale),
    projectTitle: item.projectTitle,
    day: due,
    stage,
    href: `/production/projects/${encodeURIComponent(item.projectId)}/episodes/${encodeURIComponent(item.episodeId ?? "")}`,
  }));
}

export function wallReleases(projects: readonly ProductionProjectSummary[]): readonly WallRelease[] {
  return projects.flatMap((project) => {
    if (!project.nextReleaseAt) return [];
    const date = new Date(project.nextReleaseAt);
    if (Number.isNaN(date.getTime())) return [];
    return [{
      id: `release:${project.projectId}`,
      projectTitle: project.title,
      day: dayKey(date),
      href: `/production/projects/${encodeURIComponent(project.projectId)}/schedule`,
    }];
  });
}

/** 끌어 옮긴 자리. 서버의 마감은 바꾸지 않고 이 벽의 배치만 바꾼다. */
export type WallPlacement = Readonly<Record<string, string>>;

export function applyPlacement(pages: readonly WallPage[], placement: WallPlacement): readonly WallPage[] {
  return pages.map((page) => (placement[page.id] ? { ...page, day: placement[page.id] ?? page.day } : page));
}

export function movePlacement(placement: WallPlacement, pageId: string, day: string): WallPlacement {
  return { ...placement, [pageId]: day };
}

const PLACEMENT_KEY = "toonstudio.production-wall";

export function loadPlacement(owner: string): WallPlacement {
  try {
    const raw = globalThis.localStorage?.getItem(`${PLACEMENT_KEY}:${owner}`);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] =>
        typeof entry[1] === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(entry[1])),
    );
  } catch {
    return {};
  }
}

export function savePlacement(owner: string, placement: WallPlacement): void {
  try {
    globalThis.localStorage?.setItem(`${PLACEMENT_KEY}:${owner}`, JSON.stringify(placement));
  } catch {
    // 저장소를 쓸 수 없는 환경에서는 이번 화면에서만 옮긴다.
  }
}
