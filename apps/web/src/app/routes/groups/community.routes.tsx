import { defineAppRoutes } from "../app-route-definition";
import { resolveBreadcrumbTrail } from "../route-breadcrumb";
import { CollaborateWorkspaceRedirect } from "./collaborate-workspace-redirect";

import { withRouteBreadcrumb } from "@/app/components/breadcrumb";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { PageIntro } from "@/shared/components/page-intro/PageIntro";

const ReviewsPage = lazyRetry(
  () => import("@/domains/community/ReviewsPage").then((m) => ({ default: m.ReviewsPage })),
  "ReviewsPage",
);
const CreationSharePage = lazyRetry(
  () => import("@/domains/community/CreationSharePage").then((m) => ({ default: m.CreationSharePage })),
  "CreationSharePage",
);
const CommunityPage = lazyRetry(
  () => import("@/domains/community/CommunityPage").then((m) => ({ default: m.CommunityPage })),
  "CommunityPage",
);
const CommunityScopePage = lazyRetry(
  () => import("@/domains/community/CommunityPage").then((m) => ({ default: m.CommunityScopePage })),
  "CommunityScopePage",
);
const CommunityEventsPage = lazyRetry(
  () => import("@/domains/community/CommunityEventsPage").then((m) => ({ default: m.CommunityEventsPage })),
  "CommunityEventsPage",
);
const CommunityParticipationRoute = lazyRetry(
  () => import("./community-participation-route"),
  "CommunityParticipationRoute",
);
const CafesPage = lazyRetry(
  () => import("@/domains/community/CafesPage").then((m) => ({ default: m.CafesPage })),
  "CafesPage",
);
const CafeDetailPage = lazyRetry(
  () => import("@/domains/community/CafeDetailPage").then((m) => ({ default: m.CafeDetailPage })),
  "CafeDetailPage",
);
const CafeManagePage = lazyRetry(
  () => import("@/domains/community/CafeManagePage").then((m) => ({ default: m.CafeManagePage })),
  "CafeManagePage",
);
const CommunityPostPage = lazyRetry(
  () => import("@/domains/community/CommunityPostPage").then((m) => ({ default: m.CommunityPostPage })),
  "CommunityPostPage",
);
const PencafePage = lazyRetry(
  () => import("@/domains/community/PencafePage").then((m) => ({ default: m.PencafePage })),
  "PencafePage",
);
const TimelapseGalleryPage = lazyRetry(
  () => import("@/domains/community/TimelapseGalleryPage").then((m) => ({ default: m.TimelapseGalleryPage })),
  "TimelapseGalleryPage",
);
const PromotionBoardPage = lazyRetry(
  () => import("@/domains/promotion/PromotionBoardPage").then((m) => ({ default: m.PromotionBoardPage })),
  "PromotionBoardPage",
);
const PromotionEditorPage = lazyRetry(
  () => import("@/domains/promotion/PromotionEditorPage").then((m) => ({ default: m.PromotionEditorPage })),
  "PromotionEditorPage",
);
const PromotionPostPage = lazyRetry(
  () => import("@/domains/promotion/PromotionPostPage").then((m) => ({ default: m.PromotionPostPage })),
  "PromotionPostPage",
);
const PromotionModerationPage = lazyRetry(
  () => import("@/domains/promotion/PromotionModerationPage").then((m) => ({ default: m.PromotionModerationPage })),
  "PromotionModerationPage",
);

const CollaborationBoardPage = lazyRetry(() => import("@/domains/collaboration/CollaborationBoardPage").then((m) => ({ default: m.CollaborationBoardPage })), "CollaborationBoardPage");
const CollaborationEditorPage = lazyRetry(() => import("@/domains/collaboration/CollaborationEditorPage").then((m) => ({ default: m.CollaborationEditorPage })), "CollaborationEditorPage");
const CollaborationPostPage = lazyRetry(() => import("@/domains/collaboration/CollaborationPostPage").then((m) => ({ default: m.CollaborationPostPage })), "CollaborationPostPage");
const CollaborationModerationPage = lazyRetry(() => import("@/domains/collaboration/CollaborationModerationPage").then((m) => ({ default: m.CollaborationModerationPage })), "CollaborationModerationPage");

