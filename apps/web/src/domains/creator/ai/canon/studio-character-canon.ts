import {
  CANON_NAME_MAX, CANON_APPEARANCE_MAX, CANON_OUTFIT_MAX,
  CANON_TAGS_MAX, CANON_TAG_MAX, CANON_USAGE_MAX,
  CHARACTER_CANON_DOCUMENT_VERSION, emptyCharacterCanonDocument,
  CanonWritingGuideSchema, type CanonWritingGuide, type CanonReferenceSource, type CharacterCanonSheet,
  type CanonPanelUsage, type CharacterCanonDocument,
} from "@toonstudio/contracts/studio-character-canon";

// 캐릭터 "캐논" 시트 — AI 만화 생성에서 매 패널마다 얼굴·의상이 바뀌는 문제를
// 막기 위해 캐릭터의 외모·의상·특징을 한 장의 시트로 고정해 두는 모델.
// 영속화·계정 동기화는 별도 저장 세션이 맡고 이 파일은 시트 편집·복구를 담당한다.
import { aiErrorText } from "../studio-ai-error-i18n-t4t5";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import { isRemovedBlockedAvatarThumbnail } from "./bundled-canon-avatars";

export {
  CANON_NAME_MAX, CANON_APPEARANCE_MAX, CANON_OUTFIT_MAX,
  CANON_TAGS_MAX, CANON_TAG_MAX, CANON_USAGE_MAX,
  CHARACTER_CANON_DOCUMENT_VERSION, CHARACTER_CANON_SERVER_PATH, emptyCharacterCanonDocument,
  type CanonWritingGuide, type CanonReferenceSource, type CharacterCanonSheet,
  type CanonPanelUsage, type CharacterCanonDocument,
} from "@toonstudio/contracts/studio-character-canon";

export const CHARACTER_CANON_STORAGE_KEY =
  "toonspectrum:studio-character-canon:v1";
export interface CanonSheetDraft {
  readonly name: string;
  readonly appearance: string;
  readonly outfit: string;
  readonly tags: readonly string[];
  readonly referenceImage: string | null;
  readonly referenceSource: CanonReferenceSource | null;
  readonly referenceLabel: string | null;
  readonly writingGuide?: CanonWritingGuide | null;
}

export class InvalidCanonWritingGuideError extends Error {
  constructor() {
    super("캐릭터 집필 가이드의 형식이나 길이를 확인해 주세요. 원문은 자르지 않았어요.");
    this.name = "InvalidCanonWritingGuideError";
  }
}

function readWritingGuide(value: unknown): CanonWritingGuide {
  const result = CanonWritingGuideSchema.safeParse(value);
  if (!result.success) throw new InvalidCanonWritingGuideError();
  return result.data;
}

export interface CanonStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function normalizeText(value: string, max: number): string {
  // 코드 포인트 기준으로 잘라 이모지 같은 서로게이트 쌍을 반으로 쪼개지 않는다(쪼개지면 AI 요청 본문이 거절될 수 있다).
  return [...value.normalize("NFKC").replace(/\s+/gu, " ").trim()].slice(0, max).join("").trim();
}

/** 저장할 때와 같은 태그 정규화(NFKC·중복 제거·개수와 길이 상한). AI 결과 태그도 같은 규칙을 쓴다. */
export function normalizeCanonTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    // 전각 '＃'도 '#'이 되도록 NFKC를 먼저 하고, 자르기 전에 앞의 '#'·공백을 떼어 '# 안경'과 '안경'을 한 태그로 본다.
    const normalized = normalizeText(tag.normalize("NFKC").replace(/^[\s#]+/u, ""), CANON_TAG_MAX);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= CANON_TAGS_MAX) break;
  }
  return result;
}

function normalizeReferenceImage(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://")
  ) {
    return trimmed;
  }
  return null;
}

function isReferenceSource(value: unknown): value is CanonReferenceSource {
  return (
    value === "upload" ||
    value === "avatar" ||
    value === "shaper" ||
    value === "url"
  );
}

/**
 * 권리 판정으로 서빙을 내린 아바타 썸네일을 레퍼런스로 든 시트는 이미지 파일이 없어
 * 깨진 이미지로 남는다. 이미지·출처·라벨을 함께 비워 레퍼런스 없는 시트로 되돌린다.
 */
function withoutRemovedBlockedReference(sheet: CharacterCanonSheet): CharacterCanonSheet {
  if (sheet.referenceImage === null || !isRemovedBlockedAvatarThumbnail(sheet.referenceImage)) return sheet;
  return { ...sheet, referenceImage: null, referenceSource: null, referenceLabel: null };
}

