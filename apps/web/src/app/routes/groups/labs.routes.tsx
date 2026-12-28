import { studioRoutePath } from "@/domains/creator/workspace/route-registry";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { defineAppRoutes } from "../app-route-definition";
import { AnchorLabPage, BranchingCuttoonLabPage } from "./creator-route-pages";

const InteractivePictureBookReader = lazyRetry(
  () =>
    import("@/domains/creator/picture-book/InteractivePictureBookReader").then((module) => ({
      default: module.InteractivePictureBookReader,
    })),
  "InteractivePictureBookReader",
);

const PublicBranchingWebtoonReader = lazyRetry(
  () =>
    import("@/domains/creator/branching-reader/PublicBranchingWebtoonReader").then((module) => ({
      default: module.PublicBranchingWebtoonReader,
    })),
  "PublicBranchingWebtoonReader",
);

/**
 * Labs·experimental 독립 화면의 경로. 주 내비게이션과 색인에서 빼 둔 실험 화면이라 창작 묶음과 따로 둔다.
 * 배열 순서가 매칭 우선순위를 정하므로 app-routes.tsx 에서 `/studio/*` 와일드카드를 가진 creatorRoutes 보다 앞에 합친다.
 * id 는 공간 캠퍼스 바인딩(shared/lib/spatial-campus/campus-bindings.ts)이 참조하는 안정 식별자라 그대로 둔다.
 */
export const labsRoutes = defineAppRoutes([
  // 캐릭터 앵커 연구실: 정/반측 턴테이블 앵커 세트와 후보 이미지의 휴리스틱 참고 점수. 편집기 호스트에 연결하지 않는다.
  { id: "creator-studio-anchor-lab", path: studioRoutePath("anchor-lab"), element: <AnchorLabPage /> },

  // 분기형 컷툰 실험. 설명은 docs/features/branching-cuttoon.md.
  { id: "creator-studio-branching-cuttoon", path: "/studio/branching-cuttoon", element: <BranchingCuttoonLabPage /> },

  // 인터랙티브 그림책 공개 독자 리더(비인증 GET /studio-branching/public/:graphId 소비).
  { id: "labs-picture-book-reader", path: "/read/picture-book/:graphId", element: <InteractivePictureBookReader /> },

  // 공개 분기형 웹툰·2.5D 세로 스크롤 리더(비인증 GET /studio-branching/public/:graphId 또는 ?preview=local).
  { id: "labs-branching-reader", path: "/read/branching/:graphId", element: <PublicBranchingWebtoonReader /> },
]);
