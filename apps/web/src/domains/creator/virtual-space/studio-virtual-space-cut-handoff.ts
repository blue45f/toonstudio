export type SpaceCutHandoffStage =
  | "storyboard"
  | "line"
  | "color"
  | "bg3d"
  | "lettering"
  | "review"
  | "done";

export type SpaceCutHandoffStatus = "waiting" | "in-progress" | "done";

export type SpaceCutHandoffRoomId =
  | "hq-story-room"
  | "hq-ink-bay"
  | "hq-color-lab"
  | "hq-bg3d-lab"
  | "hq-lettering-desk"
  | "hq-review-room"
  | "hq-publish-desk";

export interface SpaceCutHandoffPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly fromStage: SpaceCutHandoffStage;
  readonly noteKo: string;
  readonly noteEn: string;
}

export interface SpaceCutHandoffItem {
  readonly id: string;
  readonly episodeLabel: string;
  readonly cutLabel: string;
  readonly fromStage: SpaceCutHandoffStage;
  readonly toStage: SpaceCutHandoffStage;
  readonly assigneeName: string;
  readonly note: string;
  readonly urgent: boolean;
  readonly status: SpaceCutHandoffStatus;
  readonly authorSessionId: string;
  readonly authorName: string;
  readonly updatedAt: number;
}

export interface CreateSpaceCutHandoffInput {
  readonly id: string;
  readonly episodeLabel: string;
  readonly cutLabel: string;
  readonly fromStage: SpaceCutHandoffStage;
  readonly toStage?: SpaceCutHandoffStage | undefined;
  readonly assigneeName?: string | undefined;
  readonly note?: string | undefined;
  readonly urgent?: boolean | undefined;
  readonly authorSessionId: string;
  readonly authorName: string;
  readonly now?: number | undefined;
}

export const SPACE_CUT_HANDOFF_STAGES: readonly SpaceCutHandoffStage[] =
  Object.freeze([
    "storyboard",
    "line",
    "color",
    "bg3d",
    "lettering",
    "review",
    "done",
  ]);

export const SPACE_CUT_HANDOFF_PRESETS: readonly SpaceCutHandoffPreset[] =
  Object.freeze([
    {
      id: "line-clean",
      labelKo: "선화 정리 완료",
      labelEn: "Clean line ready",
      fromStage: "line",
      noteKo: "인물 선화 및 레이어 분리 완료, 밑색 작업 가능",
      noteEn: "Character line art separated and ready for base flats",
    },
    {
      id: "color-shadow",
      labelKo: "밑색·명암 완료",
      labelEn: "Color & shade done",
      fromStage: "color",
      noteKo: "주광원·역광 레이어 분리 완료, 배경 합성 요청",
      noteEn: "Key and rim lighting layers separated for 3D BG composite",
    },
    {
      id: "bg3d-angle",
      labelKo: "배경 3D 앵글 확정",
      labelEn: "3D BG camera locked",
      fromStage: "bg3d",
      noteKo: "투시 소실점 및 은선 추출 완료, 식자 배치 요청",
      noteEn: "Perspective camera and line render locked for lettering",
    },
    {
      id: "lettering-sfx",
      labelKo: "식자·효과음 완료",
      labelEn: "Lettering & SFX done",
      fromStage: "lettering",
      noteKo: "말풍선 대사 및 효과음 배치 완료, 최종 검수 요청",
      noteEn: "Speech balloons and SFX placed, ready for final review",
    },
  ]);

export const SPACE_CUT_BOTTLENECK_THRESHOLD = 3;
export const SPACE_CUT_STALE_THRESHOLD_MS = 2 * 60 * 60 * 1_000;

const STAGE_LABELS_KO: Readonly<Record<SpaceCutHandoffStage, string>> = {
  storyboard: "콘티",
  line: "선화",
  color: "채색",
  bg3d: "배경3D",
  lettering: "식자",
  review: "검수",
  done: "완료",
};

const STAGE_LABELS_EN: Readonly<Record<SpaceCutHandoffStage, string>> = {
  storyboard: "Storyboard",
  line: "Line Art",
  color: "Color",
  bg3d: "3D BG",
  lettering: "Lettering",
  review: "Review",
  done: "Done",
};

const STAGE_ROOM_IDS: Readonly<
  Record<SpaceCutHandoffStage, SpaceCutHandoffRoomId>
> = {
  storyboard: "hq-story-room",
  line: "hq-ink-bay",
  color: "hq-color-lab",
  bg3d: "hq-bg3d-lab",
  lettering: "hq-lettering-desk",
  review: "hq-review-room",
  done: "hq-publish-desk",
};

