import {
  ADMIN_QUALITY_DOCUMENT_PATH,
  adminPathFromLegacyTab,
  getAdminShellCopy,
  resolveAdminRedirectHref,
  resolveAdminRoute,
  type AdminRouteId,
} from "@toonstudio/contracts/admin-routes";
import { ExternalLink } from "lucide-react";
import { Suspense, useEffect } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { AdminGateOverrideProvider, useAdminGate } from "../../platform/http/admin-gate-state";
import { useI18n, useT } from "../../shared/lib/i18n";
import { lazyRetry } from "../../shared/lib/utils";
import { AdminAuthControl } from "../../shared/ui/AdminAuthControl";
import { Link, useDocumentTitle } from "../../shared/ui/primitives";

import { loadAdminI18nLocale } from "./admin-i18n-loader";
import { AdminGateFallback } from "./components/admin-ui";
import { AdminToastProvider } from "./components/AdminToast";
import { AdminShell } from "./shell/AdminShell";

import type { AdminTabKey } from "./admin-console-model";

const AdminDashboard = lazyRetry(() => import("./components/AdminDashboard").then((m) => ({ default: m.AdminDashboard })), "AdminDashboardV2");
const AdminTraffic = lazyRetry(() => import("./components/AdminTraffic").then((m) => ({ default: m.AdminTraffic })), "AdminTrafficV2");
const AdminPlans = lazyRetry(() => import("./components/AdminPlans").then((m) => ({ default: m.AdminPlans })), "AdminPlansV2");
const AdminRevenue = lazyRetry(() => import("./components/AdminRevenue").then((m) => ({ default: m.AdminRevenue })), "AdminRevenueV2");
const AdminSupporterPayments = lazyRetry(() => import("./components/AdminSupporterPayments").then((m) => ({ default: m.AdminSupporterPayments })), "AdminSupporterPaymentsV1");
const AdminCreatorSupport = lazyRetry(() => import("./components/AdminCreatorSupport").then((m) => ({ default: m.AdminCreatorSupport })), "AdminCreatorSupportV1");
const AdminBusinessInquiries = lazyRetry(() => import("./components/AdminBusinessInquiries").then((m) => ({ default: m.AdminBusinessInquiries })), "AdminBusinessInquiriesV1");
const AdminPromos = lazyRetry(() => import("./components/AdminPromos").then((m) => ({ default: m.AdminPromos })), "AdminPromosV2");
const AdminAnnouncements = lazyRetry(() => import("./components/AdminAnnouncements").then((m) => ({ default: m.AdminAnnouncements })), "AdminAnnouncementsV2");
const AdminReports = lazyRetry(() => import("./components/AdminReports").then((m) => ({ default: m.AdminReports })), "AdminReportsV2");
const AdminSecurity = lazyRetry(() => import("./components/AdminSecurity").then((m) => ({ default: m.AdminSecurity })), "AdminSecurityV2");
const AdminAuditLogs = lazyRetry(() => import("./components/AdminAuditLogs").then((m) => ({ default: m.AdminAuditLogs })), "AdminAuditLogsV2");
const AdminCampaigns = lazyRetry(() => import("./components/AdminCampaigns").then((m) => ({ default: m.AdminCampaigns })), "AdminCampaignsV2");
const AdminOperationsWorkspace = lazyRetry(() => import("./components/AdminOperatingMode").then((m) => ({ default: m.AdminOperationsWorkspace })), "AdminOperationsWorkspaceV1");
const AdminMembersPage = lazyRetry(() => import("./AdminMembersPage").then((m) => ({ default: m.AdminMembersPage })), "AdminMembersPageV2");
const AdminCommunityPage = lazyRetry(() => import("./AdminCommunityPage").then((m) => ({ default: m.AdminCommunityPage })), "AdminCommunityPageV2");

