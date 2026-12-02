import "../reference-labels";

import { defineAppRoutes } from "../app-route-definition";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const ReferencePage = lazyRetry(
  () => import("@/domains/catalog/references/ReferencePage").then((m) => ({ default: m.ReferencePage })),
  "ReferencePage",
);

export const referenceRoutes = defineAppRoutes([
  { id: "catalog-references", path: "/references", element: <ReferencePage /> },
]);
