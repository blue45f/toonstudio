import { Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useCampus } from "./campus-context";

const CampusControlsView = lazyRetry(
  () => import("./CampusControlsView").then((module) => ({ default: module.CampusControlsView })),
  "CampusControlsView",
);

export function CampusControls({ compact = false }: { readonly compact?: boolean }) {
  const campus = useCampus();
  if (!campus || (compact && campus.binding.surface !== "native")) return null;
  return <Suspense fallback={null}>
    <CampusControlsView campus={campus} compact={compact} />
  </Suspense>;
}