/** 폼 입력 검증 — 실패 사유를 사람이 읽을 수 있는 문장으로 돌려준다. */
export function validateCanonSheetDraft(
  draft: CanonSheetDraft,
): readonly string[] {
  const errors: string[] = [];
  if (!normalizeText(draft.name, CANON_NAME_MAX)) {
    errors.push(aiErrorText("studio.aiError.canon.nameRequired", "캐릭터 이름을 입력해 주세요."));
  }
  if (!normalizeText(draft.appearance, CANON_APPEARANCE_MAX)) {
    errors.push(aiErrorText("studio.aiError.canon.appearanceRequired", "외모 설명을 입력해 주세요. 얼굴·머리·체형이 드러나면 좋아요."));
  }
  if (draft.writingGuide != null && !CanonWritingGuideSchema.safeParse(draft.writingGuide).success) {
    errors.push(aiErrorText("studio.aiError.canon.writingGuideInvalid", "집필 가이드의 형식이나 길이를 확인해 주세요. 원문을 줄이거나 삭제하지 않고 초안을 유지했어요."));
  }
  return errors;
}

export function buildCharacterCanonSheet(
  draft: CanonSheetDraft,
  options: { readonly id?: string; readonly now?: string } = {},
): CharacterCanonSheet {
  const now = options.now ?? new Date().toISOString();
  return withoutRemovedBlockedReference({
    id: options.id ?? createSecureRandomUuid(),
    name: normalizeText(draft.name, CANON_NAME_MAX),
    appearance: normalizeText(draft.appearance, CANON_APPEARANCE_MAX),
    outfit: normalizeText(draft.outfit, CANON_OUTFIT_MAX),
    tags: normalizeCanonTags(draft.tags),
    referenceImage: normalizeReferenceImage(draft.referenceImage),
    referenceSource: isReferenceSource(draft.referenceSource)
      ? draft.referenceSource
      : null,
    referenceLabel: draft.referenceLabel
      ? normalizeText(draft.referenceLabel, 60)
      : null,
    ...(draft.writingGuide == null ? {} : { writingGuide: readWritingGuide(draft.writingGuide) }),
    createdAt: now,
    updatedAt: now,
  });
}

export function touchCharacterCanonSheet(
  sheet: CharacterCanonSheet,
  draft: CanonSheetDraft,
  now: string = new Date().toISOString(),
): CharacterCanonSheet {
  return {
    ...buildCharacterCanonSheet({ ...draft, writingGuide: draft.writingGuide === undefined ? sheet.writingGuide : draft.writingGuide }, { id: sheet.id, now }),
    createdAt: sheet.createdAt,
    updatedAt: now,
  };
}

function normalizeSheet(value: unknown): CharacterCanonSheet | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id) return null;
  return withoutRemovedBlockedReference({
    id: record.id,
    name: normalizeText(String(record.name ?? ""), CANON_NAME_MAX),
    appearance: normalizeText(
      String(record.appearance ?? ""),
      CANON_APPEARANCE_MAX,
    ),
    outfit: normalizeText(String(record.outfit ?? ""), CANON_OUTFIT_MAX),
    tags: normalizeCanonTags(
      Array.isArray(record.tags) ? record.tags.map(String) : [],
    ),
    referenceImage: normalizeReferenceImage(
      typeof record.referenceImage === "string" ? record.referenceImage : null,
    ),
    referenceSource: isReferenceSource(record.referenceSource)
      ? record.referenceSource
      : null,
    referenceLabel:
      typeof record.referenceLabel === "string" && record.referenceLabel
        ? normalizeText(record.referenceLabel, 60)
        : null,
    ...(record.writingGuide == null ? {} : { writingGuide: readWritingGuide(record.writingGuide) }),
    createdAt:
      typeof record.createdAt === "string"
        ? record.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof record.updatedAt === "string"
        ? record.updatedAt
        : new Date().toISOString(),
  });
}

function normalizeUsage(value: unknown): CanonPanelUsage | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id) return null;
  if (typeof record.characterId !== "string" || !record.characterId) return null;
  return {
    id: record.id,
    characterId: record.characterId,
    sessionId: typeof record.sessionId === "string" ? record.sessionId : "",
    sessionLabel:
      typeof record.sessionLabel === "string" ? record.sessionLabel : "",
    panelIndex:
      Number.isInteger(record.panelIndex) && Number(record.panelIndex) >= 0
        ? Number(record.panelIndex)
        : 0,
    panelSummary:
      typeof record.panelSummary === "string" ? record.panelSummary : "",
    injectedAt:
      typeof record.injectedAt === "string"
        ? record.injectedAt
        : new Date().toISOString(),
  };
}

