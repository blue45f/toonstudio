import { Compass, Loader2, Search, ShieldCheck, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";

import { studioProjectSectionHref } from "../studio-project-views";
import { BUTTON, CARD, stateLabel } from "./creator-intelligence-panel-constants";
import type {
  CreatorIntelligenceProviderState,
  CreatorIntelligenceStatus,
} from "./studio-creator-intelligence-client";

export function ProviderBadge({
  state,
  locale,
}: {
  readonly state: CreatorIntelligenceProviderState;
  readonly locale: "ko" | "en";
}) {
  const tone = state === "ready"
    ? "border-good/30 bg-good/10 text-good"
    : state === "disabled"
      ? "border-warn/30 bg-warn/10 text-warn"
      : "border-line bg-raised text-fg-3";
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${tone}`}>
      {stateLabel(state, locale)}
    </span>
  );
}

export function ToolHeader({ icon: Icon, title, detail }: { readonly icon: typeof Search; readonly title: string; readonly detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent"><Icon size={18} aria-hidden="true" /></span>
      <div><h3 className="font-bold text-fg">{title}</h3><p className="mt-1 text-sm leading-6 text-fg-2">{detail}</p></div>
    </div>
  );
}

export function CreatorIntelligenceHeroCard({
  locale,
  savedCounts,
}: {
  readonly locale: "ko" | "en";
  readonly savedCounts: readonly (readonly [string, number])[];
}) {
  return (
    <div className={`${CARD} overflow-hidden bg-gradient-to-br from-accent-soft/50 via-panel to-panel`}>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
            <Compass size={14} aria-hidden="true" /> Creator Intelligence
          </div>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-fg">
            {locale === "ko" ? "창작 워크플로우를 프로젝트 하나로 연결" : "Connect the creative workflow in one project"}
          </h2>
          <p className="mt-3 text-sm leading-7 text-fg-2">
            {locale === "ko"
              ? "기존 로컬 제작 엔진은 그대로 재사용하고, 외부 API가 필요한 기능만 권리·비용 게이트를 거쳐 선택적으로 연결해요. 외부 키는 브라우저 저장소에 남기지 않아요."
              : "Existing local production engines stay authoritative. External APIs are optional, rights/cost-gated providers, and their keys are never stored in browser project data."}
          </p>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {savedCounts.map(([label, count]) => (
            <div key={label} className="min-w-20 rounded-2xl border border-line bg-canvas/80 p-3 text-center">
              <p className="text-lg font-bold text-fg">{count}</p><p className="text-xs text-fg-3">{label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CreatorIntelligenceProviderStatusCard({
  providerStatus,
  paidExecutionReady,
  locale,
}: {
  readonly providerStatus: CreatorIntelligenceStatus | null;
  readonly paidExecutionReady: boolean;
  readonly locale: "ko" | "en";
}) {
  return (
    <div className={CARD}>
      <ToolHeader icon={ShieldCheck} title={locale === "ko" ? "외부 Provider 상태" : "External provider status"} detail={locale === "ko" ? "유료·상업 라이선스·개인정보 전송이 가능한 기능은 명시적으로 활성화된 경우에만 호출해요." : "Paid, commercially gated, or externally processed capabilities only call providers after explicit operator enablement."} />
      <div className="mt-4 flex flex-wrap gap-2">
        {providerStatus ? (
          <>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Paid AI <ProviderBadge state={paidExecutionReady ? "ready" : "disabled"} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Openverse <ProviderBadge state={providerStatus.references.openverse.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Pexels <ProviderBadge state={providerStatus.references.pexels.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Pixabay <ProviderBadge state={providerStatus.references.pixabay.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">DeepL <ProviderBadge state={providerStatus.translation.deepl.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Scene <ProviderBadge state={providerStatus.scene.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">AniList <ProviderBadge state={providerStatus.anilist.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Freesound <ProviderBadge state={providerStatus.freesound.status} locale={locale} /></span>
            <span className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs">Meshy <ProviderBadge state={providerStatus.meshy.status} locale={locale} /></span>
          </>
        ) : <span className="inline-flex items-center gap-2 text-sm text-fg-3"><Loader2 className="size-4 animate-spin" /> {locale === "ko" ? "상태 확인 중" : "Checking providers"}</span>}
      </div>
    </div>
  );
}

export function CreatorIntelligenceFooterCard({
  projectId,
  locale,
}: {
  readonly projectId: string;
  readonly locale: "ko" | "en";
}) {
  return (
    <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
      <div><p className="font-bold text-fg">{locale === "ko" ? "기존 제작 엔진 연결 완료" : "Existing production engines remain connected"}</p><p className="mt-1 text-sm text-fg-2">Pose · Continuity · Lettering · Localization QA · CRDT Review · Lift3D · Preflight · Timeline/Relations · Motion Comic</p></div>
      <div className="flex flex-wrap gap-2"><Link className={BUTTON} to={`/studio/work/${encodeURIComponent(projectId)}/canvas`}><Compass size={15} /> Canvas</Link><Link className={BUTTON} to={studioProjectSectionHref(projectId, "review", "comments")}><UsersRound size={15} /> Review</Link><Link className={BUTTON} to={studioProjectSectionHref(projectId, "export", "preflight")}><ShieldCheck size={15} /> Preflight</Link></div>
    </div>
  );
}
