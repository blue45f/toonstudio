import { Suspense, useEffect, useState } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  subscribeAccountNudge,
  type AccountNudgeDetail,
} from "./account-nudge-bus";

const AccountNudgeDialog = lazyRetry(() =>
  import("./account-nudge-dialog").then((module) => ({ default: module.AccountNudgeDialog })),
  "AccountNudgeDialog",
);

/**
 * Global host for the account nudge dialog. Mount once near the app root
 * (next to the header auth menu) — it subscribes immediately and loads the
 * dialog UI only when a protected action requests it.
 */
export function AccountNudgeHost() {
  const [detail, setDetail] = useState<AccountNudgeDetail | null>(null);

  useEffect(() => subscribeAccountNudge(setDetail), []);

  if (!detail) return null;
  return (
    <Suspense fallback={null}>
      <AccountNudgeDialog detail={detail} onClose={() => setDetail(null)} />
    </Suspense>
  );
}
