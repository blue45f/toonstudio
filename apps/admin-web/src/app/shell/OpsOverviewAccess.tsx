import { lazy, Suspense } from "react";

import { AdminAccess } from "./AdminAccess";

const OpsCutoverOverviewCard = lazy(() =>
  import("../../domains/operations/cutover-overview/OpsCutoverOverviewCard").then((module) => ({ default: module.OpsCutoverOverviewCard })),
);

const ROLE_LABELS: Readonly<Record<string, string>> = {
  admin: "관리자",
  operator: "운영자",
};

export function OpsOverviewAccess() {
  return (
    <AdminAccess label="운영·배포 원장 관리자 권한 확인">
      {(actor) => {
        const roleLabel = ROLE_LABELS[actor.role] ?? actor.role;
        return <Suspense fallback={<p role="status">운영·배포 원장 화면을 불러오고 있어요.</p>}>
          <OpsCutoverOverviewCard actorLabel={`${actor.id} (${roleLabel})`} />
        </Suspense>;
      }}
    </AdminAccess>
  );
}
