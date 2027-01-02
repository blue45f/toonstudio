import { Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp, useHydrated } from "@/shared/lib/store";

const AgeGateModal = lazyRetry(() => import("@/shared/components/age-gate-modal").then((mod) => ({ default: mod.AgeGateModal })), "AgeGateModal");

export function AgeGateHost() {
  const hydrated = useHydrated();
  const open = useApp((s) => s.ageGateOpen);
  if (!hydrated || !open) return null;
  return (
    <Suspense fallback={null}>
      <AgeGateModal />
    </Suspense>
  );
}
