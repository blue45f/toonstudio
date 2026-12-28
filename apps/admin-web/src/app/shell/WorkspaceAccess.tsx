import { lazy, Suspense } from "react";

import { AdminAccess } from "./AdminAccess";

const AdminWorkspace = lazy(() =>
  import("../../domains/workspace/AdminWorkspace").then((module) => ({ default: module.AdminWorkspace })),
);

export function WorkspaceAccess() {
  return <AdminAccess label="통합 작업실 관리자 권한 확인">
    {(actor) => <Suspense fallback={<p role="status">통합 작업실 화면을 불러오고 있어요.</p>}>
      <AdminWorkspace actor={actor} />
    </Suspense>}
  </AdminAccess>;
}
