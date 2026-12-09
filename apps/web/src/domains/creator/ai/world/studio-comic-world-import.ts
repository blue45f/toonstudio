import { StudioComicWorldDocumentSchema, type StudioComicWorldDocument, type StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import type { StudioLoreEntry, StudioWorldLore } from "../../planning/studio-world-lore";

export function createStudioComicWorldPlace(patch: Partial<StudioComicWorldPlace> = {}): StudioComicWorldPlace {
  const now = new Date().toISOString();
  return { id: createSecureRandomUuid(), instanceId: createSecureRandomUuid(), name: "", aliases: [], description: "",
    visualAnchors: [], referenceImage: null, rightsStatus: "review_required", canSendToExternalProvider: false,
    active: true, locked: false, revision: 1, createdAt: now, updatedAt: now, ...patch };
}

/** 프로젝트 로어는 읽기 원본으로 남기고, 명시적으로 고른 장소·규칙의 사본만 가져온다. */
export function importStudioComicWorldLore(document: StudioComicWorldDocument, lore: StudioWorldLore,
  selectedIds: readonly string[], workId?: string | null): StudioComicWorldDocument {
  const selected = new Set(selectedIds);
  const entries = lore.entries.filter(entry => selected.has(entry.id) && entry.status !== "deprecated" && entry.status !== "quarantined"
    && (!entry.appliesToWorkIds.length || Boolean(workId && entry.appliesToWorkIds.includes(workId))));
  const places = entries.filter(entry => entry.kind === "place").map(entry => createStudioComicWorldPlace({
    name: entry.name, aliases: [...entry.aliases], description: [entry.summary, entry.details].filter(Boolean).join("\n\n"),
  }));
  const rules = entries.filter(entry => entry.kind === "rule").map(entry => ({ id: createSecureRandomUuid(),
    text: [entry.name, entry.summary, entry.details].filter(Boolean).join("\n"), active: false }));
  return validateImport({ version: 1, places: [...document.places, ...places], rules: [...document.rules, ...rules] });
}

export function comicWorldLoreCandidates(lore: StudioWorldLore, workId?: string | null): readonly StudioLoreEntry[] {
  return lore.entries.filter(entry => (entry.kind === "place" || entry.kind === "rule")
    && entry.status !== "deprecated" && entry.status !== "quarantined"
    && (!entry.appliesToWorkIds.length || Boolean(workId && entry.appliesToWorkIds.includes(workId))));
}

/** 기기 자료를 계정에 자동 합치지 않는다. 가져온 사본은 권리 확인부터 다시 받는다. */
export function importStudioComicWorldDevice(document: StudioComicWorldDocument, source: StudioComicWorldDocument): StudioComicWorldDocument {
  return validateImport({ version: 1, places: [...document.places, ...source.places.map(place => createStudioComicWorldPlace({
    name: place.name, aliases: [...place.aliases], description: place.description,
    visualAnchors: [...place.visualAnchors], referenceImage: place.referenceImage, active: place.active,
  }))], rules: [...document.rules, ...source.rules.map(rule => ({ ...rule, id: createSecureRandomUuid(), active: false }))] });
}

function validateImport(document: StudioComicWorldDocument): StudioComicWorldDocument {
  const result = StudioComicWorldDocumentSchema.safeParse(document);
  if (!result.success) throw new Error("가져올 자료가 장소 64개·별칭 8개·규칙 32개 또는 글자 수 한도를 넘어요. 원본에서 항목을 나누거나 필요한 항목만 선택해 주세요. 일부를 잘라서 가져오지 않았어요.");
  return result.data;
}

export async function readStudioComicWorldProjectLore(nativeProjectId: string): Promise<StudioWorldLore> {
  if (!nativeProjectId.trim()) throw new Error("기획 프로젝트를 먼저 선택해 주세요.");
  const { readStudioWorldLore } = await import("../../planning/studio-world-lore-store");
  const lore = readStudioWorldLore(localStorage, nativeProjectId);
  if (!lore) throw new Error("이 기획 프로젝트에 저장된 장소·규칙이 없거나 자료를 읽지 못했어요.");
  return lore;
}
