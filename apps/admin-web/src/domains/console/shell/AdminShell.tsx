import * as Dialog from "@radix-ui/react-dialog";
import {
  ADMIN_NAVIGATION_GROUPS,
  ADMIN_ROUTE_BY_ID,
  getAdminShellCopy,
  resolveAdminRoute,
  type AdminNavigationGroupId,
} from "@toonstudio/contracts/admin-routes";
import {
  ChevronDown,
  ExternalLink,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { useI18n, useT } from "../../../shared/lib/i18n";
import { useBilingual } from "../../../shared/lib/i18n-bilingual-copy";
import { cn } from "../../../shared/lib/utils";
import Link, { usePathname } from "../../../shared/ui/primitives";
import { AdminRouteIcon } from "../components/admin-ui";
import { AdminHeaderStats } from "../components/AdminHeaderStats";
import { AdminQuickPalette } from "../components/AdminQuickPalette";

import type { AdminMe } from "../../../platform/http/admin-console-client";

import "../../../app/styles/admin-visual.css";

const SIDEBAR_STORAGE_KEY = "toonstudio.admin.sidebar.collapsed.v1";

interface AdminShellProps {
  actor: AdminMe;
  userId: string;
  children: ReactNode;
}

function AdminNavigation({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const navigationId = useId();
  const pathname = usePathname();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);
  const t = useT();
  const activeRoute = resolveAdminRoute(pathname) ?? ADMIN_ROUTE_BY_ID.overview;
  const activeGroupId =
    ADMIN_NAVIGATION_GROUPS.find((group) => group.routeIds.includes(activeRoute.id))?.id ?? null;
  const [openGroups, setOpenGroups] = useState<ReadonlySet<AdminNavigationGroupId>>(
    () => new Set(activeGroupId ? [activeGroupId] : []),
  );

  useEffect(() => {
    if (!activeGroupId) return;
    setOpenGroups((current) => {
      if (current.has(activeGroupId)) return current;
      const next = new Set(current);
      next.add(activeGroupId);
      return next;
    });
  }, [activeGroupId]);

  const toggleGroup = (groupId: AdminNavigationGroupId) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <nav
      aria-label={copy.navigation}
      className="flex-1 overflow-y-auto overscroll-contain px-2 py-4"
    >
      {ADMIN_NAVIGATION_GROUPS.map((group) => {
        const expanded = collapsed || openGroups.has(group.id);
        const headingId = `${navigationId}-${group.id}`;
        const listId = `${navigationId}-${group.id}-items`;

        return (
          <section
            key={group.id}
            className="mb-4"
            aria-labelledby={headingId}
          >
            <h2
              id={headingId}
              className={cn(
                "mb-1",
                collapsed && "sr-only",
              )}
            >
              {collapsed ? (
                copy.groups[group.id]
              ) : (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => toggleGroup(group.id)}
                  className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised/60 hover:text-fg [word-break:keep-all]"
                >
                  <span>{copy.groups[group.id]}</span>
                  <ChevronDown
                    size={13}
                    aria-hidden="true"
                    className={cn("transition-transform", !expanded && "-rotate-90")}
                  />
                </button>
              )}
            </h2>
            <div id={listId} hidden={!expanded} className="space-y-1">
              {group.routeIds.map((routeId) => {
                const route = ADMIN_ROUTE_BY_ID[routeId];
                const active = activeRoute?.id === route.id;
                return (
                  <Link
                    key={route.id}
                    href={route.path}
                    aria-current={active ? "page" : undefined}
                    aria-label={collapsed ? t(route.labelKey) : undefined}
                    title={collapsed ? t(route.labelKey) : undefined}
                    onClick={onNavigate}
                    data-admin-route-entry={route.id}
                    className={cn(
                      "group flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm font-medium transition-colors [word-break:keep-all]",
                      active
                        ? "border-accent/35 bg-accent-soft text-accent shadow-2xs"
                        : "border-transparent text-fg-2 hover:border-line hover:bg-raised/60 hover:text-fg",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <span className="admin-nav-visual" aria-hidden="true">
                      <span className="admin-nav-art" />
                      <AdminRouteIcon
                        icon={route.icon}
                        className={cn(
                          "relative z-[1] shrink-0",
                          active
                            ? "text-fg"
                            : "text-fg-2 group-hover:text-fg",
                        )}
                      />
                    </span>
                    <span className={cn("truncate", collapsed && "sr-only")}>
                      {t(route.labelKey)}
                    </span>
                  </Link>
                );
              })}
              {group.id === "growth" && <a
                href="/admin/growth/business-plan/"
                onClick={onNavigate}
                data-admin-business-plan-entry="true"
                aria-label={collapsed ? t("admin.businessPlan.title") : undefined}
                title={collapsed ? t("admin.businessPlan.title") : undefined}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 text-sm font-medium text-fg-2 hover:border-line hover:bg-raised/60 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]", collapsed && "justify-center px-0")}
              >
                <AdminRouteIcon icon="plans" className="shrink-0" />
                <span className={cn("truncate", collapsed && "sr-only")}>{t("admin.businessPlan.title")}</span>
              </a>}
              {group.id === "growth" && <a
                href="/admin/growth/business-plan/?view=final-submission"
                onClick={onNavigate}
                data-admin-final-submission-entry="true"
                aria-label={collapsed ? t("admin.finalSubmission.title") : undefined}
                title={collapsed ? t("admin.finalSubmission.title") : undefined}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 text-sm font-medium text-fg-2 hover:border-line hover:bg-raised/60 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]", collapsed && "justify-center px-0")}
              >
                <AdminRouteIcon icon="plans" className="shrink-0" />
                <span className={cn("truncate", collapsed && "sr-only")}>{t("admin.finalSubmission.title")}</span>
              </a>}
              {group.id === "growth" && <a
                href="/admin/growth/business-plan/?view=evidence-coordination"
                onClick={onNavigate}
                data-admin-evidence-coordination-entry="true"
                aria-label={collapsed ? t("admin.evidenceCoordination.title") : undefined}
                title={collapsed ? t("admin.evidenceCoordination.title") : undefined}
                className={cn("flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 text-sm font-medium text-fg-2 hover:border-line hover:bg-raised/60 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]", collapsed && "justify-center px-0")}
              >
                <AdminRouteIcon icon="plans" className="shrink-0" />
                <span className={cn("truncate", collapsed && "sr-only")}>{t("admin.evidenceCoordination.title")}</span>
              </a>}
            </div>
          </section>
        );
      })}
    </nav>
  );
}

