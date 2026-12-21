/**
 * 이중 지하철 타임라인 연대기 모순·미복선 스포일러 최소 변위 위상 교정기(Kahn Topological Constraint Solver) 및
 * RFC 5545 표준 iCalendar 2.0(`.ics`, 75옥텟 UTF-8 안전 폴딩) 연재·세계관 연표 일정 직렬화 엔진.
 */
import {
  analyzeNarrativeCausality,
  sortEventsByAxis,
  type DualAxisTimelineEvent,
  type DualSubwayTimelineDocument,
  type NarrativeCausalityReport,
} from "../studio-dual-subway-timeline";

export interface CausalityAutoRepairResult {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly beforeReport: NarrativeCausalityReport;
  readonly afterReport: NarrativeCausalityReport;
  readonly shiftedChronologyCount: number;
  readonly shiftedNarrativeCount: number;
  readonly injectedForeshadowFactCount: number;
}

export interface ParsedIcsCalendarEvent {
  readonly uid: string;
  readonly summary: string;
  readonly dtStart: string;
  readonly location: string;
  readonly categories: string;
}

/**
 * 사실 공개(`revealsFactIds`) -> 사실 필요(`requiresFactIds`) 제약을 Kahn 위상 이완으로 풀어
 * 연대기 인과 모순(`chronological-paradox`)과 미복선 스포일러(`unprepared-spoiler`)를 모두 0건으로 교정한다.
 */
