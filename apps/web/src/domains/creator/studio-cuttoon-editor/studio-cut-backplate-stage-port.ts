/**
 * 컷 백플레이트용 스테이지 포트 — 편집기가 캐릭터 셰이퍼(지연 로드)에 원고 스테이지를 빌려주는 좁은 창구.
 *
 * 편집기 쪽은 이 컨텍스트에 "지금 스테이지·문서 기하·다시 여는 컷 요소"를 읽는 함수만 둔다. 평탄화
 * (요소 숨김·부분 캡처) 코드는 셰이퍼 쪽 지연 모듈이 갖고 있어 Studio 첫 청크에 들어가지 않는다.
 * 포트는 읽기 전용이다: 문서를 바꾸지 않고, 캡처 결과는 셰이퍼 화면에만 쓰이며 저장·전송되지 않는다.
 */
import { createContext } from "react";

import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";

export interface StudioCutBackplateTargetElement {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation?: number;
  /** 컷 PNG(data URL). 원래 픽셀 크기를 읽는 데 쓴다. */
  readonly src?: string;
}

export interface StudioCutBackplateDocumentGeometry {
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly effectiveScale: number;
}

export interface StudioCutBackplateStagePort {
  /** 지금 마운트된 원고 스테이지(Konva). 없으면 null. */
  readonly stage: () => unknown;
  readonly geometry: () => StudioCutBackplateDocumentGeometry;
  /** 셰이퍼를 연 연결 컷 이미지 요소. 새로 만들기면 null. */
  readonly targetElement: () => StudioCutBackplateTargetElement | null;
}

export const StudioCutBackplateStageContext = createContext<StudioCutBackplateStagePort | null>(null);

/** 편집기 세션에서 포트가 읽는 부분. 렌더마다 바뀌는 세션은 getter 로 늦게 읽는다. */
export interface StudioCutBackplateSessionSlice {
  readonly stageRef: { readonly current: unknown };
  readonly activePage: { readonly canvasW?: number };
  readonly canvasH: number;
  readonly effScale: number;
  readonly elementById: ReadonlyMap<string, { readonly type: string } & Partial<StudioCutBackplateTargetElement>>;
  readonly poserInitialElementId?: string;
}

export function createStudioCutBackplateStagePort(
  read: () => StudioCutBackplateSessionSlice,
): StudioCutBackplateStagePort {
  return {
    stage: () => read().stageRef.current ?? null,
    geometry: () => {
      const session = read();
      return { documentWidth: studioPageCanvasWidth(session.activePage), documentHeight: session.canvasH, effectiveScale: session.effScale };
    },
    targetElement: () => {
      const session = read();
      const id = session.poserInitialElementId;
      const element = id ? session.elementById.get(id) : undefined;
      if (!id || !element || element.type !== "image") return null;
      const { x, y, width, height } = element;
      if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number"
        || ![x, y, width, height].every(Number.isFinite)) return null;
      return {
        id, x, y, width, height,
        rotation: typeof element.rotation === "number" ? element.rotation : 0,
        src: typeof element.src === "string" ? element.src : undefined,
      };
    },
  };
}
