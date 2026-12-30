import { Box, ChevronDown, PenTool, ShieldCheck, Compass } from "lucide-react";
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import {
  getUnifiedAiAuxSettings,
  useUnifiedAiAuxSettings,
} from "@/shared/ai/unified-ai-settings";
import { useApp } from "@/shared/lib/store";
import { StudioArtworkSelectionContext } from "../cuttoon-editor/studio-artwork-selection";
import { StudioGeneratedModelContext, type StudioGeneratedModelInput } from "./studio-generated-3d-product-bridge";
import { StudioAi3dArtworkPreview } from "./StudioAi3dArtworkPreview";
import { StudioAi3dSessionKey } from "./StudioAi3dSessionKey";
import { StudioExternalModelImport } from "./StudioExternalModelImport";
import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { cn } from "@/shared/lib/utils";

import { Studio3dGenerationHttpClient } from "./studio-3d-generation-client";
import {
  consumeStudioAi3dSeedRequest,
  getPendingStudioAi3dSeedRequest,
  subscribeStudioAi3dSeedRequests,
  type StudioAi3dSeedRequest,
} from "./studio-ai-3d-seed-handoff";
import { STUDIO_3D_PROVIDERS, studio3dProviderKey } from "./studio-3d-provider-options";
import { aiStatusText } from "./studio-ai-status-i18n";
import { StudioAi3dGenerationPanel } from "./StudioAi3dGenerationPanel";
import { StudioConnectedStrokeProposalPanel } from "./StudioConnectedStrokeProposalPanel";

export interface StudioAdvancedAiToolsProps {
  readonly userId?: string;
  readonly onInsertGenerated3d?: ((input: StudioGeneratedModelInput) => void) | undefined;
  readonly onSaveGenerated3d?: (blob: Blob, revisionId: string, signal: AbortSignal) => Promise<void> | void;
  readonly onEditGenerated3dTexture?: (blob: Blob, revisionId: string) => Promise<void> | void;
}

const TAB_CLASS =
  "flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

type ToolTab = "stroke" | "three-d";

export function StudioAdvancedAiTools(props: StudioAdvancedAiToolsProps) {
  const bridge = useContext(StudioGeneratedModelContext);
  const userId = useApp(state => state.userId);
  const generation = useApp(state => state.authGeneration);
  // 작업자가 열어 둔 칸은 유지하고 원화·파일·내역만 계정과 원고별로 격리한다.
  const [active, setActive] = useState<ToolTab>("stroke");
  const [expanded, setExpanded] = useState(false);
  const inbox = bridge?.artwork;
  const sameOwner = !inbox || (inbox.account?.isCurrent() && inbox.ownerId === (props.userId ?? null));
  return <AdvancedTools key={JSON.stringify([bridge?.scope, inbox?.enabled, userId, props.userId, generation, inbox?.account?.revision])}
    {...props} userId={sameOwner ? props.userId : undefined} active={active} setActive={setActive} expanded={expanded} setExpanded={setExpanded} />;
}

