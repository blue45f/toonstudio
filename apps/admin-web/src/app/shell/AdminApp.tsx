import { resolveAdminRedirectHref, resolveAdminRoute } from "@toonstudio/contracts/admin-routes";
import { lazy, Suspense } from "react";

import "../styles/admin.css";

import { AdminAccess } from "./AdminAccess";
import { AiOperationsAccess } from "./AiOperationsAccess";
import { BusinessPlanAccess } from "./BusinessPlanAccess";
import { CiQualityAccess } from "./CiQualityAccess";
import { FinalSubmissionAccess } from "./FinalSubmissionAccess";
import { OpsOverviewAccess } from "./OpsOverviewAccess";
import { ProductionChangeAccess } from "./ProductionChangeAccess";
import { WorkspaceAccess } from "./WorkspaceAccess";

const AdminConsoleMount = lazy(() =>
  import("../../domains/console/public/admin-console-entry").then((m) => ({ default: m.AdminConsoleMount })),
);
const OperationPolicyPanel = lazy(() =>
  import("../../domains/operations/operation-policy/OperationPolicyPanel").then((m) => ({ default: m.OperationPolicyPanel })),
);

function isConsoleDocumentRoute(pathname: string, queryView: string | null): boolean {
  if (queryView === "ops-overview") return false;
  if (pathname === "/admin" || pathname === "/admin/members" || pathname === "/admin/community"
    || pathname === "/admin/integrations" || pathname === "/admin/web-vitals" || pathname === "/admin/analytics/web-vitals") {
    return true;
  }
  return resolveAdminRoute(pathname) !== null || resolveAdminRedirectHref(pathname) !== null;
}

export function AdminApp() {
  const pathname = window.location.pathname.replace(/\/+$/u, "");
  const queryView = new URLSearchParams(window.location.search).get("view");
  const isQuality = pathname === "/admin/platform/quality";
  const isOpsOverview = queryView === "ops-overview" && (isQuality || pathname === "/admin/platform/operations");
  const isCloudWork = isQuality && queryView === "cloud-work";
  const isNest = isQuality && queryView === "nestjs";
  const isWorkspace = pathname === "/admin/workspace";
  const isBusinessPlan = pathname === "/admin/growth/business-plan";
  const isFinalSubmission = isBusinessPlan && queryView === "final-submission";
  const isCoordination = isBusinessPlan && queryView === "evidence-coordination";
  const isAiOperations = pathname === "/admin/platform/ai-operations";
  const isProductionChanges = pathname === "/admin/production/changes";
  const isStandalone = isOpsOverview || isQuality || isWorkspace || isBusinessPlan || isAiOperations || isProductionChanges;

  if (!isStandalone && isConsoleDocumentRoute(pathname || "/", queryView)) {
    return (
      <Suspense fallback={<div aria-busy="true" className="min-h-[100dvh] bg-canvas" />}>
        <AdminConsoleMount />
      </Suspense>
    );
  }

  const isPolicy = !isStandalone;
  const navigationGroups = [
    { label: "작업·운영", items: [
      { href: "/admin/workspace/", label: "통합 작업실", current: isWorkspace },
      { href: "/admin/production/changes/", label: "제작 변경", current: isProductionChanges },
      { href: "/admin/platform/quality/?view=cloud-work", label: "클라우드 작업", current: isCloudWork },
      { href: "/admin/platform/ai-operations/", label: "AI·인프라 운영", current: isAiOperations },
    ] },
    { label: "검증·배포", items: [
      { href: "/admin/platform/quality/?view=ops-overview", label: "운영·배포 원장", current: isOpsOverview },
      { href: "/admin/platform/quality/", label: "CI·QA 검증", current: isQuality && !isOpsOverview && !isCloudWork && !isNest },
      { href: "/admin/platform/quality/?view=nestjs", label: "NestJS 호환성", current: isNest },
    ] },
    { label: "사업·정책", items: [
      { href: "/admin/growth/business-plan/", label: "사업계획서·제출 준비", current: isBusinessPlan && !isFinalSubmission && !isCoordination },
      { href: "/admin/growth/business-plan/?view=final-submission", label: "1R 최종 제출", current: isFinalSubmission },
      { href: "/admin/growth/business-plan/?view=evidence-coordination", label: "증빙·승인 조정", current: isCoordination },
      { href: "/admin/platform/operations?view=policy", label: "운영 모드·라이선스", current: isPolicy },
    ] },
  ];
  return <main className="admin-shell">
    <header className="admin-brand" aria-label="ToonStudio 관리자">
      <a href="https://www.toonstudio.cloud/" aria-label="ToonStudio 서비스로 돌아가기">Toon<span>Studio</span></a>
      <span className="admin-brand__label">{isOpsOverview ? "운영·배포 원장" : isProductionChanges ? "제작 변경·충돌·검증" : isAiOperations ? "AI·인프라 운영" : isCoordination ? "증빙·승인 조정" : isFinalSubmission ? "1R 최종 제출 점검" : isBusinessPlan ? "사업계획서·제출 준비" : isWorkspace ? "통합 작업실" : isCloudWork ? "클라우드 작업" : isNest ? "NestJS 호환성" : isQuality ? "CI·QA 검증" : "운영 정책·라이선스"}</span>
      <span className="admin-brand__security" data-testid="admin-edge-gate-badge">서버 관리자 권한 확인</span>
      <span className="admin-brand__security">베타 운영 중 · 실결제 없음</span>
    </header>
    <nav className="admin-local-navigation" aria-label="독립 관리자 메뉴">
      {navigationGroups.map((group) => <details key={group.label} open={group.items.some((item) => item.current)}>
        <summary>{group.label}<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></summary>
        <div className="admin-local-navigation__items">
          {group.items.map((item) => <a key={item.href} href={item.href} aria-current={item.current ? "page" : undefined}>{item.label}</a>)}
        </div>
      </details>)}
    </nav>
    {isOpsOverview ? <OpsOverviewAccess /> : isProductionChanges ? <ProductionChangeAccess /> : isAiOperations ? <AiOperationsAccess /> : (isFinalSubmission || isCoordination) ? <FinalSubmissionAccess coordination={isCoordination} /> : isBusinessPlan ? <BusinessPlanAccess /> : isWorkspace ? <WorkspaceAccess /> : isQuality ? <CiQualityAccess view={isCloudWork ? "cloud-work" : isNest ? "nestjs" : "quality"} /> : (
      <AdminAccess label="운영 정책·라이선스">
        {(actor, access) => <Suspense fallback={<p role="status">운영 정책·라이선스 화면을 불러오고 있어요.</p>}>
          <OperationPolicyPanel key={actor.id} onUnauthorized={access.deny} />
        </Suspense>}
      </AdminAccess>
    )}
    {isPolicy && <details className="policy-card">
      <summary>다른 관리 업무로 이동</summary>
      <nav aria-label="관리 화면 이동">
        <p>이 화면에서는 운영 정책과 라이선스 근거를 관리해요. 회원, 신고, 정산 같은 다른 업무는 웹 관리자에서 이어가세요.</p>
        <a href="https://www.toonstudio.cloud/admin/platform/operations?view=policy">웹 관리자 · 운영 정책으로 돌아가기</a>
      </nav>
    </details>}
  </main>;
}
