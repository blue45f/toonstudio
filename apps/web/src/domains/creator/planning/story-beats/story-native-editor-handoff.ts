import { z } from "zod";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import { parseStudioWorkspaceRoute } from "../../project/workspace-route";
import { readStudioEpisodeDocumentTargets } from "../studio-episode-document-handoff";
import { withPlanningDocument } from "../studio-planning-document-store";
import { storyDocumentSchema, validateStoryDocument } from "./story-document-validation";
import type { PlotrDocumentState } from "./story-beat-types";
import { STORY_DOCUMENT_MAX_CHARS } from "./story-beat-device-store";
import { isStoryRasterDataUrl } from "./story-image-model";

const tokenSchema = z.string().uuid();
const handoffSchema = z.object({ token: tokenSchema, owner: z.string().min(1).max(256), projectId: z.string(), documentId: z.string(), createdAtIso: z.string().datetime(), document: storyDocumentSchema });
export type StoryNativeHandoff = Omit<z.infer<typeof handoffSchema>, "document"> & { readonly document: PlotrDocumentState };
export function storyHandoffOwner(): string { return getAuthUserId() ?? "guest"; }
function key(token: string) { return `story-native-handoff:${tokenSchema.parse(token)}`; }

const incompatibleHandoffParameters = ["version", "role", "id", "remix", "draft", "mode", "room", "storyHandoff"];

export function storyNativeTarget(href: string, projectId: string, storage: Storage = window.localStorage) {
  if (!href.startsWith("/studio/") || href.startsWith("//")) throw new Error("이 프로젝트의 기존 원고를 선택해 주세요.");
  const url = new URL(href, "https://toonstudio.invalid");
  if (incompatibleHandoffParameters.some((name) => url.searchParams.has(name))) {
    throw new Error("현재 편집할 수 있는 프로젝트 원고를 선택해 주세요.");
  }
  const route = parseStudioWorkspaceRoute({ pathname: url.pathname, search: url.search });
  if (!route.valid || route.projectId !== projectId || !route.documentId || !["canvas", "comic"].includes(route.surface)) throw new Error("인계 대상 원고의 소속을 확인하지 못했어요.");
  const target = readStudioEpisodeDocumentTargets(storage, projectId).documents.find((document) => document.id === route.documentId);
  if (!target || !route.documentWorkspace || !target.allowedWorkspaces.includes(route.documentWorkspace)) {
    throw new Error("대상 원고가 삭제·보관되었거나 편집할 수 없어요.");
  }
  return { target, url };
}

/** 이미지 해독 실패나 잘못된 치수는 기존 편집기에 들어가기 전에 거부한다. */
export async function verifyStoryHandoffImages(document: PlotrDocumentState, signal: AbortSignal): Promise<void> {
  for (const cut of document.cuts) {
    for (const source of [cut.generatedImage, ...(cut.sourceImages ?? [])]) {
      if (!source) continue;
      signal.throwIfAborted();
      if (!isStoryRasterDataUrl(source.dataUrl)) throw new Error("원본 이미지 형식을 확인하지 못했어요.");
      const image = new Image();
      image.src = source.dataUrl;
      try {
        await image.decode();
        signal.throwIfAborted();
        if (image.naturalWidth !== source.width || image.naturalHeight !== source.height) throw new Error("원본 이미지 치수가 저장 정보와 달라요.");
      } finally { image.src = ""; }
    }
  }
}

export async function prepareStoryNativeHandoff(document: PlotrDocumentState, href: string, signal: AbortSignal): Promise<string> {
  const valid = validateStoryDocument(document);
  if (!valid.cuts.length || valid.cuts.length > 200) throw new Error("2D 원고 인계는 1~200컷을 지원해요.");
  const owner = storyHandoffOwner();
  const { target, url } = storyNativeTarget(href, valid.projectId);
  await verifyStoryHandoffImages(valid, signal);
  signal.throwIfAborted();
  if (storyHandoffOwner() !== owner) throw new Error("계정이 바뀌어 인계를 중단했어요.");
  const handoff: StoryNativeHandoff = { token: crypto.randomUUID(), owner, projectId: valid.projectId, documentId: target.id, createdAtIso: new Date().toISOString(), document: valid };
  const raw = JSON.stringify(handoffSchema.parse(handoff));
  if (raw.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("인계 데이터가 커요. 원본을 내보낸 뒤 회차를 나눠 주세요.");
  const name = key(handoff.token);
  await withPlanningDocument("studio-plotr-workbenches", name, async (store) => {
    await store.set(name, raw);
    if (await store.get(name) !== raw) throw new Error("원고 인계 저장을 확인하지 못했어요.");
  });
  signal.throwIfAborted();
  if (storyHandoffOwner() !== owner) throw new Error("계정이 바뀌어 인계를 중단했어요.");
  storyNativeTarget(href, valid.projectId);
  url.searchParams.set("workspace", "draw");
  url.searchParams.set("storyHandoff", handoff.token);
  return `${url.pathname}${url.search}${url.hash}`;
}

export async function readStoryNativeHandoff(token: string, projectId: string, documentId: string, owner = storyHandoffOwner()): Promise<StoryNativeHandoff> {
  return withPlanningDocument("studio-plotr-workbenches", key(token), async (_store, raw) => {
    if (!raw || raw.length > STORY_DOCUMENT_MAX_CHARS) throw new Error("저장된 원본 인계를 찾지 못했어요.");
    const value = handoffSchema.parse(JSON.parse(raw));
    if (value.token !== token || value.owner !== owner || value.projectId !== projectId || value.document.projectId !== projectId || value.documentId !== documentId) throw new Error("이 계정·프로젝트·원고의 인계가 아니에요.");
    return value;
  });
}
