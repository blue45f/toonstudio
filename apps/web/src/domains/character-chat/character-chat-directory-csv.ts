import {
  DEFAULT_PERSONA_TONE,
  DEFAULT_SPOILER_FENCE,
  PERSONA_TONE_OPTIONS,
  SPOILER_FENCE_OPTIONS,
  type PersonaToneId,
  type SpoilerFenceId,
} from "./character-chat-scene-starter";
import type { CharacterChatProfile } from "./character-chat-types";

export function parseCharacterChatGuardParams(searchParams: URLSearchParams): {
  readonly query: string;
  readonly spoilerFence: SpoilerFenceId;
  readonly personaTone: PersonaToneId;
} {
  const query = (searchParams.get("q") ?? "").slice(0, 120);
  const rawFence = searchParams.get("fence");
  const rawTone = searchParams.get("tone");
  const spoilerFence = SPOILER_FENCE_OPTIONS.some((opt) => opt.id === rawFence)
    ? (rawFence as SpoilerFenceId)
    : DEFAULT_SPOILER_FENCE;
  const personaTone = PERSONA_TONE_OPTIONS.some((opt) => opt.id === rawTone)
    ? (rawTone as PersonaToneId)
    : DEFAULT_PERSONA_TONE;
  return { query, spoilerFence, personaTone };
}

export function escapeCharacterChatCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 공개 캐릭터 캐논 디렉터리와 스포일러 안전선·발화 톤 설정을 UTF-8 BOM CSV로 직렬화한다. */
export function buildCharacterChatDirectoryCsv(
  profiles: readonly CharacterChatProfile[],
  spoilerFence: SpoilerFenceId,
  personaTone: PersonaToneId,
): string {
  const rows: string[][] = [
    [
      "id",
      "characterName",
      "workTitle",
      "workSlug",
      "authorName",
      "isDemo",
      "forbiddenTopicCount",
      "spoilerFence",
      "personaTone",
    ],
  ];
  for (const profile of profiles) {
    rows.push([
      profile.id,
      profile.characterName,
      profile.workTitle,
      profile.workSlug ?? "",
      profile.authorName,
      String(profile.isDemo),
      String(profile.forbiddenTopics.length),
      spoilerFence,
      personaTone,
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeCharacterChatCsvCell).join(",")).join("\r\n")}`;
}
