import { ArrowRight, BookOpen, Box, CalendarClock, Layers, Paintbrush, PenLine, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { apiFetch } from "@/platform/api";
import { deriveNowCard } from "@/shared/components/layout/now-card-model";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import type { StudioIntentRouteMatch } from "@/shared/architecture/studio-feature-graph";
import type { StudioPipelineHandoffAction } from "@/shared/architecture/studio-production-pipeline-orchestrator";

import { CommandPaletteAiQuickWorkflows } from "./ai-assist/CommandPaletteAiIntentSection";
import { SpectrumNavIcon, type SpectrumNavDomain } from "./icons/SpectrumNavIcon";

const TAB_DOCUMENT_VISIT_KEY = "toonstudio:tab-document:v1";

interface LauncherProductionProject {
  readonly projectId: string;
  readonly title: string;
  readonly activeEpisodeCount: number;
  readonly readyBufferCount: number;
  readonly overdueTaskCount: number;
  readonly nextReleaseAt: string | null;
}

interface LauncherResumeTarget {
  readonly ruleId: "document" | "resume" | "deadline";
  readonly href: string;
  readonly title: string;
  readonly subtitle: string;
  readonly domain: SpectrumNavDomain;
}

const WORKFLOW_LAUNCHER_STAGES = [
  { id: "storyworld", step: "01", domain: "character" as const, icon: PenLine, href: "/create?intent=my-story", ko: "기획·콘티", en: "Plan & Script", koSub: "이야기·대본", enSub: "Story & script" },
  { id: "bg3d", step: "02", domain: "3d" as const, icon: Box, href: "/studio/bg3d", ko: "3D·소재", en: "3D & Assets", koSub: "무대·캐릭터", enSub: "Stage & props" },
  { id: "comic", step: "03", domain: "draw" as const, icon: Paintbrush, href: "/studio/comic", ko: "작화·채색", en: "Draw & Color", koSub: "웹툰 캔버스", enSub: "Webtoon canvas" },
  { id: "production", step: "04", domain: "collab" as const, icon: Layers, href: "/production", ko: "검수·연재", en: "Review & Serial", koSub: "회차·팀 검수", enSub: "Episodes & team" },
  { id: "publish", step: "05", domain: "market" as const, icon: Send, href: "/studio/publish", ko: "출고·발견", en: "Publish", koSub: "규격 출고", enSub: "Export & share" },
] as const;

const validSegment = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 160;

async function expectedVisitScope(owner: string | null, project: string, doc: string): Promise<string | null> {
  if (owner === null) return "guest";
  if (!validSegment(owner) || !globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([project, doc, owner])));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function daysUntilIso(iso: string): number {
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((dayStart(new Date(iso)) - dayStart(new Date())) / 86_400_000);
}

function usePaletteResumeTarget(open: boolean): LauncherResumeTarget | null {
  const bi = useBilingual("command-palette");
  const userId = useApp((s) => s.userId);
  const [tabHref, setTabHref] = useState<string | null>(null);
  const [projects, setProjects] = useState<readonly LauncherProductionProject[] | null>(null);

  useEffect(() => {
    if (!open || typeof window === "undefined") { setTabHref(null); return; }
    let alive = true;
    let raw: string | null = null;
    try { raw = window.sessionStorage.getItem(TAB_DOCUMENT_VISIT_KEY); } catch { raw = null; }
    if (!raw || raw.length > 2400) { setTabHref(null); return; }
    void (async () => {
      try {
        const tuple: unknown = JSON.parse(raw);
        if (!Array.isArray(tuple) || tuple.length !== 3) return;
        const [project, doc, marker]: readonly unknown[] = tuple;
        if (!validSegment(project) || !validSegment(doc) || !validSegment(marker)) return;
        const expected = await expectedVisitScope(userId, project, doc);
        if (alive && expected && expected === marker) setTabHref(`/studio/p/${encodeURIComponent(project)}/d/${encodeURIComponent(doc)}`);
      } catch { if (alive) setTabHref(null); }
    })();
    return () => { alive = false; };
  }, [open, userId]);

  useEffect(() => {
    if (!open || !userId) { setProjects(null); return; }
    let alive = true;
    const controller = new AbortController();
    void apiFetch("/api/production/projects", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { projects: [] }))
      .then((data: { projects?: LauncherProductionProject[] }) => { if (alive) setProjects(Array.isArray(data.projects) ? data.projects : []); })
      .catch(() => { if (alive) setProjects(null); });
    return () => { alive = false; controller.abort(); };
  }, [open, userId]);

  return useMemo(() => {
    let derived = null;
    if (projects && projects.length > 0) {
      const sorted = [...projects].sort((a, b) => {
        const overdue = Number(b.overdueTaskCount > 0) - Number(a.overdueTaskCount > 0);
        if (overdue !== 0) return overdue;
        const aNext = a.nextReleaseAt ? new Date(a.nextReleaseAt).getTime() : Number.POSITIVE_INFINITY;
        const bNext = b.nextReleaseAt ? new Date(b.nextReleaseAt).getTime() : Number.POSITIVE_INFINITY;
        return aNext !== bNext ? aNext - bNext : a.title.localeCompare(b.title);
      });
      const top = sorted[0];
      const nearest = sorted.filter((p) => p.nextReleaseAt)
        .sort((a, b) => new Date(a.nextReleaseAt ?? "").getTime() - new Date(b.nextReleaseAt ?? "").getTime())[0];
      const epHref = (p: LauncherProductionProject) => `/production/projects/${encodeURIComponent(p.projectId)}/episodes`;
      derived = deriveNowCard({
        resume: top && (top.activeEpisodeCount > 0 || top.overdueTaskCount > 0)
          ? { href: epHref(top), projectTitle: top.title, summary: bi(`${top.title} · 진행 회차 ${top.activeEpisodeCount}개`, `${top.title} · ${top.activeEpisodeCount} active episode(s)`) }
          : null,
        deadline: nearest?.nextReleaseAt
          ? { href: epHref(nearest), label: bi(`${nearest.title} 다음 발행`, `Next release of ${nearest.title}`), daysUntil: daysUntilIso(nearest.nextReleaseAt) }
          : null,
        hasProject: true, startHref: "/create", allClearHref: top ? epHref(top) : "/home",
      }, bi);
    }
    if (derived?.ruleId === "deadline") {
      return { ruleId: "deadline", href: derived.href, title: derived.title, subtitle: derived.reason, domain: "collab" };
    }
    if (tabHref) {
      return {
        ruleId: "document", href: tabHref, domain: "draw",
        title: bi("방금 연 원고 바로 이어하기", "Resume your last manuscript"),
        subtitle: bi("이 탭에서 마지막으로 연 원고로 1클릭 복귀해요", "Jump right back to the page you opened in this tab"),
      };
    }
    if (derived?.ruleId === "resume") {
      return { ruleId: "resume", href: derived.href, title: derived.actionLabel, subtitle: derived.reason, domain: "collab" };
    }
    return null;
  }, [projects, tabHref, bi]);
}