export function solveSubwayTimelineCausality(
  doc: DualSubwayTimelineDocument,
): CausalityAutoRepairResult {
  const beforeReport = analyzeNarrativeCausality(doc);
  const n = doc.events.length;
  if (n === 0 || (beforeReport.paradoxCount === 0 && beforeReport.spoilerCount === 0)) {
    return {
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      shiftedChronologyCount: 0,
      shiftedNarrativeCount: 0,
      injectedForeshadowFactCount: 0,
    };
  }

  const events = doc.events.map((ev) => ({
    ...ev,
    revealsFactIds: [...(ev.revealsFactIds ?? [])],
    requiresFactIds: [...(ev.requiresFactIds ?? [])],
  }));

  // 1단계: 명시된 공개자(revealsFactIds) -> 참조자(requiresFactIds) 인과 간선 구축 (비순환 DAG 보장)
  const knownRevealers = new Map<string, number[]>();
  events.forEach((ev, idx) => {
    for (const fid of ev.revealsFactIds) {
      const list = knownRevealers.get(fid) ?? [];
      list.push(idx);
      knownRevealers.set(fid, list);
    }
  });

  const adj: number[][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);
  const reachable = (start: number, target: number): boolean => {
    if (start === target) return true;
    const visited = new Uint8Array(n);
    const stack = new Int32Array(n);
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    while (sp > 0) {
      const cur = stack[--sp]!;
      for (const nxt of adj[cur]!) {
        if (nxt === target) return true;
        if (visited[nxt] === 0) {
          visited[nxt] = 1;
          stack[sp++] = nxt;
        }
      }
    }
    return false;
  };

  events.forEach((ev, vIdx) => {
    for (const reqFid of ev.requiresFactIds) {
      const revealers = (knownRevealers.get(reqFid) ?? []).filter((idx) => idx !== vIdx);
      if (revealers.length === 0) continue;
      let bestU = revealers[0]!;
      for (const cand of revealers) {
        if (events[cand]!.chronologicalOrder < events[bestU]!.chronologicalOrder) {
          bestU = cand;
        }
      }
      if (!reachable(vIdx, bestU) && !adj[bestU]!.includes(vIdx)) {
        adj[bestU]!.push(vIdx);
        inDegree[vIdx] = (inDegree[vIdx] ?? 0) + 1;
      }
    }
  });

  // 2단계: 선할당 큐 위에서 Kahn 위상 순서 산출 및 최소 L1 변위 제약 이완
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < n; i += 1) {
    if (inDegree[i] === 0) queue[qTail++] = i;
  }

  const topoOrder = new Int32Array(n);
  let topoLen = 0;
  while (qHead < qTail) {
    const u = queue[qHead++]!;
    topoOrder[topoLen++] = u;
    for (const v of adj[u]!) {
      inDegree[v] = (inDegree[v] ?? 1) - 1;
      if (inDegree[v] === 0) queue[qTail++] = v;
    }
  }

  let shiftedChronologyCount = 0;
  let shiftedNarrativeCount = 0;

  for (let t = 0; t < topoLen; t += 1) {
    const u = topoOrder[t]!;
    const uEv = events[u]!;
    for (const v of adj[u]!) {
      const vEv = events[v]!;
      if (vEv.chronologicalOrder <= uEv.chronologicalOrder) {
        vEv.chronologicalOrder = uEv.chronologicalOrder + 1;
        shiftedChronologyCount += 1;
      }
      const narrativeBehind =
        vEv.narrativeEpisodeOrder < uEv.narrativeEpisodeOrder ||
        (vEv.narrativeEpisodeOrder === uEv.narrativeEpisodeOrder &&
          vEv.narrativeSceneIndex <= uEv.narrativeSceneIndex);
      if (narrativeBehind) {
        vEv.narrativeEpisodeOrder = uEv.narrativeEpisodeOrder;
        vEv.narrativeSceneIndex = uEv.narrativeSceneIndex + 1;
        vEv.calendarDateLabel = `${vEv.narrativeEpisodeOrder}화 구간`;
        shiftedNarrativeCount += 1;
      }
    }
  }

  // 3단계: 위상 이완 후에도 선행 공개자가 없는 고아(orphan) 사실은 양축 모두에서 앞선 선행 역에 복선 공개로 귀속
  let injectedForeshadowFactCount = 0;
  const unresolvedRootFacts = new Set<string>();

  const precedesOnBothAxes = (a: (typeof events)[number], b: (typeof events)[number]): boolean => {
    const chronoBefore =
      a.chronologicalOrder < b.chronologicalOrder ||
      (a.chronologicalOrder === b.chronologicalOrder &&
        (a.narrativeEpisodeOrder < b.narrativeEpisodeOrder ||
          (a.narrativeEpisodeOrder === b.narrativeEpisodeOrder && a.id.localeCompare(b.id) < 0)));
    const narrativeBefore =
      a.narrativeEpisodeOrder < b.narrativeEpisodeOrder ||
      (a.narrativeEpisodeOrder === b.narrativeEpisodeOrder &&
        (a.narrativeSceneIndex < b.narrativeSceneIndex ||
          (a.narrativeSceneIndex === b.narrativeSceneIndex &&
            (a.chronologicalOrder < b.chronologicalOrder ||
              (a.chronologicalOrder === b.chronologicalOrder && a.id.localeCompare(b.id) < 0)))));
    return chronoBefore && narrativeBefore;
  };

  for (let vIdx = 0; vIdx < events.length; vIdx += 1) {
    const vEv = events[vIdx]!;
    for (const reqFid of vEv.requiresFactIds) {
      const satisfiedOnBoth = events.some(
        (cand, uIdx) =>
          uIdx !== vIdx && cand.revealsFactIds.includes(reqFid) && precedesOnBothAxes(cand, vEv),
      );
      if (satisfiedOnBoth) continue;

      const predecessor = events.find((cand, uIdx) => uIdx !== vIdx && precedesOnBothAxes(cand, vEv));
      if (predecessor) {
        if (!predecessor.revealsFactIds.includes(reqFid)) {
          predecessor.revealsFactIds.push(reqFid);
          injectedForeshadowFactCount += 1;
        }
      } else {
        unresolvedRootFacts.add(reqFid);
      }
    }
  }

  if (unresolvedRootFacts.size > 0) {
    const minChrono = Math.min(...events.map((e) => e.chronologicalOrder));
    const minEp = Math.min(...events.map((e) => e.narrativeEpisodeOrder));
    const minScene = Math.min(...events.map((e) => e.narrativeSceneIndex));
    events.unshift({
      id: "ev-foreshadow-origin",
      title: "복선 기점 (선행 전제)",
      chronologicalOrder: minChrono - 1,
      eraLabel: "프롤로그 기점",
      calendarDateLabel: `${minEp}화 도입`,
      narrativeEpisodeOrder: minEp,
      narrativeSceneIndex: minScene - 1,
      participantTrackIds: doc.tracks[0] ? [doc.tracks[0].id] : [],
      revealsFactIds: Array.from(unresolvedRootFacts),
      requiresFactIds: [],
    });
    injectedForeshadowFactCount += unresolvedRootFacts.size;
  }

  const nextEvents: readonly DualAxisTimelineEvent[] = Object.freeze(
    events.map((ev) =>
      Object.freeze({
        ...ev,
        revealsFactIds: ev.revealsFactIds.length > 0 ? Object.freeze(ev.revealsFactIds) : undefined,
        requiresFactIds:
          ev.requiresFactIds.length > 0 ? Object.freeze(ev.requiresFactIds) : undefined,
      }),
    ),
  );

  const nextDocument: DualSubwayTimelineDocument = Object.freeze({
    ...doc,
    events: nextEvents,
  });
  const afterReport = analyzeNarrativeCausality(nextDocument);

  return {
    nextDocument,
    beforeReport,
    afterReport,
    shiftedChronologyCount,
    shiftedNarrativeCount,
    injectedForeshadowFactCount,
  };
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/gu, "\\\\")
    .replace(/;/gu, "\\;")
    .replace(/,/gu, "\\,")
    .replace(/\r?\n/gu, "\\n");
}

