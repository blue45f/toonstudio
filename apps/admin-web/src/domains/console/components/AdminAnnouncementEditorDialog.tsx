
import { adminButtonClass } from "../../../platform/http/admin-console-client";
import { cn } from "../../../shared/lib/utils";

import { AdminDialog } from "./admin-ui";

import type { TranslationResolver } from "../../../shared/lib/i18n";
import type { AdminAdvancedCopy } from "../admin-console-model";
import type { FormEvent } from "react";

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  level: "info" | "warning" | "critical";
  placement: "top_banner" | "popup_modal" | "community_top";
  targetRole: string;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

export interface AnnouncementDraft {
  id?: string;
  title: string;
  content: string;
  level: AnnouncementItem["level"];
  placement: AnnouncementItem["placement"];
  targetRole: string;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
}

export const ANNOUNCEMENT_LEVEL_TONE: Record<AnnouncementItem["level"], string> = {
  critical: "border-bad/35 bg-bad/10 text-bad",
  warning: "border-warn/35 bg-warn/10 text-warn",
  info: "border-accent/35 bg-accent/10 text-accent",
};

interface EditorDialogProps {
  draft: AnnouncementDraft | null;
  setDraft: React.Dispatch<React.SetStateAction<AnnouncementDraft | null>>;
  saving: boolean;
  scheduleError: string | null;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  copy: AdminAdvancedCopy;
  t: TranslationResolver;
}

export function AdminAnnouncementEditorDialog({
  draft, setDraft, saving, scheduleError, onClose, onSubmit, copy, t,
}: EditorDialogProps) {
  return (
    <AdminDialog
      open={draft != null}
      onClose={onClose}
      title={draft?.id ? copy.announcements.edit : copy.announcements.create}
      description={copy.announcements.activeDesc}
      size="xl"
      busy={saving}
      closeLabel={copy.common.close}
    >
      {draft ? (
        <form id="admin-announcement-form" onSubmit={(e) => void onSubmit(e)} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
          <div className="space-y-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-fg-3">{t("admin.announcements.inputTitle")}</span>
              <input required maxLength={160} value={draft.title} onChange={(e) => setDraft((c) => (c ? { ...c, title: e.target.value } : c))} className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg outline-none focus:border-accent/60" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-fg-3">{t("admin.announcements.inputContent")}</span>
              <textarea rows={6} maxLength={5_000} value={draft.content} onChange={(e) => setDraft((c) => (c ? { ...c, content: e.target.value } : c))} className="w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-accent/60" />
              <span className="text-right text-xs text-fg-3">{draft.content.length}/5000</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-3">{t("admin.announcements.inputLevel")}</span>
                <select value={draft.level} onChange={(e) => setDraft((c) => (c ? { ...c, level: e.target.value as AnnouncementItem["level"] } : c))} className="h-10 rounded-xl border border-line bg-canvas px-2 text-sm text-fg">
                  <option value="info">{t("admin.announcements.levelInfo")}</option>
                  <option value="warning">{t("admin.announcements.levelWarning")}</option>
                  <option value="critical">{t("admin.announcements.levelCritical")}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-3">{t("admin.announcements.inputPlacement")}</span>
                <select value={draft.placement} onChange={(e) => setDraft((c) => (c ? { ...c, placement: e.target.value as AnnouncementItem["placement"] } : c))} className="h-10 rounded-xl border border-line bg-canvas px-2 text-sm text-fg">
                  <option value="top_banner">{t("admin.announcements.placementBanner")}</option>
                  <option value="popup_modal">{t("admin.announcements.placementModal")}</option>
                  <option value="community_top">{t("admin.announcements.placementCommunity")}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-3">{t("admin.announcements.inputTarget")}</span>
                <select value={draft.targetRole} onChange={(e) => setDraft((c) => (c ? { ...c, targetRole: e.target.value } : c))} className="h-10 rounded-xl border border-line bg-canvas px-2 text-sm text-fg">
                  <option value="all">{t("admin.announcements.targetAll")}</option>
                  <option value="user">{t("admin.announcements.targetUser")}</option>
                  <option value="creator">{t("admin.announcements.targetCreator")}</option>
                  <option value="operator">Operator</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
            </div>
            <fieldset className="rounded-xl border border-line bg-panel/40 p-4">
              <legend className="px-1 text-xs font-semibold text-fg-2">{copy.announcements.schedule}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-fg-3">{copy.announcements.startsAt}</span>
                  <input type="datetime-local" value={draft.startsAt} onChange={(e) => setDraft((c) => (c ? { ...c, startsAt: e.target.value } : c))} className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-sm text-fg" />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-fg-3">{copy.announcements.endsAt}</span>
                  <input type="datetime-local" value={draft.endsAt} onChange={(e) => setDraft((c) => (c ? { ...c, endsAt: e.target.value } : c))} className="min-h-11 rounded-xl border border-line bg-canvas px-3 text-sm text-fg" />
                </label>
              </div>
              {scheduleError ? <p className="mt-2 text-xs text-bad" role="alert">{scheduleError}</p> : null}
            </fieldset>
            <label className="flex min-h-11 items-start gap-3 rounded-xl border border-line bg-panel/40 p-3">
              <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft((c) => (c ? { ...c, isActive: e.target.checked } : c))} className="mt-0.5 size-4 rounded border-line accent-accent" />
              <span>
                <span className="block text-sm font-medium text-fg">{copy.announcements.activeToggle}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">{copy.announcements.activeDesc}</span>
              </span>
            </label>
          </div>
          <aside className="rounded-2xl border border-line bg-panel/50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-fg-3">{copy.announcements.preview}</p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-card shadow-lg">
              <div className={cn("border-b px-4 py-2 text-xs font-semibold uppercase tracking-wider", ANNOUNCEMENT_LEVEL_TONE[draft.level])}>{draft.level} · {draft.placement}</div>
              <div className="p-4">
                <h3 className="text-base font-semibold text-fg">{draft.title || t("admin.announcements.inputTitle")}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-fg-3">{draft.content || t("admin.announcements.inputContent")}</p>
                <p className="mt-4 text-xs text-fg-3">{copy.announcements.targetPrefix}: {draft.targetRole}</p>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" className={adminButtonClass("ghost")} onClick={onClose} disabled={saving}>{copy.common.cancel}</button>
              <button type="submit" form="admin-announcement-form" className={adminButtonClass("accent")} disabled={saving || !draft.title.trim()}>{saving ? copy.common.saving : copy.common.save}</button>
            </div>
          </aside>
        </form>
      ) : null}
    </AdminDialog>
  );
}
