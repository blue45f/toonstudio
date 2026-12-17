import { defineAppRoutes } from "../app-route-definition";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const NotFoundScenePage = lazyRetry(
  () => import("../not-found-page").then((m) => ({ default: m.NotFoundScenePage })),
  "NotFoundScenePage",
);

export const notFoundRoutes = defineAppRoutes([
  { id: "not-found", path: "*", element: <NotFoundScenePage /> },
]);