export function CommandPaletteWorkflowLauncher({
  open,
  onNavigate,
  onSelectWorkflow,
  onSelectPipelineHandoff,
}: {
  readonly open: boolean;
  readonly onNavigate: (href: string) => void;
  readonly onSelectWorkflow: (match: StudioIntentRouteMatch) => void;
  readonly onSelectPipelineHandoff: (handoff: StudioPipelineHandoffAction) => void;
}) {
  const bi = useBilingual("command-palette");
  const resumeTarget = usePaletteResumeTarget(open);
  const ResumeIcon = resumeTarget?.ruleId === "deadline" ? CalendarClock : BookOpen;

  return (
    <div data-testid="command-palette-workflow-launcher" className="space-y-2 px-3 pb-2 pt-1">
      {resumeTarget ? (
        <button
          type="button"
          data-testid="command-palette-resume-card"
          data-spectrum-domain={resumeTarget.domain}
          onClick={() => onNavigate(resumeTarget.href)}
          className="atelier-chromatic-card group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-[border-color,background-color,transform] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <SpectrumNavIcon id={`resume-${resumeTarget.ruleId}`} domain={resumeTarget.domain} fallbackIcon={ResumeIcon} size={16} strokeWidth={1.75} badge scale="sm" />
          <span className="min-w-0 flex-1 break-keep">
            <span className="block truncate text-xs font-semibold text-fg">{resumeTarget.title}</span>
            <span className="block truncate text-xs text-fg-2">{resumeTarget.subtitle}</span>
          </span>
          <ArrowRight size={15} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" />
        </button>
      ) : null}

      <div data-testid="command-palette-workflow-stages" className="space-y-1.5">
        <p className="text-xs font-semibold text-fg-3 break-keep">
          {bi("5단계 웹툰 제작 공정 바로 열기", "Jump into the 5-step webtoon workflow")}
        </p>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
          {WORKFLOW_LAUNCHER_STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              data-testid={`command-palette-stage-${stage.step}`}
              data-spectrum-domain={stage.domain}
              onClick={() => onNavigate(stage.href)}
              className="atelier-chromatic-card flex min-h-11 flex-col items-start gap-1 rounded-xl p-2 text-left transition-[border-color,background-color,transform] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <span className="flex w-full items-center justify-between gap-1">
                <SpectrumNavIcon id={stage.id} domain={stage.domain} fallbackIcon={stage.icon} size={14} strokeWidth={1.75} badge scale="sm" />
                <span className="font-mono text-xs font-semibold tabular-nums text-fg-3">{stage.step}</span>
              </span>
              <span className="text-xs font-semibold leading-snug text-fg break-keep">{bi(stage.ko, stage.en)}</span>
              <span className="truncate text-xs leading-tight text-fg-3">{bi(stage.koSub, stage.enSub)}</span>
            </button>
          ))}
        </div>
      </div>

      <CommandPaletteAiQuickWorkflows onSelectWorkflow={onSelectWorkflow} onSelectPipelineHandoff={onSelectPipelineHandoff} />
    </div>
  );
}
