import * as Dialog from "@radix-ui/react-dialog";
import {
  ADMIN_NAVIGATION_GROUPS,
  ADMIN_ROUTE_BY_ID,
  getAdminShellCopy,
} from "@toonstudio/contracts/admin-routes";
import { Command } from "cmdk";
import { Download, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  adminFetchCsv,
  downloadAdminFile,
} from "../../../platform/http/admin-console-client";
import { useAdminToast } from "../../../platform/http/admin-gate-state";
import { useI18n, useT } from "../../../shared/lib/i18n";
import { usePathname, useRouter } from "../../../shared/ui/primitives";

import { AdminRouteIcon } from "./admin-ui";


interface AdminQuickPaletteProps {
  userId: string;
}

export function AdminQuickPalette({ userId }: AdminQuickPaletteProps) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminShellCopy(lang);
  const t = useT();
  const { showToast } = useAdminToast();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (
        event.key.toLowerCase() === "k" &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const close = () => {
    setOpen(false);
  };

  const navigate = (path: string) => {
    setOpen(false);
    router.push(path, { scroll: false });
  };

  const exportCsv = async (
    path: string,
    filename: string,
    success: string,
  ) => {
    try {
      const { csv, truncated } = await adminFetchCsv(path, userId);
      const downloadName = truncated ? filename.replace(/\.csv$/u, "-partial-5000.csv") : filename;
      downloadAdminFile(downloadName, csv, "text/csv;charset=utf-8");
      if (truncated) showToast(success, copy.exportCsvTruncated);
      else showToast(success);
    } catch (error) {
      showToast(
        copy.downloadFailed,
        error instanceof Error ? error.message : copy.downloadFailed,
        "error",
      );
    }
  };

  const itemClass =
    "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1 text-sm [word-break:keep-all] text-fg-2 outline-none transition-colors data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent";

  const overlay =
    open && typeof document !== "undefined"
      ? createPortal(
          <Dialog.Overlay
            className="fixed inset-0 z-[110] flex items-start justify-center bg-scrim/65 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:p-4 sm:pt-[10dvh]"
            role="presentation"
            onMouseDown={(event) => {
              if (event.currentTarget === event.target) close();
            }}
          >
            <Dialog.Content
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                inputRef.current?.focus();
              }}
              className="w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-canvas"
            >
              <Dialog.Title className="sr-only">{t("admin.palette.trigger")}</Dialog.Title>
              <Command label={t("admin.palette.placeholder")} className="bg-transparent text-fg">
                <div className="flex items-center gap-2 border-b border-line pl-4 pr-2">
                  <Search className="shrink-0 text-fg-3" size={17} aria-hidden="true" />
                  <Command.Input
                    ref={inputRef}
                    aria-label={t("admin.palette.placeholder")}
                    placeholder={t("admin.palette.placeholder")}
                    className="min-h-14 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-3"
                  />
                  <button
                    type="button"
                    onClick={close}
                    aria-label={copy.closeCommandPalette}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg"
                  >
                    <X size={16} />
                  </button>
                </div>

                <Command.List className="max-h-[min(65dvh,calc(100dvh-6rem))] overflow-y-auto overscroll-contain p-2">
                  <Command.Empty className="px-4 py-10 text-center text-sm text-fg-3">
                    {t("admin.palette.empty")}
                  </Command.Empty>

                  {ADMIN_NAVIGATION_GROUPS.map((group) => (
                    <Command.Group
                      key={group.id}
                      heading={copy.groups[group.id]}
                      className="mb-2 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-fg-3"
                    >
                      {group.routeIds.map((routeId) => {
                        const route = ADMIN_ROUTE_BY_ID[routeId];
                        return (
                          <Command.Item
                            key={route.id}
                            value={`${t(route.labelKey)} ${route.keywords.join(" ")}`}
                            onSelect={() => navigate(route.path)}
                            className={itemClass}
                          >
                            <AdminRouteIcon
                              icon={route.icon}
                              className="text-fg-3"
                            />
                            <span>{t(route.labelKey)}</span>
                          </Command.Item>
                        );
                      })}
                    </Command.Group>
                  ))}

                  <Command.Group
                    heading={t("admin.palette.groupQuick")}
                    className="border-t border-line px-1 pt-3 text-xs font-semibold uppercase tracking-wide text-fg-3"
                  >
                    <Command.Item
                      value={`${t("admin.palette.exportUsers")} csv members`}
                      onSelect={() => {
                        setOpen(false);
                        void exportCsv(
                          "/users/export/csv",
                          "members.csv",
                          copy.exportMembersSuccess,
                        );
                      }}
                      className={itemClass}
                    >
                      <Download size={16} className="text-fg-3" />
                      {t("admin.palette.exportUsers")}
                    </Command.Item>
                    <Command.Item
                      value={`${t("admin.palette.exportRevenue")} csv revenue`}
                      onSelect={() => {
                        setOpen(false);
                        void exportCsv(
                          "/revenue/export/csv",
                          "revenue-ledger.csv",
                          copy.exportRevenueSuccess,
                        );
                      }}
                      className={itemClass}
                    >
                      <Download size={16} className="text-fg-3" />
                      {t("admin.palette.exportRevenue")}
                    </Command.Item>
                  </Command.Group>
                </Command.List>
              </Command>
            </Dialog.Content>
          </Dialog.Overlay>,
          document.body,
        )
      : null;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
      <button
        data-admin-command-trigger="true"
        ref={triggerRef}
        type="button"
        className="inline-flex min-h-11 min-w-11 items-center gap-2 rounded-lg border border-line bg-card px-3 text-sm font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
        aria-label={t("admin.palette.trigger")}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Search size={16} aria-hidden="true" />
        <span className="sm:hidden">{lang.toLowerCase().startsWith("ko") ? "검색" : "Search"}</span>
        <span className="hidden sm:inline">
          {t("admin.palette.trigger")}
        </span>
        <kbd className="hidden rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-xs text-fg-3 md:inline">
          {typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      </Dialog.Trigger>
      {overlay}
    </Dialog.Root>
  );
}
