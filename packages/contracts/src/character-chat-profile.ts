import { z } from "zod";

/** 웹 캐릭터 챗 프로필과 개인 계정 저장 API가 함께 사용하는 경계 계약. */
export const CHARACTER_CHAT_PROFILES_SERVER_PATH = "/api/me/character-chat-profiles";
export const CHARACTER_CHAT_PROFILE_LIMIT = 24;

const text = (max: number) => z.string().max(max);
const nullableText = (max: number) => z.string().max(max).nullable();

export const CharacterChatProfileSchema = z.object({
  id: z.string().min(1).max(80),
  characterName: text(40),
  workTitle: text(60),
  workSlug: nullableText(80),
  authorName: text(40),
  description: text(120),
  personality: text(600),
  speechStyle: text(300),
  worldview: text(1200),
  greeting: text(200),
  forbiddenTopics: z.array(text(40)).max(12),
  appearanceHint: text(200),
  avatarUrl: nullableText(500).refine(
    (value) =>
      value === null
      || value.startsWith("/")
      || value.startsWith("https://")
      || value.startsWith("http://"),
    "아바타 주소는 사이트 내 경로 또는 http(s) 주소만 허용해요.",
  ),
  canonSheetId: nullableText(80),
  chatEnabled: z.boolean(),
  isDemo: z.boolean(),
  ownerId: z.string().max(80).nullable().optional(),
  voice: z
    .object({
      voiceURI: z.string().max(300).nullable(),
      gender: z.enum(["female", "male", "neutral"]),
      rate: z.number().min(0.5).max(2),
      pitch: z.number().min(0.5).max(2),
    })
    .optional(),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
});

export type CharacterChatProfileRecord = z.infer<typeof CharacterChatProfileSchema>;

/** 삭제된 프로필의 tombstone. 다른 기기의 구본이 프로필을 되살리지 못하게 막는다. */
export const CharacterChatProfileTombstoneSchema = z.object({
  profileId: z.string().min(1).max(80),
  deletedAt: z.string().max(40),
});
export type CharacterChatProfileTombstone = z.infer<
  typeof CharacterChatProfileTombstoneSchema
>;