const NEXT_STAGE_BY_STAGE: Readonly<
  Record<SpaceCutHandoffStage, SpaceCutHandoffStage>
> = {
  storyboard: "line",
  line: "color",
  color: "bg3d",
  bg3d: "lettering",
  lettering: "review",
  review: "done",
  done: "done",
};

const MAX_ID_LENGTH = 80;
const MAX_EPISODE_LABEL_LENGTH = 32;
const MAX_CUT_LABEL_LENGTH = 24;
const MAX_NAME_LENGTH = 40;
const MAX_SESSION_ID_LENGTH = 80;
const MAX_NOTE_LENGTH = 160;

const NUMERIC_CUT_PATTERN = /^(\d+(?:[-~]\d+)?)\s*(?:컷)?$/;

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function clampText(raw: string, maxLength: number): string {
  const normalized = collapseWhitespace(raw);
  return normalized.length > maxLength
    ? normalized.slice(0, maxLength).trimEnd()
    : normalized;
}

function normalizeCutLabel(raw: string): string | null {
  const collapsed = collapseWhitespace(raw);
  if (collapsed.length === 0) {
    return null;
  }

  if (collapsed.startsWith("#")) {
    const bodyAfterHash = collapsed.slice(1).trim();
    if (bodyAfterHash.length === 0) {
      return null;
    }
    return clampText(`#${bodyAfterHash}`, MAX_CUT_LABEL_LENGTH);
  }

  const numericMatch = NUMERIC_CUT_PATTERN.exec(collapsed);
  const numericToken = numericMatch?.[1];
  if (numericToken !== undefined) {
    return clampText(`#${numericToken}컷`, MAX_CUT_LABEL_LENGTH);
  }

  return clampText(collapsed, MAX_CUT_LABEL_LENGTH);
}

function resolveTimestamp(now?: number): number {
  if (typeof now === "number" && Number.isFinite(now)) {
    return Math.max(0, Math.trunc(now));
  }
  return Date.now();
}

export function spaceCutHandoffStageLabel(
  stage: SpaceCutHandoffStage,
  lang: "ko" | "en" = "ko",
): string {
  return lang === "en" ? STAGE_LABELS_EN[stage] : STAGE_LABELS_KO[stage];
}

export function spaceCutHandoffRoomId(
  stage: SpaceCutHandoffStage,
): SpaceCutHandoffRoomId {
  return STAGE_ROOM_IDS[stage];
}

export function nextSpaceCutHandoffStage(
  stage: SpaceCutHandoffStage,
): SpaceCutHandoffStage {
  return NEXT_STAGE_BY_STAGE[stage];
}

export function createSpaceCutHandoffItem(
  input: CreateSpaceCutHandoffInput,
): SpaceCutHandoffItem | null {
  const cutLabel = normalizeCutLabel(input.cutLabel);
  if (cutLabel === null) {
    return null;
  }

  const resolvedNow = resolveTimestamp(input.now);
  const normalizedId = clampText(input.id, MAX_ID_LENGTH);
  const id = normalizedId.length > 0 ? normalizedId : `handoff-${resolvedNow}`;
  const toStage = input.toStage ?? nextSpaceCutHandoffStage(input.fromStage);
  const status: SpaceCutHandoffStatus =
    toStage === "done" ? "done" : "waiting";

  return {
    id,
    episodeLabel: clampText(input.episodeLabel, MAX_EPISODE_LABEL_LENGTH),
    cutLabel,
    fromStage: input.fromStage,
    toStage,
    assigneeName: clampText(input.assigneeName ?? "", MAX_NAME_LENGTH),
    note: clampText(input.note ?? "", MAX_NOTE_LENGTH),
    urgent: Boolean(input.urgent),
    status,
    authorSessionId: clampText(input.authorSessionId, MAX_SESSION_ID_LENGTH),
    authorName: clampText(input.authorName, MAX_NAME_LENGTH),
    updatedAt: resolvedNow,
  };
}

export function acceptSpaceCutHandoffItem(
  item: SpaceCutHandoffItem,
  actorName: string,
  now?: number,
): SpaceCutHandoffItem {
  if (item.status === "done") {
    return item;
  }

  const currentAssignee = clampText(item.assigneeName, MAX_NAME_LENGTH);
  const fallbackActor = clampText(actorName, MAX_NAME_LENGTH);

  return {
    ...item,
    status: "in-progress",
    assigneeName:
      currentAssignee.length > 0 ? currentAssignee : fallbackActor,
    updatedAt: resolveTimestamp(now),
  };
}

