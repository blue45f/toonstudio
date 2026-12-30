import { ArrowRight } from "lucide-react";
import { useContext, useMemo, useState, type ReactNode } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { seasonScriptHref, SeasonEditor } from "./season-script-handoff";

export function StudioSeasonScriptHandoff({ children }: { readonly children: ReactNode }) {
  const [pending, report] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ pending, report }), [pending]);
  return <SeasonEditor.Provider value={value}>{children}</SeasonEditor.Provider>;
}

export function StudioScriptPlanLink({ projectId, through }: { readonly projectId: string; readonly through: number }) {
  const bt = useBilingual("StudioSeasonScriptHandoff");
  const pending = useContext(SeasonEditor)?.pending;
  const style = "inline-flex min-h-11 max-w-full items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-fg underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent";
  if (pending) return <button type="button" className={style} onClick={() => {
    const tools = pending.closest("details");
    if (tools) tools.open = true;
    pending.focus({ preventScroll: true });
    pending.scrollIntoView?.({ block: "start" });
  }}>
    {bt("내 대본에서 쓰던 내용 확인", "Review unfinished script edits")}
  </button>;
  return <Link className={style} href={seasonScriptHref(projectId, through)}>
    {bt(`내 대본에서 ${through}화까지 기획 고르기`, `Choose plans through episode ${through} in My script`)}
    <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
  </Link>;
}