/** 깨진 localStorage 값에서도 최대한 복구하는 관대한 파서. */
export function parseCharacterCanonDocument(
  raw: string | null,
): CharacterCanonDocument {
  if (!raw) return emptyCharacterCanonDocument();
  try {
    const value = JSON.parse(raw) as {
      readonly sheets?: unknown;
      readonly usage?: unknown;
    };
    const sheets = Array.isArray(value.sheets)
      ? value.sheets
          .map(normalizeSheet)
          .filter((sheet): sheet is CharacterCanonSheet => sheet !== null)
      : [];
    const usage = Array.isArray(value.usage)
      ? value.usage
          .map(normalizeUsage)
          .filter((entry): entry is CanonPanelUsage => entry !== null)
          .slice(-CANON_USAGE_MAX)
      : [];
    return { version: CHARACTER_CANON_DOCUMENT_VERSION, sheets, usage };
  } catch (error) {
    if (error instanceof InvalidCanonWritingGuideError) throw error;
    return emptyCharacterCanonDocument();
  }
}

export function loadCharacterCanonDocument(
  storage: CanonStorage,
): CharacterCanonDocument {
  try {
    return parseCharacterCanonDocument(
      storage.getItem(CHARACTER_CANON_STORAGE_KEY),
    );
  } catch (error) {
    if (error instanceof InvalidCanonWritingGuideError) throw error;
    return emptyCharacterCanonDocument();
  }
}

export function saveCharacterCanonDocument(
  storage: CanonStorage,
  document: CharacterCanonDocument,
): void {
  try {
    storage.setItem(CHARACTER_CANON_STORAGE_KEY, JSON.stringify(document));
  } catch {
    // 용량 초과 같은 쓰기 실패는 조용히 무시 — 메모리 상태는 유지된다.
  }
}

/**
 * 두 캐논 문서를 어느 쪽 데이터도 버리지 않고 합친다 — 비동기 하이드레이션이
 * 끝나기 전에 사용자가 먼저 편집한 경우의 경쟁 해소용이다. 시트는 id가 겹치면
 * overlay(나중 문서)가 이기고, 사용 기록은 id로 중복을 제거한 뒤 시간순으로
 * 상한을 유지한다. 삭제 전파는 하지 않는다(병합으로 삭제가 되살아날 수 있는
 * 쪽이, 편집 자체가 사라지는 쪽보다 안전하기 때문이다).
 */
export function mergeCharacterCanonDocuments(
  base: CharacterCanonDocument,
  overlay: CharacterCanonDocument,
): CharacterCanonDocument {
  const overlaySheetIds = new Set(overlay.sheets.map((sheet) => sheet.id));
  const sheets = [
    ...base.sheets.filter((sheet) => !overlaySheetIds.has(sheet.id)),
    ...overlay.sheets,
  ];
  const usageById = new Map<string, CanonPanelUsage>();
  for (const entry of [...base.usage, ...overlay.usage]) {
    usageById.set(entry.id, entry);
  }
  const usage = [...usageById.values()]
    .sort((left, right) => left.injectedAt.localeCompare(right.injectedAt))
    .slice(-CANON_USAGE_MAX);
  return { version: CHARACTER_CANON_DOCUMENT_VERSION, sheets, usage };
}

export function upsertCharacterCanonSheet(
  document: CharacterCanonDocument,
  sheet: CharacterCanonSheet,
): CharacterCanonDocument {
  const sheets = document.sheets.some((entry) => entry.id === sheet.id)
    ? document.sheets.map((entry) => (entry.id === sheet.id ? sheet : entry))
    : [...document.sheets, sheet];
  return { ...document, sheets };
}

export function removeCharacterCanonSheet(
  document: CharacterCanonDocument,
  sheetId: string,
): CharacterCanonDocument {
  return {
    ...document,
    sheets: document.sheets.filter((sheet) => sheet.id !== sheetId),
    usage: document.usage.filter((entry) => entry.characterId !== sheetId),
  };
}

export function characterCanonSheetById(
  document: CharacterCanonDocument,
  sheetId: string,
): CharacterCanonSheet | null {
  return document.sheets.find((sheet) => sheet.id === sheetId) ?? null;
}

/**
 * 패널에 캐논을 주입했다는 기록을 남긴다.
 * 같은 캐릭터·세션·패널의 중복 기록은 최신 것으로 교체하고, 전체 상한을 유지한다.
 */
export function recordCanonPanelUsage(
  document: CharacterCanonDocument,
  record: Omit<CanonPanelUsage, "id"> & { readonly id?: string },
): CharacterCanonDocument {
  const entry: CanonPanelUsage = {
    id: record.id ?? createSecureRandomUuid(),
    ...record,
  };
  const usage = document.usage
    .filter(
      (existing) =>
        !(
          existing.characterId === entry.characterId &&
          existing.sessionId === entry.sessionId &&
          existing.panelIndex === entry.panelIndex
        ),
    )
    .concat(entry)
    .slice(-CANON_USAGE_MAX);
  return { ...document, usage };
}

export function canonPanelUsageForCharacter(
  document: CharacterCanonDocument,
  characterId: string,
): CanonPanelUsage[] {
  return document.usage
    .filter((entry) => entry.characterId === characterId)
    .sort((left, right) => right.injectedAt.localeCompare(left.injectedAt));
}