function AdvancedTools({
  active, setActive, expanded, setExpanded,
  userId,
  onInsertGenerated3d,
  onSaveGenerated3d,
  onEditGenerated3dTexture,
}: StudioAdvancedAiToolsProps & {
  readonly active: ToolTab;
  readonly setActive: (tab: ToolTab) => void;
  readonly expanded: boolean;
  readonly setExpanded: (open: boolean) => void;
}) {
  const [seedRequest, setSeedRequest] = useState<StudioAi3dSeedRequest | null>(null);
  const inbox = useContext(StudioGeneratedModelContext)?.artwork;
  const selection = useContext(StudioArtworkSelectionContext);
  useEffect(() => {
    if (seedRequest?.selectionCurrent?.() === false) setSeedRequest(null);
  }, [seedRequest, selection]);

  useLayoutEffect(() => {
    const applySeed = (candidate: StudioAi3dSeedRequest | null) => {
      if (!candidate) return;
      const consumed = consumeStudioAi3dSeedRequest(candidate.id, inbox);
      if (!consumed) return;
      if (inbox && (inbox.ownerId !== (userId ?? null) || inbox.ownerId !== useApp.getState().userId)) return;
      setSeedRequest(consumed);
      setActive("three-d");
      setExpanded(true);
    };
    applySeed(getPendingStudioAi3dSeedRequest(inbox));
    return subscribeStudioAi3dSeedRequests(applySeed, inbox);
  }, [inbox, setActive, setExpanded, userId]);
  const rawId = useId().replace(/:/gu, "");
  const tabId = (tab: ToolTab) => `studio-advanced-ai-${rawId}-tab-${tab}`;
  const panelId = (tab: ToolTab) => `studio-advanced-ai-${rawId}-panel-${tab}`;
  const selectTab = (tab: ToolTab) => {
    if (tab !== "three-d") setSeedRequest(null);
    setActive(tab);
  };
  const removeArtwork = () => {
    setSeedRequest(null);
    document.getElementById(tabId("three-d"))?.focus();
  };
  const aux = useUnifiedAiAuxSettings();
  const availableProviders = STUDIO_3D_PROVIDERS.filter((provider) => Boolean(studio3dProviderKey(aux.settings, provider)));
  const hasProviderKey = availableProviders.length > 0;
  // 키가 없어도 본인이 이전에 완성한 모델은 직접 요청했을 때만 불러온다.
  const [historyOwner, setHistoryOwner] = useState<string>();
  const showPanel = hasProviderKey || (userId !== undefined && historyOwner === userId);
  const client = useMemo(
    () => userId && showPanel
      ? new Studio3dGenerationHttpClient({
          userId,
          providerApiKeyFor: (provider) => studio3dProviderKey(getUnifiedAiAuxSettings(), provider),
        })
      : null,
    [showPanel, userId],
  );

  const moveTab = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: ToolTab,
  ) => {
    const next = event.key === "Home"
      ? "stroke"
      : event.key === "End"
        ? "three-d"
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? current === "stroke" ? "three-d" : "stroke"
          : event.key === "ArrowRight" || event.key === "ArrowDown"
            ? current === "three-d" ? "stroke" : "three-d"
            : null;
    if (!next) return;
    event.preventDefault();
    if (next === current) return;
    selectTab(next);
    globalThis.requestAnimationFrame(() => document.getElementById(tabId(next))?.focus());
  };

  return (
    <details
      open={expanded}
      onToggle={(event) => {
        if (!event.currentTarget.open) setSeedRequest(null);
        setExpanded(event.currentTarget.open);
      }}
      className="group shrink-0 overflow-hidden rounded-2xl border border-line-strong bg-panel/55"
      data-studio-advanced-ai-tools="true"
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
          <Compass size={17} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-left">
          <strong className="block text-xs font-bold text-fg">고급 공동 창작·3D</strong>
          <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
            검토형 획 제안과 개인 키 기반 3D 생성
          </span>
        </span>
        <span className="hidden items-center gap-1 rounded-full border border-good/30 bg-good/10 px-2 py-1 text-xs font-bold text-good sm:inline-flex">
          <ShieldCheck size={11} aria-hidden /> 원본 보존
        </span>
        <ChevronDown size={15} className="text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      {expanded ? (
      <div className="grid gap-3 border-t border-line p-3">
        <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="고급 AI 제작 도구">
          <button
            type="button"
            role="tab"
            id={tabId("stroke")}
            aria-controls={panelId("stroke")}
            aria-selected={active === "stroke"}
            tabIndex={active === "stroke" ? 0 : -1}
            onClick={() => selectTab("stroke")}
            onKeyDown={(event) => moveTab(event, "stroke")}
            className={cn(
              TAB_CLASS,
              active === "stroke"
                ? "border-accent bg-accent/10 text-accent"
                : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            )}
          >
            <PenTool size={14} aria-hidden />
            획 제안
            <span className="rounded-full bg-good/10 px-1.5 py-0.5 text-xs text-good">로컬</span>
          </button>
          <button
            type="button"
            role="tab"
            id={tabId("three-d")}
            aria-controls={panelId("three-d")}
            aria-selected={active === "three-d"}
            tabIndex={active === "three-d" ? 0 : -1}
            onClick={() => selectTab("three-d")}
            onKeyDown={(event) => moveTab(event, "three-d")}
            className={cn(
              TAB_CLASS,
              active === "three-d"
                ? "border-accent bg-accent/10 text-accent"
                : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            )}
          >
            <Box size={14} aria-hidden />
            AI 3D
            <span className="rounded-full bg-warn/10 px-1.5 py-0.5 text-xs text-warn">API · Agent</span>
          </button>
        </div>

        {active === "stroke" ? (
          <div
            id={panelId("stroke")}
            role="tabpanel"
            aria-labelledby={tabId("stroke")}
            className="grid gap-2"
          >
            <p className="rounded-xl border border-line bg-card/60 px-3 py-2 text-xs leading-relaxed text-fg-3">
              최근 확정한 획을 읽어 후보를 제안하고, 선택한 획만 한 번의 Undo 단위로 추가해요.
              원본 획은 자동으로 수정하지 않아요.
            </p>
            <StudioConnectedStrokeProposalPanel />
          </div>
        ) : null}
        {active === "three-d" ? (
          <div
            id={panelId("three-d")}
            role="tabpanel"
            aria-labelledby={tabId("three-d")}
            className="grid gap-2"
          >
            {seedRequest && (!client || !hasProviderKey) && (
              <StudioAi3dArtworkPreview key={seedRequest.id} file={seedRequest.file} onRemove={removeArtwork} />
            )}
            {!seedRequest && <StudioExternalModelImport onInsert={onInsertGenerated3d} />}
            {userId && <StudioAi3dSessionKey key={userId} />}
            {hasProviderKey && <p className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2">
              {aiStatusText("studio.aiStatus.gen3d.providerCredits", "선택한 3D 공급자의 개인 키와 크레딧으로 생성해요. Tripo Developer API 잔액과 Tripo Studio 구독 크레딧은 별도예요.")}
            </p>}
            {client ? (
              <StudioAi3dGenerationPanel
                key={JSON.stringify([userId, hasProviderKey])}
                client={client}
                availableProviders={availableProviders}
                seedFile={seedRequest?.file ?? null}
                seedRequestId={seedRequest?.id ?? null}
                selectionCurrent={seedRequest?.selectionCurrent}
                onRemoveArtwork={removeArtwork}
                onReplaceArtwork={() => setSeedRequest(null)}
                onInsertArtifact={onInsertGenerated3d ? (job, blob, placement) => { if (job.artifactRevision) return onInsertGenerated3d({ blob, revisionId: job.artifactRevision.id, placement }); } : undefined}
                onSaveArtifact={onSaveGenerated3d ? (job, blob, signal) => job.artifactRevision && onSaveGenerated3d(blob, job.artifactRevision.id, signal) : undefined}
                onOpenTextureEditor={onEditGenerated3dTexture ? (job, blob) => job.artifactRevision && onEditGenerated3dTexture(blob, job.artifactRevision.id) : undefined}
              />
            ) : (
              <>
              {userId ? <button type="button" className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold"
                onClick={() => setHistoryOwner(userId)}>
                {aiStatusText("studio.aiStatus.gen3d.openModels", "내가 완성한 3D 모델 불러오기")}
              </button> : null}
              <AiRecoveryNotice
                code={userId ? "not_configured" : "login_required"}
                message={
                  userId
                    ? aiStatusText("studio.aiStatus.gen3d.connectProvider", "새 모델을 만들려면 이 화면에서 3D 생성용 키를 연결해 주세요.")
                    : "3D 생성 작업 기록과 결과 자산을 안전하게 보관하려면 먼저 로그인한 뒤 개인 키를 연결하세요."
                }
              />
              </>
            )}
          </div>
        ) : null}
      </div>
      ) : null}
    </details>
  );
}