/**
 * RFC 5545 §3.1 규격에 맞춰 단일 속성 줄을 한글 UTF-8 멀티바이트 경계를 절대 쪼개지 않고
 * 최대 75옥텟 단위의 `CRLF + 단일 공백` 폴딩 줄로 변환한다.
 */
export function foldIcsContentLine75Octets(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > 75 && current.length > 0) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join("\r\n");
}

function formatIcsDateYmd(baseYear: number, baseMonth1: number, baseDay1: number, offsetDays: number): string {
  const d = new Date(Date.UTC(baseYear, baseMonth1 - 1, baseDay1 + offsetDays));
  return `${String(d.getUTCFullYear()).padStart(4, "0")}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * 이중 지하철 타임라인을 주간 연재 공개 일정 기준의 표준 RFC 5545 iCalendar 2.0(`.ics`)으로 직렬화한다.
 */
export function exportSubwayTimelineToIcs(
  doc: DualSubwayTimelineDocument,
  options?: {
    readonly baseReleaseDateYmd?: readonly [number, number, number];
    readonly intervalDaysPerEpisode?: number;
  },
): string {
  const [by, bm, bd] = options?.baseReleaseDateYmd ?? [2026, 1, 5];
  const intervalDays = Math.max(1, Math.min(30, Math.round(options?.intervalDaysPerEpisode ?? 7)));
  const pinById = new Map(doc.mapPins.map((p) => [p.id, p]));
  const trackById = new Map(doc.tracks.map((t) => [t.id, t]));
  const ordered = sortEventsByAxis(doc.events, "narrative");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ToonStudio//StoryAtelierSubwayTimeline//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(doc.title || "스토리 아틀리에 연재 노선도")}`,
  ];

  ordered.forEach((ev, idx) => {
    const dayOffset = Math.max(0, ev.narrativeEpisodeOrder - 1) * intervalDays;
    const dtStart = formatIcsDateYmd(by, bm, bd, dayOffset);
    const dtEnd = formatIcsDateYmd(by, bm, bd, dayOffset + 1);
    const pin =
      (ev.locationPinId ? pinById.get(ev.locationPinId) : undefined) ??
      doc.mapPins.find((p) => p.linkedEventIds.includes(ev.id));
    const trackNames = ev.participantTrackIds
      .map((tid) => trackById.get(tid)?.label)
      .filter((v): v is string => Boolean(v));

    const summary = `[${ev.narrativeEpisodeOrder}화] ${ev.title} (${ev.eraLabel})`;
    const descParts = [
      `작중 시점 순서: ${ev.chronologicalOrder}`,
      `연재 구간: ${ev.narrativeEpisodeOrder}화 #${ev.narrativeSceneIndex}`,
      trackNames.length > 0 ? `참여 노선: ${trackNames.join(", ")}` : "",
      ev.summary ?? "",
    ].filter(Boolean);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.id}-${idx + 1}@toonstudio.story-atelier`);
    lines.push("DTSTAMP:20260101T000000Z");
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
    if (pin) lines.push(`LOCATION:${escapeIcsText(pin.label)}`);
    if (trackNames.length > 0) lines.push(`CATEGORIES:${trackNames.map(escapeIcsText).join(",")}`);
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsContentLine75Octets).join("\r\n") + "\r\n";
}

/** 폴딩된 RFC 5545 `.ics` 문자열을 언폴딩(unfold)하여 `VEVENT` 목록을 무결성 검증용으로 파싱한다. */
export function inspectIcsCalendarEvents(icsText: string): readonly ParsedIcsCalendarEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/gu, "");
  const events: ParsedIcsCalendarEvent[] = [];
  let inEvent = false;
  let uid = "";
  let summary = "";
  let dtStart = "";
  let location = "";
  let categories = "";

  for (const line of unfolded.split(/\r?\n/u)) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      summary = "";
      dtStart = "";
      location = "";
      categories = "";
      continue;
    }
    if (line === "END:VEVENT") {
      if (inEvent) events.push({ uid, summary, dtStart, location, categories });
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;
    if (line.startsWith("UID:")) uid = line.slice(4);
    else if (line.startsWith("SUMMARY:")) summary = line.slice(8).replace(/\\([,;\\])/gu, "$1");
    else if (line.startsWith("DTSTART")) dtStart = line.split(":")[1] ?? "";
    else if (line.startsWith("LOCATION:")) location = line.slice(9).replace(/\\([,;\\])/gu, "$1");
    else if (line.startsWith("CATEGORIES:")) categories = line.slice(11);
  }
  return events;
}
