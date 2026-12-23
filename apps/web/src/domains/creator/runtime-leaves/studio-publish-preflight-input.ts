/**
 * 게시 사전검사(preflight) 입력 조립 순수 헬퍼.
 * 패키지 내보내기(`studio-publish-package-export.ts`) 실행 경로는 버튼 클릭 시 지연 로딩한다.
 */
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { normalizePageReviewState } from "../studio-page-review";

import type { PageState } from "../project/page-state";
import type {
  StudioPublishAiProvenance,
  StudioPublishAiUsage,
  StudioPublishPreflightInput,
} from "../studio-publish-preflight";

/** 리뷰 스레드에서 편집 검수 카운트만 필요하다 — 구조 타입으로 결합을 줄인다. */
export interface StudioPublishEditorialThread {
  readonly resolved: boolean;
}

export interface StudioPublishPreflightSnapshot {
  readonly title: string;
  readonly tagsText: string;
  readonly publishAiUsage: StudioPublishAiUsage;
  readonly publishAiDisclosure: string;
  readonly commentThreads: readonly StudioPublishEditorialThread[];
}

export function collectStudioPublishPreflightProvenance(
  sourcePages: readonly PageState[]
): StudioPublishAiProvenance[] {
  return sourcePages.flatMap((page) =>
    page.elements.flatMap((element) => {
      const provenance: StudioPublishAiProvenance[] = [];
      if ("aiProvenance" in element && element.aiProvenance) {
        provenance.push({ ...element.aiProvenance, assetId: `render:${page.id}` });
      }
      if (element.type === "frame" && element.storyBeat?.textAiProvenance) {
        provenance.push({
          action: "other",
          assetId: `frame:${page.id}:${element.id}`,
          ...element.storyBeat.textAiProvenance,
        });
      }
      return provenance;
    })
  );
}

export function buildStudioPublishPreflightInput(
  snapshot: StudioPublishPreflightSnapshot,
  provenance: readonly StudioPublishAiProvenance[],
  sourcePages: readonly PageState[]
): StudioPublishPreflightInput {
  const { title, tagsText, publishAiUsage, publishAiDisclosure, commentThreads } = snapshot;
  return {
    title,
    tags: tagsText
      .split(/[,\s]+/)
      .map((tag) => tag.trim())
      .filter(Boolean),
    pages: sourcePages.map((page) => {
      const review = normalizePageReviewState(page.review);
      return {
        id: page.id,
        reviewStatus: review.status,
        reviewLocked: review.locked,
        images: [
          {
            id: `render:${page.id}`,
            fileName: `${page.id}.png`,
            mimeType: "image/png",
            width: studioPageCanvasWidth(page),
            height: page.canvasH,
            aiGenerated: page.elements.some(
              (element) => "aiProvenance" in element && element.aiProvenance?.action === "generated"
            ),
          },
        ],
      };
    }),
    aiContent: {
      usage: publishAiUsage,
      disclosure: publishAiDisclosure,
      provenance,
    },
    editorial: {
      openCommentThreads: commentThreads
        .filter((thread) => !thread.resolved).length,
    },
  };
}