function AdminRouteLoading() {
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);
  return (
    <div aria-busy="true" aria-label={copy.loading} className="space-y-4">
      <div className="admin-route-skeleton h-24 rounded-2xl border border-line bg-card" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="admin-route-skeleton h-36 rounded-2xl border border-line bg-card" />
        ))}
      </div>
      <div className="admin-route-skeleton h-72 rounded-2xl border border-line bg-card" />
    </div>
  );
}

function AdminRouteSurface({ routeId, uid, onNavigate }: {
  routeId: AdminRouteId;
  uid: string;
  onNavigate: (tab: AdminTabKey) => void;
}) {
  switch (routeId) {
    case "overview": return <AdminDashboard uid={uid} onNavigate={onNavigate} />;
    case "traffic": return <AdminTraffic uid={uid} />;
    case "members": return <div className="admin-embedded-legacy"><AdminMembersPage /></div>;
    case "reports": return <AdminReports userId={uid} />;
    case "community": return <div className="admin-embedded-legacy"><AdminCommunityPage /></div>;
    case "plans": return <AdminPlans uid={uid} />;
    case "revenue": return <AdminRevenue uid={uid} />;
    case "supporters": return <AdminSupporterPayments uid={uid} />;
    case "creatorSupport": return <AdminCreatorSupport uid={uid} />;
    case "campaigns": return <AdminCampaigns uid={uid} />;
    case "inquiries": return <AdminBusinessInquiries />;
    case "promos": return <AdminPromos userId={uid} />;
    case "announcements": return <AdminAnnouncements userId={uid} />;
    case "ops": return <AdminOperationsWorkspace key={uid} uid={uid} />;
    case "security": return <AdminSecurity userId={uid} />;
    case "audit": return <AdminAuditLogs userId={uid} />;
  }
}

function AdminAuthorizedRouter({ routeId }: { routeId: AdminRouteId }) {
  const gateState = useAdminGate();
  const { gate, uid } = gateState;
  const navigate = useNavigate();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);

  if (gate.kind !== "admin" || !uid) {
    return (
      <div
        id="main-content"
        data-admin-access-state={gate.kind}
        className={gate.kind === "loading"
          ? "min-h-[100dvh] bg-canvas px-4 py-20 text-fg"
          : "mx-auto w-full max-w-[560px] text-fg min-[901px]:max-w-[820px]"}
      >
        <div className={gate.kind === "loading" ? "mx-auto max-w-xl rounded-2xl border border-line bg-card p-6" : "space-y-4"}>
          <AdminGateFallback gate={gate} />
          {gate.kind !== "loading" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-5 py-4">
              <AdminAuthControl />
              <Link
                href="/"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
              >
                {copy.publicSite} <ExternalLink size={14} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <AdminGateOverrideProvider value={gateState}>
      <AdminToastProvider>
        <AdminShell actor={gate.me} userId={uid}>
          <Suspense fallback={<AdminRouteLoading />}>
            <AdminRouteSurface routeId={routeId} uid={uid} onNavigate={(tab) => navigate(adminPathFromLegacyTab(tab))} />
          </Suspense>
        </AdminShell>
      </AdminToastProvider>
    </AdminGateOverrideProvider>
  );
}

export function AdminConsoleRouter() {
  const location = useLocation();
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const redirectHref = resolveAdminRedirectHref(location.pathname, location.search, location.hash);
  const route = resolveAdminRoute(location.pathname);
  const opsOverviewHref = route?.id === "ops" && new URLSearchParams(location.search).get("view") === "ops-overview"
    ? `${ADMIN_QUALITY_DOCUMENT_PATH}${location.search}${location.hash}`
    : null;

  useEffect(() => {
    void loadAdminI18nLocale(lang);
  }, [lang]);

  useEffect(() => {
    if (opsOverviewHref) globalThis.location.replace(opsOverviewHref);
  }, [opsOverviewHref]);

  useDocumentTitle(route ? t(route.labelKey) : t("admin.title"));

  if (opsOverviewHref) return null;
  if (redirectHref) return <Navigate replace to={redirectHref} />;
  if (!route) return <Navigate replace to="/admin/overview" />;
  return <AdminAuthorizedRouter routeId={route.id} />;
}
