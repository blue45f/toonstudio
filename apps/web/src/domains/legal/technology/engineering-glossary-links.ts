import type { LocalizedText } from "./engineering-story-content";
import { ENGINEERING_REFERENCES, type EngineeringReference } from "./engineering-story-deep-dive-content";
import {
  PUBLISHED_ENGINEERING_CHAPTERS,
  PUBLISHED_ENGINEERING_GUIDES,
} from "./engineering-story-published-content";
import type { StoryDatasetPayload } from "./engineering-technology-loader";

/**
 * 용어집 ‘더 읽기’ 링크의 실제 도착지.
 * 용어가 가리키는 id는 제작 스토리 챕터·적용 가이드·참고 자료 중 하나이며, 각 페이지의 앵커로 연결한다.
 * 같은 id가 여러 곳에 있으면 스토리 → 가이드 → 참고 자료 순서로 먼저 찾은 곳을 쓴다.
 */

export type GlossaryLinkPage = "story" | "guides" | "references";

export interface GlossaryLinkTarget {
  readonly id: string;
  readonly page: GlossaryLinkPage;
  readonly href: string;
  readonly title: LocalizedText;
}

export const GLOSSARY_LINK_PAGE_LABELS: Record<GlossaryLinkPage, LocalizedText> = {
  story: { ko: "스토리", en: "Story" },
  guides: { ko: "가이드", en: "Guide" },
  references: { ko: "참고", en: "Reference" },
};

function registerTarget(
  targets: Map<string, GlossaryLinkTarget>,
  page: GlossaryLinkPage,
  id: string,
  title: LocalizedText,
): void {
  if (targets.has(id)) return;
  targets.set(id, { id, page, href: `/about/technology/${page}#${id}`, title });
}

export function buildGlossaryLinkMap(input: {
  readonly chapters: readonly { readonly id: string; readonly title: LocalizedText }[];
  readonly guides: readonly { readonly id: string; readonly title: LocalizedText }[];
  readonly references: readonly Pick<EngineeringReference, "id" | "title">[];
}): ReadonlyMap<string, GlossaryLinkTarget> {
  const targets = new Map<string, GlossaryLinkTarget>();
  for (const chapter of input.chapters) registerTarget(targets, "story", chapter.id, chapter.title);
  for (const guide of input.guides) registerTarget(targets, "guides", guide.id, guide.title);
  for (const reference of input.references) {
    registerTarget(targets, "references", reference.id, { ko: reference.title, en: reference.title });
  }
  return targets;
}

export function buildGlossaryLinkMapFromStory(
  story: Pick<StoryDatasetPayload, "chapters" | "deepDiveChapters" | "advancedChapters" | "followupChapters" | "guides" | "deepDiveGuides" | "advancedGuides" | "references">,
): ReadonlyMap<string, GlossaryLinkTarget> {
  return buildGlossaryLinkMap({
    chapters: [...story.chapters, ...story.deepDiveChapters, ...story.advancedChapters, ...story.followupChapters],
    guides: [...story.guides, ...story.deepDiveGuides, ...story.advancedGuides],
    references: story.references,
  });
}

const TARGETS = buildGlossaryLinkMap({
  chapters: PUBLISHED_ENGINEERING_CHAPTERS,
  guides: PUBLISHED_ENGINEERING_GUIDES,
  references: ENGINEERING_REFERENCES,
});

export function resolveGlossaryLink(id: string): GlossaryLinkTarget | undefined {
  return TARGETS.get(id);
}
