import { defineAppRoutes } from "../app-route-definition";

import { withPageBreadcrumb } from "@/app/components/page-breadcrumb";
import { lazyPage } from "./lazy-page";
import { PageIntro } from "@/shared/components/page-intro/PageIntro";

const MarketHomePage = lazyPage(() => import("@/domains/market/pages/MarketHomePage"), "MarketHomePage");
const MarketBrowsePage = lazyPage(() => import("@/domains/market/pages/MarketBrowsePage"), "MarketBrowsePage");
const MarketFitLabPage = lazyPage(() => import("@/domains/market/pages/MarketFitLabPage"), "MarketFitLabPage");
const MarketResourceDetailPage = lazyPage(() => import("@/domains/market/pages/MarketResourceDetailPage"), "MarketResourceDetailPage");
const MarketPublishAuthorityPage = lazyPage(() => import("@/domains/market/pages/MarketPublishAuthorityPage"), "MarketPublishAuthorityPage");
const MarketOwnedResourcesPage = lazyPage(() => import("@/domains/market/pages/MarketOwnedResourcesPage"), "MarketOwnedResourcesPage");
const MarketCloudLibraryPage = lazyPage(() => import("@/domains/market/pages/MarketCloudLibraryPage"), "MarketCloudLibraryPage");
const MarketCartPage = lazyPage(() => import("@/domains/market/pages/MarketCartPage"), "MarketCartPage");
const MarketWishlistPage = lazyPage(() => import("@/domains/market/pages/MarketWishlistPage"), "MarketWishlistPage");
const MarketComparePage = lazyPage(() => import("@/domains/market/pages/MarketComparePage"), "MarketComparePage");
const MarketCheckoutPage = lazyPage(() => import("@/domains/market/pages/MarketCheckoutPage"), "MarketCheckoutPage");
const MarketSellerPage = lazyPage(() => import("@/domains/market/pages/MarketSellerPage"), "MarketSellerPage");
const MarketCreatorStorefrontPage = lazyPage(() => import("@/domains/market/pages/MarketCreatorStorefrontPage"), "MarketCreatorStorefrontPage");
const MarketOrdersPage = lazyPage(() => import("@/domains/market/pages/MarketOrdersPage"), "MarketOrdersPage");

/**
 * 판매 표면 정본 선언 (S1-5, BLUEPRINT §1.2): 정본은 /market/seller
 * (판매자 센터) 하나다. /market/publish는 센터 등록 탭의 단계형 마법사,
 * /market/manage는 센터 패키지 관리 탭으로 재정의하되, 두 URL 모두
 * 딥링크로 그대로 동작한다 — 경로·id는 삭제하거나 바꾸지 않는다.
 */
export const marketRoutes = defineAppRoutes([
  { id: "market-home", path: "/market", element: <PageIntro variant="market">{withPageBreadcrumb("/market", <MarketHomePage />)}</PageIntro> },
  { id: "market-browse", path: "/market/browse", element: <PageIntro variant="market">{withPageBreadcrumb("/market/browse", <MarketBrowsePage />)}</PageIntro> },
  { id: "market-fit", path: "/market/fit", element: withPageBreadcrumb("/market/fit", <MarketFitLabPage />) },
  { id: "market-fit-lab", path: "/market/fit-lab", element: withPageBreadcrumb("/market/fit", <MarketFitLabPage />) },
  // 판매자 센터 등록 탭 (단계형 마법사) 딥링크 — 정본은 market-seller.
  { id: "market-publish", path: "/market/publish", element: <PageIntro variant="market">{withPageBreadcrumb("/market/publish", <MarketPublishAuthorityPage />)}</PageIntro> },
  // 판매자 센터 패키지 관리 탭 딥링크 — 정본은 market-seller.
  { id: "market-manage", path: "/market/manage", element: <PageIntro variant="market">{withPageBreadcrumb("/market/manage", <MarketOwnedResourcesPage />)}</PageIntro> },
  // 판매자 센터 정본.
  { id: "market-seller", path: "/market/seller", element: <PageIntro variant="market">{withPageBreadcrumb("/market/seller", <MarketSellerPage />)}</PageIntro> },
  { id: "market-library", path: "/market/library", element: <PageIntro variant="market">{withPageBreadcrumb("/market/library", <MarketCloudLibraryPage />)}</PageIntro> },
  { id: "market-cart", path: "/market/cart", element: <PageIntro variant="market">{withPageBreadcrumb("/market/cart", <MarketCartPage />)}</PageIntro> },
  { id: "market-wishlist", path: "/market/wishlist", element: <PageIntro variant="market">{withPageBreadcrumb("/market/wishlist", <MarketWishlistPage />)}</PageIntro> },
  { id: "market-compare", path: "/market/compare", element: <PageIntro variant="market">{withPageBreadcrumb("/market/compare", <MarketComparePage />)}</PageIntro> },
  { id: "market-orders", path: "/market/orders", element: <PageIntro variant="market">{withPageBreadcrumb("/market/orders", <MarketOrdersPage />)}</PageIntro> },
  { id: "market-creator", path: "/market/creator/:publisherId", element: <PageIntro variant="market"><MarketCreatorStorefrontPage /></PageIntro> },
  { id: "market-checkout", path: "/market/checkout/:id", element: <PageIntro variant="market"><MarketCheckoutPage /></PageIntro> },
  { id: "market-resource", path: "/market/resource/:id", element: <PageIntro variant="market"><MarketResourceDetailPage /></PageIntro> },
]);
