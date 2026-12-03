import { defineAppRoutes } from "../app-route-definition";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const NotFoundPage = lazyRetry(
  () => import("@/shared/components/feedback/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
  "NotFoundPage",
);

export const notFoundRoutes = defineAppRoutes([
  { id: "not-found", path: "*", element: <NotFoundPage /> },
]);
