import { LogOut, ShieldCheck } from "lucide-react";

import { persistSession, useSession } from "../../platform/auth/admin-session";
import { api } from "../../platform/http/web-api";
import { useT } from "../lib/i18n";

export function AdminAuthControl() {
  const t = useT();
  const { data: session, status } = useSession();

  if (status !== "authenticated" || !session?.user?.id) {
    return (
      <a
        href="/auth"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg hover:border-line-strong"
      >
        <ShieldCheck size={14} aria-hidden="true" />
        {t("auth.login", "로그인")}
      </a>
    );
  }

  return (
    <div className="inline-flex items-center gap-2">
      <span className="hidden max-w-44 truncate text-xs text-fg-2 sm:inline">
        {session.user.name || session.user.email || session.user.id}
      </span>
      <button
        type="button"
        onClick={() => {
          void api.post("/api/auth/logout").catch(() => undefined).finally(() => persistSession(null));
        }}
        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:border-line-strong hover:text-fg"
      >
        <LogOut size={13} aria-hidden="true" />
        {t("auth.logout", "로그아웃")}
      </button>
    </div>
  );
}
