import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCanvasViewportStack } from "../canvas/read-studio-canvas-viewport-stack";
import { readStudioCuttoonEditorSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

import {
  STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED,
  STUDIO_RASTER_PUBLICATION_EXPERIMENT_TOKEN,
  STUDIO_RASTER_VERIFIED_RENDERER_HANDOFF_MOUNTED,
  isStudioAutomaticRasterPublicationEnabled,
} from "./studio-raster-publication-feature";

describe("automatic raster publication feature gate", () => {
  it("keeps publication deployment-gated after mounting the verified renderer handoff", () => {
    expect(STUDIO_RASTER_VERIFIED_RENDERER_HANDOFF_MOUNTED).toBe(true);
    expect(STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED).toBe(false);
    expect(isStudioAutomaticRasterPublicationEnabled({
      experimentToken: STUDIO_RASTER_PUBLICATION_EXPERIMENT_TOKEN,
      rendererHandoffMounted: false,
    })).toBe(false);
  });

  it("requires both the exact experiment token and a mounted renderer handoff", () => {
    expect(isStudioAutomaticRasterPublicationEnabled({
      experimentToken: undefined,
      rendererHandoffMounted: true,
    })).toBe(false);
    expect(isStudioAutomaticRasterPublicationEnabled({
      experimentToken: "true",
      rendererHandoffMounted: true,
    })).toBe(false);
    expect(isStudioAutomaticRasterPublicationEnabled({
      experimentToken: STUDIO_RASTER_PUBLICATION_EXPERIMENT_TOKEN,
      rendererHandoffMounted: true,
    })).toBe(true);
  });

  it("guards both draw promotion and raster history publication in the editor wiring", () => {
    const pageSource = readStudioCuttoonEditorSource();
    const transitionPublisherSource = readFileSync(new URL(
      "../studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher.ts",
      import.meta.url,
    ), "utf8");
    const viewportSource = readStudioCanvasViewportStack(import.meta.url, "../canvas/");
    const source = `${pageSource}\n${viewportSource}`;
    expect(source).toMatch(
      /!STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED\s*\|\|\s*!authorizedWorkAssetScopeId\s*\|\|\s*!studioAuthUserId\s*\|\|\s*!studioCrdtDocument/u
    );
    expect(source).toContain("const rasterActorId = studioAuthUserId");
    expect(source).toMatch(
      /STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED\s*&&\s*rasterWorkId\s*&&\s*rasterDocument\s*&&\s*rasterRuntime\s*&&\s*rasterActorId/u
    );
    // 히스토리 게시 가드는 분리된 게시자가 소유하며, 호스트는 실제 인증 사용자와 기능 플래그를 전달한다.
    expect(pageSource).toContain(
      'from "./studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher"'
    );
    expect(pageSource).toMatch(
      /createStudioCrdtTransitionPublisher\(\{\s*actorId:\s*studioAuthUserId,\s*automaticRasterPublicationEnabled:\s*STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED,/u
    );
    expect(transitionPublisherSource).toMatch(
      /if\s*\(input\.automaticRasterPublicationEnabled\s*&&\s*input\.actorId\)\s*\{\s*runtime\.publishRasterHistoryTransition\(\{/u
    );
    expect(source).toMatch(
      /STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED\s*&&\s*!masterEditMode/u
    );
    expect(source).toContain("<StudioRasterCrdtSurface");
    expect(source).toContain("studioRasterHiddenOperationIds.has(el.id)");
    expect(source).toContain("authorizedAuthorityKey={studioRasterAuthorizedAuthorityKey}");
    expect(source).toContain("StudioRasterServerAuthorityCoordinator");
    expect(source).toContain("authorizedRasterLogSha256: studioRasterAuthorizedLogSha256");
    expect(source).toContain("return barrier(10_000)");
    expect(source).toContain("revokeStudioRasterHandoffRef.current()");
    expect(source).toContain("projectStudioRasterOverlayElements({");
    expect(source).toContain("resolveStudioRasterHandoffProjection({");
    // 스테이지 캡처는 전부 권위 프레임 판독(래스터 핸드오프 해제 → 스테이지 재그리기 → 판독)을 거친다.
    // 호스트의 캡처 지점 4곳: captureAnimFrame, captureTimelineKeyframe,
    // sendCurrentPageToCompareReview(비교 검수로 보내기, 2026-10-15 6faf6cd5), saveElementAsEmeresLibraryItem.
    // 새 캡처 지점이 생기면 이 개수와 위 목록을 함께 갱신해 권위 프레임 경로를 우회하지 않게 한다.
    expect(source.match(/readStudioAuthoritativeStageFrame\(\{/gu)).toHaveLength(4);
    // 스포이트 색상 샘플링 전 해제도 별도로 구독한다.
    expect(source).toContain("rememberColor, revokeRasterHandoff: () => revokeStudioRasterHandoffRef.current()");
    expect(source.match(/revokeRasterHandoff: \(\) => revokeStudioRasterHandoffRef\.current\(\)/gu)).toHaveLength(5);
    // 마퀴 프리뷰는 임페러티브 Konva Rect 로 옮겨졌고, 게이트는 저빈도 활성 불리언만 본다.
    expect(source).toContain("userGuidesLength: userGuides.length");
    expect(source).toMatch(/input\.marqueeActive[\s\S]*?\|\|\s*input\.userGuidesLength\s*>\s*0/u);
  });
});
