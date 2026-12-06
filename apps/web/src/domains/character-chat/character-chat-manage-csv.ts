import type { CharacterChatProfile } from "./character-chat-types";

export type CharacterChatVisibilityFilter = "all" | "open" | "private";

export interface CharacterChatManageSummarySnapshot {
  readonly sessionCount: number;
  readonly fanMessageCount: number;
  readonly characterMessageCount: number;
  readonly blockedCount: number;
  readonly lastActiveAt: string | null;
}

export function parseCharacterChatVisibilityFilter(
  raw: string | null,
): CharacterChatVisibilityFilter {
  if (raw === "open" || raw === "private") return raw;
  return "all";
}

export function escapeCharacterManageCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 팬 대화 원문을 일절 포함하지 않고 승인 캐논 메타데이터와 집계 요약만 CSV로 내보낸다. */
export function buildCharacterChatManageCsv(
  profiles: readonly CharacterChatProfile[],
  getSummary: (profileId: string) => CharacterChatManageSummarySnapshot,
): string {
  const rows: string[][] = [
    [
      "id",
      "characterName",
      "workTitle",
      "workSlug",
      "chatEnabled",
      "isDemo",
      "forbiddenTopics",
      "sessionCount",
      "fanMessageCount",
      "characterMessageCount",
      "blockedCount",
      "lastActiveAt",
    ],
  ];
  for (const profile of profiles) {
    const summary = getSummary(profile.id);
    rows.push([
      profile.id,
      profile.characterName,
      profile.workTitle,
      profile.workSlug ?? "",
      String(profile.chatEnabled),
      String(profile.isDemo),
      profile.forbiddenTopics.join(" | "),
      String(summary.sessionCount),
      String(summary.fanMessageCount),
      String(summary.characterMessageCount),
      String(summary.blockedCount),
      summary.lastActiveAt ?? "",
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCharacterManageCsvCell).join(",")).join("\r\n")}`;
}