function AdminBrand({ collapsed }: { collapsed: boolean }) {
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);
  return (
    <div className="flex min-h-16 items-center gap-3 border-b border-line px-4">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
        <ShieldCheck size={18} />
      </span>
      <div className={cn("min-w-0", collapsed && "sr-only")}>
        <p className="truncate text-sm font-semibold text-fg">ToonStudio</p>
        <p className="truncate text-xs text-fg-3">{copy.workspace}</p>
      </div>
    </div>
  );
}

export function AdminShell({ actor, userId, children }: AdminShellProps) {
  const pathname = usePathname();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);
  const t = useT();
  const bt = useBilingual("AdminShell");
  const [overviewOpen, setOverviewOpen] = useState(false);
  const route = resolveAdminRoute(pathname) ?? ADMIN_ROUTE_BY_ID.overview;
  const group = ADMIN_NAVIGATION_GROUPS.find((candidate) =>
    candidate.routeIds.includes(route.id),
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return typeof window !== "undefined" &&
        window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen || typeof window.matchMedia !== "function") return;
    // 데스크톱으로 전환할 때 숨은 모달이 본문을 잠그지 않도록 닫는다.
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [mobileOpen]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // The preference cache must not prevent navigation in storage-restricted contexts.
    }
  };

  const production = import.meta.env.PROD;

  return (
    <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
    <div
      data-admin-shell="true"
      data-admin-route={route.id}
      data-admin-group={group?.id ?? "overview"}
      className={cn(
        "grid min-h-[100dvh] bg-canvas text-fg",
        collapsed
          ? "lg:grid-cols-[5rem_minmax(0,1fr)]"
          : "lg:grid-cols-[16rem_minmax(0,1fr)]",
      )}
    >
      <aside className="sticky top-0 hidden h-[100dvh] min-h-0 flex-col border-r border-line bg-panel lg:flex">
        <AdminBrand collapsed={collapsed} />
        <AdminNavigation collapsed={collapsed} />
        <div className="border-t border-line p-2">
          <button
            type="button"
            onClick={toggleCollapsed}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-xs font-medium text-fg-3 transition-colors hover:bg-raised hover:text-fg [word-break:keep-all]"
            aria-label={
              collapsed ? copy.expandSidebar : copy.collapseSidebar
            }
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
            {!collapsed ? <span>{copy.collapseSidebar}</span> : null}
          </button>
          <div
            className={cn(
              "mt-1 rounded-xl border border-line bg-card p-3",
              collapsed && "px-1 text-center",
            )}
          >
            <p
              className={cn(
                "truncate text-xs font-semibold text-fg",
                collapsed && "sr-only",
              )}
            >
              {actor.name ?? actor.email ?? actor.id}
            </p>
            <p
              className={cn(
                "mt-0.5 truncate text-xs text-accent",
                collapsed && "sr-only",
              )}
            >
              {copy.roles[actor.role as keyof typeof copy.roles] ?? actor.role}
            </p>
            {collapsed ? (
              <ShieldCheck className="mx-auto text-accent" size={16} />
            ) : null}
          </div>
        </div>
      </aside>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-scrim/65 lg:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          data-admin-mobile-navigation="true"
          className="fixed inset-y-0 left-0 z-[91] flex w-[min(20rem,88vw)] flex-col overscroll-contain border-r border-line bg-panel text-fg shadow-2xl shadow-canvas lg:hidden"
        >
          <Dialog.Title className="sr-only">{copy.navigation}</Dialog.Title>
          <div className="flex items-center justify-between border-b border-line pr-3">
            <AdminBrand collapsed={false} />
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={copy.closeNavigation}
                className="inline-flex size-11 items-center justify-center rounded-xl text-fg-3 hover:bg-raised hover:text-fg"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <AdminNavigation collapsed={false} onNavigate={() => setMobileOpen(false)} />
          <div className="border-t border-line p-3">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card text-sm font-medium text-fg-2 hover:border-line-strong hover:text-fg [word-break:keep-all]"
            >
              {copy.publicSite} <ExternalLink size={14} aria-hidden="true" />
            </Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>

      <div className="min-w-0">
        <header className="sticky top-0 z-40 flex min-h-16 items-center justify-between gap-3 border-b border-line bg-panel px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Dialog.Trigger asChild>
            <button
              type="button"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-fg-2 lg:hidden"
              aria-label={copy.openNavigation}
              aria-expanded={mobileOpen}
            >
              <Menu size={18} aria-hidden="true" />
            </button>
            </Dialog.Trigger>
            <div className="min-w-0">
              <p className="truncate text-xs text-fg-3 [word-break:keep-all]">
                {copy.breadcrumbRoot} /{" "}
                {group ? copy.groups[group.id] : ""}
              </p>
              <h1 className="truncate text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
                {t(route.labelKey)}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {production ? (
              <span
                data-testid="admin-edge-gate-badge"
                className="hidden items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent sm:inline-flex"
              >
                <ShieldCheck size={12} aria-hidden="true" />
                {lang.toLowerCase().startsWith("ko") ? "Edge Gate 보호" : "Edge Gate Active"}
              </span>
            ) : null}
            <span
              className={cn(
                "hidden rounded-full border px-2.5 py-1 text-xs font-bold tracking-wide sm:inline-flex",
                production
                  ? "border-bad/35 bg-bad/10 text-bad"
                  : "border-good/35 bg-good/10 text-good",
              )}
            >
              {lang.toLowerCase().startsWith("ko") ? (production ? "운영" : "개발") : (production ? "PROD" : "DEV")}
            </span>
            <AdminQuickPalette userId={userId} />
            <Link
              href="/"
              aria-label={copy.openPublicSite}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-line-strong/75 bg-card/90 px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/55 hover:text-fg [word-break:keep-all] md:w-auto md:px-3.5"
              title={copy.openPublicSite}
            >
              <span className="hidden md:inline">{copy.publicSite}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="mx-auto w-full max-w-[100rem] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
          <section aria-label={t(route.labelKey)} className="min-w-0">
            {children}
          </section>
          <details open={overviewOpen} onToggle={(event) => setOverviewOpen(event.currentTarget.open)}
            className="rounded-2xl border border-line bg-panel/50" data-admin-global-overview="true">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <span>{bt("전체 운영 현황", "Global operations overview")}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            {overviewOpen ? <AdminHeaderStats userId={userId} /> : null}
          </details>
        </div>
      </div>
    </div>
    </Dialog.Root>
  );
}
