import { defineAppRoutes } from "../app-route-definition";
import { PwaDrawAppRedirect } from "./LegacyCanvasRedirect";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const PwaInstallShowcasePage = lazyRetry(
  () => import("@/shared/pwa/PwaInstallShowcase").then((module) => ({
    default: module.PwaInstallShowcasePage,
  })),
  "PwaInstallShowcasePage",
);

const PwaOfflinePage = lazyRetry(
  () => import("@/shared/pwa/PwaOfflinePage").then((module) => ({
    default: module.PwaOfflinePage,
  })),
  "PwaOfflinePage",
);

const WatchCompanionPage = lazyRetry(
  () => import("@/domains/devices/WatchCompanionPage").then((module) => ({
    default: module.WatchCompanionPage,
  })),
  "WatchCompanionPage",
);

export const pwaRoutes = defineAppRoutes([
  { id: "pwa-install", path: "/install", element: <PwaInstallShowcasePage /> },
  { id: "pwa-offline", path: "/offline", element: <PwaOfflinePage /> },
  { id: "pwa-watch", path: "/watch", element: <WatchCompanionPage /> },
  { id: "pwa-draw-app", path: "/draw-app", element: <PwaDrawAppRedirect /> },
]);
