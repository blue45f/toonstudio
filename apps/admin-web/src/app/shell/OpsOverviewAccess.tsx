import { OpsCutoverOverviewCard } from "../../domains/operations/cutover-overview/OpsCutoverOverviewCard";

import { AdminAccess } from "./AdminAccess";

const ROLE_LABELS: Readonly<Record<string, string>> = {
  admin: "관리자",
  operator: "운영자",
};

export function OpsOverviewAccess() {
  return (
    <AdminAccess label="운영·배포 원장 관리자 권한 확인">
      {(actor) => {
        const roleLabel = ROLE_LABELS[actor.role] ?? actor.role;
        return <OpsCutoverOverviewCard actorLabel={`${actor.id} (${roleLabel})`} />;
      }}
    </AdminAccess>
  );
}