const CreatorCareerGalleryPage = lazyRetry(() => import("@/domains/collaboration/hiring/CreatorCareerPanel").then((m) => ({ default: m.CreatorCareerGalleryPage })), "CreatorCareerGalleryPage");

const HiringWorkspacePage = lazyRetry(() => import("@/domains/collaboration/hiring/HiringWorkspacePage").then((m) => ({ default: m.HiringWorkspacePage })), "HiringWorkspacePage");

const HiringPositionsPage = lazyRetry(() => import("@/domains/collaboration/hiring/HiringPositionsPage").then((m) => ({ default: m.HiringPositionsPage })), "HiringPositionsPage");

export const communityRoutes = defineAppRoutes([
  { id: "collaboration-board", path: "/collaborate", element: <CollaborationBoardPage /> },
  { id: "collaboration-positions", path: "/collaborate/positions", element: <HiringPositionsPage /> },
  { id: "collaboration-career-gallery", path: "/collaborate/gallery", element: <CreatorCareerGalleryPage /> },
  // 구인 워크스페이스(HiringWorkspacePage)의 정식 주소는 /team/recruiting이다.
  // 옛 /collaborate/workspace는 같은 페이지를 렌더하던 중복 문이라 리다이렉트로 일원화한다 (O-10, 2026-10-09).
  { id: "team-recruiting", path: "/team/recruiting", element: <HiringWorkspacePage /> },
  { id: "collaboration-workspace", path: "/collaborate/workspace", element: <CollaborateWorkspaceRedirect /> },
  { id: "collaboration-new", path: "/collaborate/new", element: <CollaborationEditorPage /> },
  { id: "collaboration-moderation", path: "/collaborate/moderation", element: <CollaborationModerationPage /> },
  { id: "collaboration-edit", path: "/collaborate/:id/edit", element: <CollaborationEditorPage /> },
  { id: "collaboration-post", path: "/collaborate/:id", element: <CollaborationPostPage /> },
  { id: "community-reviews", path: "/reviews", element: <ReviewsPage /> },
  { id: "community-home", path: "/community", element: <PageIntro variant="community"><CommunityPage /></PageIntro> },
  { id: "community-creation-share", path: "/community/share", element: <CreationSharePage /> },
  { id: "community-events", path: "/community/events", element: <PageIntro variant="community"><CommunityEventsPage /></PageIntro> },
  { id: "community-participate", path: "/community/participate", element: <CommunityParticipationRoute /> },
  { id: "community-promote-home", path: "/community/promote", element: <PageIntro variant="promote"><PromotionBoardPage /></PageIntro> },
  { id: "community-promote-new", path: "/community/promote/new", element: <PageIntro variant="promote"><PromotionEditorPage /></PageIntro> },
  { id: "community-promote-moderation", path: "/community/promote/moderation", element: <PageIntro variant="promote"><PromotionModerationPage /></PageIntro> },
  { id: "community-promote-edit", path: "/community/promote/:id/edit", element: <PageIntro variant="promote"><PromotionEditorPage /></PageIntro> },
  { id: "community-promote-post", path: "/community/promote/:id", element: <PageIntro variant="promote"><PromotionPostPage /></PageIntro> },
  { id: "community-cafes", path: "/community/cafes", element: <PageIntro variant="community">{withRouteBreadcrumb(resolveBreadcrumbTrail("/community/cafes"), <CafesPage />)}</PageIntro> },
  { id: "community-cafe-manage", path: "/community/cafes/:slug/manage", element: <PageIntro variant="community"><CafeManagePage /></PageIntro> },
  { id: "community-cafe", path: "/community/cafes/:slug", element: <PageIntro variant="community"><CafeDetailPage /></PageIntro> },
  { id: "community-post", path: "/community/post/:id", element: <PageIntro variant="community"><CommunityPostPage /></PageIntro> },
  { id: "community-timelapses", path: "/community/timelapses", element: <PageIntro variant="community">{withRouteBreadcrumb(resolveBreadcrumbTrail("/community/timelapses"), <TimelapseGalleryPage />)}</PageIntro> },
  { id: "community-scope", path: "/community/:scope", element: <PageIntro variant="community"><CommunityScopePage /></PageIntro> },
  { id: "community-pencafe", path: "/pencafe/:name", element: <PageIntro variant="pencafe"><PencafePage /></PageIntro> },
]);
