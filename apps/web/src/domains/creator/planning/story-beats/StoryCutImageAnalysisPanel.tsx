import "../../localization/creator-media-i18n";
import { useId, useMemo, useState } from "react";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { useI18n, useT } from "@/shared/lib/i18n";
import { CreatorMediaLocaleBoundary } from "../../localization/CreatorMediaLocaleBoundary";
import type { PlotrDocumentState } from "./story-beat-types";
import { StoryImageAnalysisControl } from "./StoryImageAnalysisControl";
import { applyStoryImageAnalysis, StoryImageAnalysisError, type StoryImageAnalysisInput } from "./story-image-analysis";
import { storyStyleAnalysisRoutes } from "./story-style-analysis";
import { useStoryStyleAuth } from "./use-story-style-auth";

interface Props {
  readonly document: PlotrDocumentState;
  readonly cutId: string;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (previous: PlotrDocumentState) => PlotrDocumentState,
    notice?: string,
    guard?: () => boolean,
  ) => boolean | void | Promise<boolean | void>;
}

/** 기존 컷 편집기의 최신 원고 트랜잭션과 명시적 AI 연결 선택을 묶는다. */
export function StoryCutImageAnalysisPanel(props: Props) {
  const auth = useStoryStyleAuth();
  return <CreatorMediaLocaleBoundary><AnalysisPanelSession
    key={JSON.stringify([auth.actorId, auth.authRevision, props.document.projectId, props.cutId])}
    {...props} actorId={auth.actorId} authRevision={auth.authRevision} /></CreatorMediaLocaleBoundary>;
}

function AnalysisPanelSession({ document, cutId, disabled = false, onUpdateDocument, actorId, authRevision }: Props & {
  readonly actorId: string | null;
  readonly authRevision: number;
}) {
  const t = useT(); const id = useId(); const language = useI18n((state) => state.lang) === "en" ? "en" : "ko";
  const snapshot = useUserAi();
  const routes = useMemo(() => storyStyleAnalysisRoutes(snapshot.configuration), [snapshot.configuration]);
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [scopeKey] = useState(() => JSON.stringify([document.projectId, cutId, authRevision, crypto.randomUUID()]));
  const route = routes.find((entry) => entry.routeId === selectedRouteId);
  const cut = document.cuts.find((entry) => entry.id === cutId);
  if (!cut?.generatedImage) return null;
  const input: StoryImageAnalysisInput = { cut, imageSrc: cut.generatedImage.dataUrl, scopeKey, language };
  return <div className="min-w-0 space-y-3" data-testid="story-cut-image-analysis-panel">
    <label htmlFor={`${id}-route`} className="block min-w-0 space-y-1 text-sm text-fg">
      <span>{t("creatorMedia.imageAnalysis.route")}</span>
      <select id={`${id}-route`} value={route?.routeId ?? ""} disabled={disabled || !routes.length}
        className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2 text-fg"
        onChange={(event) => setSelectedRouteId(event.target.value)}>
        <option value="">{t("creatorMedia.imageAnalysis.chooseRoute")}</option>
        {routes.map((entry) => <option key={entry.routeId} value={entry.routeId}>{entry.label} · {entry.textModel}</option>)}
      </select>
    </label>
    {!routes.length ? <a href="/settings/ai" className="inline-flex min-h-11 min-w-11 items-center text-sm text-fg underline">{t("creatorMedia.imageAnalysis.settings")}</a> : null}
    {route ? <p className="text-sm leading-6 text-fg-2">{t(route.costPolicy === "provider-free-tier" ? "creatorMedia.imageAnalysis.freeTerms" : "creatorMedia.imageAnalysis.paidTerms")}</p> : null}
    <StoryImageAnalysisControl input={input} disabled={disabled}
      selection={route ? { actorId, authRevision, revision: snapshot.revision, routeId: route.routeId } : null}
      routeLabel={route ? `${route.label} · ${route.textModel}` : ""}
      onApply={(receipt, choices, guard) => onUpdateDocument((previous) => {
        if (!guard() || previous.projectId !== document.projectId) throw new StoryImageAnalysisError("changed");
        const current = previous.cuts.find((entry) => entry.id === cutId);
        if (!current?.generatedImage) throw new StoryImageAnalysisError("changed");
        const next = applyStoryImageAnalysis({ cut: current, imageSrc: current.generatedImage.dataUrl, scopeKey, language }, receipt, choices);
        return { ...previous, cuts: previous.cuts.map((entry) => entry.id === cutId ? next : entry) };
      }, t("creatorMedia.imageAnalysis.applied"), guard)} />
  </div>;
}