export function advanceSpaceCutHandoffItem(
  item: SpaceCutHandoffItem,
  now?: number,
): SpaceCutHandoffItem {
  const nextStage = nextSpaceCutHandoffStage(item.toStage);
  const nextStatus: SpaceCutHandoffStatus =
    item.toStage === "review" || nextStage === "done" ? "done" : "waiting";

  return {
    ...item,
    fromStage: item.toStage,
    toStage: nextStage,
    status: nextStatus,
    updatedAt: resolveTimestamp(now),
  };
}

export function isSpaceCutAssignedToMember(
  item: SpaceCutHandoffItem,
  memberName: string,
): boolean {
  const normalizedMember = collapseWhitespace(memberName).toLowerCase();
  if (normalizedMember.length === 0) return false;
  const assignee = collapseWhitespace(item.assigneeName).toLowerCase();
  const author = collapseWhitespace(item.authorName).toLowerCase();
  return assignee === normalizedMember || (assignee.length === 0 && author === normalizedMember);
}

export function sortSpaceCutHandoffItems(
  items: readonly SpaceCutHandoffItem[],
): readonly SpaceCutHandoffItem[] {
  return [...items].sort((left, right) => {
    const leftDoneRank = left.status === "done" ? 1 : 0;
    const rightDoneRank = right.status === "done" ? 1 : 0;
    if (leftDoneRank !== rightDoneRank) {
      return leftDoneRank - rightDoneRank;
    }

    const leftUrgentRank = left.urgent ? 0 : 1;
    const rightUrgentRank = right.urgent ? 0 : 1;
    if (leftUrgentRank !== rightUrgentRank) {
      return leftUrgentRank - rightUrgentRank;
    }

    const leftWaitingRank = left.status === "waiting" ? 0 : 1;
    const rightWaitingRank = right.status === "waiting" ? 0 : 1;
    if (leftWaitingRank !== rightWaitingRank) {
      return leftWaitingRank - rightWaitingRank;
    }

    if (right.updatedAt !== left.updatedAt) {
      return right.updatedAt - left.updatedAt;
    }

    return left.id.localeCompare(right.id);
  });
}

export function summarizeSpaceCutStageCounts(
  items: readonly SpaceCutHandoffItem[],
): Readonly<Record<SpaceCutHandoffStage, number>> {
  const counts: Record<SpaceCutHandoffStage, number> = {
    storyboard: 0,
    line: 0,
    color: 0,
    bg3d: 0,
    lettering: 0,
    review: 0,
    done: 0,
  };

  for (const item of items) {
    if (item.status !== "done") {
      counts[item.toStage] += 1;
    }
  }

  return counts;
}

export function findBottleneckCutStage(
  counts: Readonly<Record<SpaceCutHandoffStage, number>>,
): SpaceCutHandoffStage | null {
  let worstStage: SpaceCutHandoffStage | null = null;
  let maxCount = SPACE_CUT_BOTTLENECK_THRESHOLD - 1;
  for (const stage of SPACE_CUT_HANDOFF_STAGES) {
    if (stage === "done") continue;
    if (counts[stage] > maxCount) {
      maxCount = counts[stage];
      worstStage = stage;
    }
  }
  return worstStage;
}

export function formatSpaceCutHandoffSummary(
  item: SpaceCutHandoffItem,
): string {
  const badge =
    item.status === "done"
      ? "[인계 완료]"
      : item.urgent
        ? "[긴급 인계]"
        : "[컷 인계]";
  const episode = collapseWhitespace(item.episodeLabel);
  const cut = collapseWhitespace(item.cutLabel);
  const targetLabel = episode.length > 0 ? `${episode} ${cut}` : cut;
  const stageTransition = `${spaceCutHandoffStageLabel(item.fromStage, "ko")} → ${spaceCutHandoffStageLabel(item.toStage, "ko")}`;
  const assignee = collapseWhitespace(item.assigneeName);
  const assigneeSegment = assignee.length > 0 ? ` (담당: ${assignee})` : "";
  const note = collapseWhitespace(item.note);
  const noteSegment = note.length > 0 ? ` — ${note}` : "";

  return `${badge} ${targetLabel} · ${stageTransition}${assigneeSegment}${noteSegment}`;
}

