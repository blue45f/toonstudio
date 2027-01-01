/**
 * 열린 Konva 2D 캔버스 문서와 지연 로드 확장 도구 패널을 잇는 초경량 React 컨텍스트.
 *
 * `import type`만 사용해 Studio 초기 정적 그래프(`studio-eager-graph`) 증가를 최소화한다.
 */
import { createContext, useContext } from "react";

import type { StudioShapedBalloon } from "../lettering/studio-shaped-balloon";
import type { StudioExpandedImportTargets } from "./StudioExpandedImportOptions";
import type { PageState } from "../project/page-state";
import type { StudioExpandedKnifeTarget } from "./StudioExpandedKnife";

export interface StudioLiveCanvasBridgeValue {
  readonly projectId: string;
  readonly documentTitleKo: string;
  readonly imports?: StudioExpandedImportTargets;
  readonly pages: readonly PageState[];
  /** 렌더 사이에 확정된 편집까지 포함하는 정본 페이지 읽기. */
  readonly readPages?: () => readonly PageState[];
  /** «적용»을 기다리는 채우기를 원고에 넣는다. 원고를 읽고 계획하기 전에 부르지 않으면 채운 색만 옛 자리에 남는다. */
  readonly settlePendingFill?: () => void;
  readonly currentPageId: string;
  readonly commitPages: (
    nextPages: PageState[],
    options?: { readonly bypassReviewLock?: boolean },
  ) => boolean;
  readonly setCurrentPageId?: (pageId: string) => void;
  /** 모양을 다듬은 말풍선을 보고 있는 자리에 넣고 대사를 바로 쓰게 한다. 넣지 못했으면 false다. */
  readonly addShapedBubble?: (balloon: StudioShapedBalloon) => boolean;
  /** 현재 원고에서만 유효한 레이어 선택과 쓰기 권한. */
  readonly warp?: {
    readonly selectedIds: readonly string[];
    readonly readOnly: boolean;
    readonly scope: string;
  };
  readonly knife?: StudioExpandedKnifeTarget | undefined;
  /** 현재 페이지의 타임라인만 열고 프레임이나 이력은 만들지 않는다. */
  readonly openAnimationTimeline?: () => void;
}

export const StudioLiveCanvasBridgeContext = createContext<StudioLiveCanvasBridgeValue | null>(
  null,
);

export function useStudioLiveCanvasBridge(): StudioLiveCanvasBridgeValue | null {
  return useContext(StudioLiveCanvasBridgeContext);
}
