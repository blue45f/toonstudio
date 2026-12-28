import { parseCreatorStoryDocument, type CreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";

import { resolveCreatorPublicationReaderPolicy } from "../workspace/creator-publication-reader";
import { creatorWorkHref } from "../publishing/showcase-links";
import { isStoredStoryCover } from "./story-workspace-cover";
import { assertStoryWorkspaceBudget, createStoryWorkspaceDocument, type StoryCloudBinding, type StoryWorkspaceDocument } from "./story-workspace-document";

import type { CreateWorkInput, UpdateWorkInput, WorkDetail, WorkSummary } from "@/platform/creator-client";
import { canShareCreatorWork } from "@/shared/lib/public-share-policy";
import { readCreatorCommunityMetadata } from "@/shared/lib/creator-community-publication-contract";

export interface StoryOperationScope {
  readonly signal: AbortSignal;
  readonly assertCurrent: () => void;
}

/** 공개 데이터는 허용한 필드로 새로 만들며 비공개 작업 문서를 펼치지 않는다. */
export function storyPublicationDocument(document: StoryWorkspaceDocument): CreatorStoryDocument {
  const story = parseCreatorStoryDocument({
    version: 1, body: document.canvasText, agentCategory: document.agentCategory, font: document.font,
    ...(document.cover ? { coverAltText: document.cover.altText } : {}),
  });
  if (!story) throw new Error("게시할 본문을 확인해 주세요. 본문은 1~200,000자, 공개 데이터는 1MB, 표지 설명은 1,000자 이하여야 합니다.");
  return story;
}

export function storyPublicationInputKey(document: StoryWorkspaceDocument): string {
  return JSON.stringify([document.canvases?.activeId ?? "main", document.title, document.canvasText, document.bodyRevision,
    document.agentCategory, document.font, document.cover, document.remixSource?.workId, document.provenance]);
}

function publicationCover(document: StoryWorkspaceDocument, workId?: string): string {
  if (!document.cover) return "";
  if (document.cover.kind === "upload") return document.cover.source;
  if (!workId || document.cover.workId !== workId || !isStoredStoryCover(document.cover.source, workId)) {
    throw new Error("이 표지는 다른 서버 작품에 연결되어 있습니다. 새 표지 파일을 선택하거나 표지를 제거한 뒤 저장해 주세요.");
  }
  return document.cover.source;
}

export function storyWorkInput(document: StoryWorkspaceDocument): CreateWorkInput;
export function storyWorkInput(document: StoryWorkspaceDocument, current: WorkDetail): UpdateWorkInput;
export function storyWorkInput(document: StoryWorkspaceDocument, current?: WorkDetail): CreateWorkInput | UpdateWorkInput {
  const title = document.title.trim();
  if (!title || title.length > 120) throw new Error("서버에 저장할 작품 제목을 1~120자로 입력해 주세요.");
  const community = readCreatorCommunityMetadata(current?.doc, { format: "cuttoon" });
  const content = {
    title, cover: publicationCover(document, current?.id),
    doc: { ...(current?.doc ?? {}), story: storyPublicationDocument(document),
      community: { ...community, provenance: document.provenance, ...(!current ? { altText: document.cover?.altText ?? "" } : {}) } },
  };
  return current ? content : { ...content, description: "", tags: [], format: "cuttoon", pages: [], status: "draft",
    ...(document.remixSource ? { remixFromId: document.remixSource.workId } : {}) };
}

export function assertOwnedStoryWork(work: WorkDetail, actorId: string): CreatorStoryDocument {
  if (!work.isOwner || work.author.id !== actorId) throw new Error("이 스토리를 저장하거나 게시할 소유자 권한이 없습니다.");
  const story = parseCreatorStoryDocument(work.doc.story);
  if (!story) throw new Error("이 작품은 지원하는 스토리 문서가 아닙니다. 기존 작품을 보존했습니다.");
  return story;
}

export function storyCloudBinding(work: WorkSummary, actorId: string): StoryCloudBinding {
  if (work.author.id !== actorId || !work.id || !Number.isSafeInteger(work.revision) || !work.revision || work.revision < 1) {
    throw new Error("서버 저장 응답의 소유자와 버전을 확인하지 못했습니다. 작품 목록에서 저장 상태를 확인해 주세요.");
  }
  return { actorId, workId: work.id, revision: work.revision };
}

export async function loadStoryRemix(workId: string, scope: StoryOperationScope): Promise<WorkDetail> {
  if (!workId.trim() || workId.length > 128) throw new Error("참조할 원작의 작품 ID를 확인해 주세요.");
  scope.assertCurrent();
  const { getWork } = await import("@/platform/creator-client");
  scope.assertCurrent();
  const work = await getWork(workId, scope.signal, { publicPreview: true });
  scope.assertCurrent();
  if (!parseCreatorStoryDocument(work.doc.story)) throw new Error("공개된 스토리 본문을 찾지 못했습니다.");
  if (!resolveCreatorPublicationReaderPolicy(work.doc).remixAllowed) throw new Error("원작자가 리메이크를 허용하지 않았습니다.");
  if (!canShareCreatorWork(work, resolveCreatorPublicationReaderPolicy(work.doc).directive)) throw new Error("현재 공개된 원작만 리메이크할 수 있습니다.");
  return work;
}

export function storyDocumentFromWork(work: WorkDetail, actorId: string | null, remix: boolean): StoryWorkspaceDocument {
  const source = parseCreatorStoryDocument(work.doc.story);
  if (!source) throw new Error("지원하는 스토리 본문이 없습니다.");
  const document = createStoryWorkspaceDocument(source.body);
  const cover = !remix && work.cover
    ? { kind: "stored" as const, workId: work.id, source: work.cover, altText: source.coverAltText ?? "" }
    : null;
  if (cover && !isStoredStoryCover(cover.source, work.id)) {
    throw new Error("서버 표지의 연결을 확인하지 못했습니다. 작품 관리에서 표지를 확인해 주세요. 서버 원본은 보존했습니다.");
  }
  return { ...document, title: remix ? `${work.title} 리메이크`.slice(0, 120) : work.title,
    agentCategory: source.agentCategory, font: source.font, cover,
    provenance: readCreatorCommunityMetadata(work.doc, { format: work.format }).provenance,
    cloudBinding: !remix && actorId ? storyCloudBinding(work, actorId) : null,
    remixSource: remix ? { workId: work.id, title: work.title, authorId: work.author.id, authorName: work.author.name }
      : work.remixFromId ? { workId: work.remixFromId, title: work.remixFromTitle ?? "원작", authorId: "", authorName: "" } : null,
  };
}

export async function saveStoryDraft(document: StoryWorkspaceDocument, actorId: string, scope: StoryOperationScope): Promise<WorkSummary> {
  if (!actorId) throw new Error("로그인한 뒤 서버에 저장할 수 있습니다.");
  scope.assertCurrent();
  // 최초 서버 저장에서 아직 모르는 작품 ID는 스키마상 최장 이스케이프 길이까지 예약한다.
  assertStoryWorkspaceBudget({ ...document, updatedAt: new Date().toISOString(),
    cloudBinding: { actorId, workId: document.cloudBinding?.workId ?? "\u0000".repeat(128), revision: Number.MAX_SAFE_INTEGER } });
  const { createWork, getWork, updateWork } = await import("@/platform/creator-client");
  scope.assertCurrent();
  const binding = document.cloudBinding;
  if (binding) {
    if (binding.actorId !== actorId) throw new Error("다른 계정의 서버 작품 연결입니다. 원본을 백업한 뒤 새 스토리에서 작업해 주세요.");
    const work = await getWork(binding.workId, scope.signal);
    scope.assertCurrent();
    assertOwnedStoryWork(work, actorId);
    if (work.id !== binding.workId || work.revision !== binding.revision) throw new Error("서버 작품의 버전이 바뀌었습니다. 현재 편집을 보존했습니다. 백업 후 최신 서버 작품을 다시 열어 주세요.");
    const result = await updateWork(binding.workId, { ...storyWorkInput(document, work), baseRevision: binding.revision }, scope.signal);
    scope.assertCurrent();
    const nextBinding = storyCloudBinding(result, actorId);
    if (nextBinding.workId !== binding.workId || nextBinding.revision <= binding.revision) throw new Error("서버의 새 저장 버전을 확인하지 못했습니다.");
    return result;
  }
  if (document.remixSource) await loadStoryRemix(document.remixSource.workId, scope);
  scope.assertCurrent();
  const result = await createWork(storyWorkInput(document), scope.signal);
  scope.assertCurrent();
  storyCloudBinding(result, actorId);
  return result;
}

export function storyPublicWorkHref(work: WorkDetail): string | null {
  const policy = resolveCreatorPublicationReaderPolicy(work.doc);
  if (!canShareCreatorWork(work, policy.directive)) return null;
  const publicSlug = policy.directive.visibility === "public" ? policy.directive.canonicalSlug.trim() : "";
  return creatorWorkHref(publicSlug || work.id);
}

export function storyEditorHref(workId: string, remix = false): string {
  return `/studio/${remix ? "remix" : "work"}/${encodeURIComponent(workId)}/stories`;
}