export function filterSpaceCutHandoffsByQuery(
  items: readonly SpaceCutHandoffItem[],
  rawQuery: string,
): readonly SpaceCutHandoffItem[] {
  const tokens = collapseWhitespace(rawQuery)
    .toLowerCase()
    .split(" ")
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return items;

  return items.filter((item) => {
    const haystack = [
      item.episodeLabel,
      item.cutLabel,
      item.cutLabel.replace(/^#/, ""),
      item.assigneeName,
      item.authorName,
      item.note,
      spaceCutHandoffStageLabel(item.fromStage, "ko"),
      spaceCutHandoffStageLabel(item.toStage, "ko"),
      spaceCutHandoffStageLabel(item.fromStage, "en"),
      spaceCutHandoffStageLabel(item.toStage, "en"),
    ]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}


export function formatSpaceCutElapsedBadge(
  updatedAt: number,
  nowMs = Date.now(),
  lang: "ko" | "en" = "ko",
): string {
  const elapsedMs = Math.max(0, resolveTimestamp(nowMs) - resolveTimestamp(updatedAt));
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return lang === "en" ? "just now" : "방금";
  if (minutes < 60) return lang === "en" ? `${minutes}m` : `${minutes}분 경과`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return lang === "en" ? `${hours}h` : `${hours}시간 경과`;
  const days = Math.floor(hours / 24);
  return lang === "en" ? `${days}d` : `${days}일 경과`;
}

export function countStaleSpaceCutHandoffs(
  items: readonly SpaceCutHandoffItem[],
  nowMs = Date.now(),
  staleThresholdMs = SPACE_CUT_STALE_THRESHOLD_MS,
): number {
  const resolvedNow = resolveTimestamp(nowMs);
  let count = 0;
  for (const item of items) {
    if (item.status === "done") continue;
    if (resolvedNow - item.updatedAt >= staleThresholdMs) {
      count += 1;
    }
  }
  return count;
}

export function formatSpaceCutEpisodeBriefMarkdown(
  items: readonly SpaceCutHandoffItem[],
  openReviewPinCount: number,
  lang: "ko" | "en" = "ko",
  nowMs = Date.now(),
): string {
  const sorted = sortSpaceCutHandoffItems(items);
  const active = sorted.filter((item) => item.status !== "done");
  const doneCount = sorted.length - active.length;
  const counts = summarizeSpaceCutStageCounts(sorted);
  const bottleneck = findBottleneckCutStage(counts);
  const staleCount = countStaleSpaceCutHandoffs(active, nowMs);

  if (lang === "en") {
    const lines = [
      "### Webtoon Cut Handoff Brief",
      `- Active cuts: ${active.length} · Done: ${doneCount} · Open review pins: ${openReviewPinCount}`,
    ];
    if (bottleneck) {
      lines.push(`- Bottleneck alert: ${spaceCutHandoffStageLabel(bottleneck, "en")} (${counts[bottleneck]} waiting)`);
    }
    if (staleCount > 0) {
      lines.push(`- Stale cuts (2h+ idle): ${staleCount}`);
    }
    const stageSummary = SPACE_CUT_HANDOFF_STAGES.filter((s) => s !== "done")
      .map((s) => `${spaceCutHandoffStageLabel(s, "en")} ${counts[s]}`)
      .join(" · ");
    lines.push(`- By stage: ${stageSummary}`);
    for (const item of active.slice(0, 12)) {
      const flag = item.urgent ? "[URGENT] " : "";
      const who = item.assigneeName.trim() ? ` (@${item.assigneeName.trim()})` : "";
      lines.push(`- [ ] ${flag}${item.episodeLabel} ${item.cutLabel}: ${spaceCutHandoffStageLabel(item.fromStage, "en")} → ${spaceCutHandoffStageLabel(item.toStage, "en")}${who}`);
    }
    return lines.join("\n");
  }

  const lines = [
    "### 웹툰 컷 공정 인계 브리핑",
    `- 진행·대기: ${active.length}건 · 완료: ${doneCount}건 · 미해결 검수 핀: ${openReviewPinCount}건`,
  ];
  if (bottleneck) {
    lines.push(`- 병목 주의: ${spaceCutHandoffStageLabel(bottleneck, "ko")} 대기 ${counts[bottleneck]}건`);
  }
  if (staleCount > 0) {
    lines.push(`- 장기 체류(2시간 이상): ${staleCount}건`);
  }
  const stageSummary = SPACE_CUT_HANDOFF_STAGES.filter((s) => s !== "done")
    .map((s) => `${spaceCutHandoffStageLabel(s, "ko")} ${counts[s]}`)
    .join(" · ");
  lines.push(`- 공정별 대기: ${stageSummary}`);
  for (const item of active.slice(0, 12)) {
    const flag = item.urgent ? "[긴급] " : "";
    const who = item.assigneeName.trim() ? ` (담당: ${item.assigneeName.trim()})` : "";
    const memo = item.note.trim() ? ` — ${item.note.trim()}` : "";
    lines.push(`- [ ] ${flag}${item.episodeLabel} ${item.cutLabel} · ${spaceCutHandoffStageLabel(item.fromStage, "ko")} → ${spaceCutHandoffStageLabel(item.toStage, "ko")}${who}${memo}`);
  }
  return lines.join("\n");
}
