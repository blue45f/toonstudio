import {
  translateCurrentStaticSourceText,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  Clapperboard,
  Images,
  Languages,
  ListChecks,
  ScanEye,
  ScanText,
  Settings2,
  SlidersHorizontal,
  PenTool,
} from "lucide-react";
import { Suspense, useContext, useRef } from "react";

import { StudioMenuPopoverHeader, StudioMenuSubtabs } from "../workspace/chrome-tool-buttons";
import {
  StudioAdvancedAiTools,
  StudioAiAssistHub,
  StudioAiBackgroundPanel,
  StudioAiCharacterConsistencyPanel,
  StudioAiLoraTrainingPanel,
  StudioAiCompositionPanel,
  StudioDialogueSuggestPanel,
  StudioIntegrationsSettingsPanel,
  StudioPaletteSuggestPanel,
  StudioStockImagePanel,
  preloadStudioIntegrationsSettingsPanel,
  preloadStudioStockImagePanel,
} from "../studio-page-lazy-ui";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";

import { pushStudioAiRecentPrompt } from "./studio-ai-assist-ux";
import { useStudioPersonalImageRoute } from "./studio-ai-personal-image-route";
import { StudioGeneratedModelContext } from "./studio-generated-3d-product-bridge";
import { createStudioAiComicComposerHandoff } from "./studio-ai-comic-composer-handoff";
import { requestStudioAiComicComposerOpen } from "./studio-ai-comic-composer-intent";
import { requestStudioAiEpisodeProductionOpen } from "./studio-ai-episode-production-intent";
import { saveGenerated3dModelToBg3dLibrary } from "./studio-ai-3d-seed-handoff";
import { preloadStudioAiEpisodeProductionModal } from "./studio-ai-episode-production-loader";
import { requestStudioAiSuperSuiteOpen } from "./studio-ai-super-suite-intent";
import { requestStudioFreeLayerEdit, studioFreeLayerEditRouteNoticeKey } from "./studio-free-image-layer-edit-request";
import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";
import { preloadStudioAiSuperSuiteModal } from "./studio-ai-super-suite-loader";
import { StudioAiEpisodeProductionGateway } from "./StudioAiEpisodeProductionGateway";
import { StudioAiGenerationQueueGateway } from "./StudioAiGenerationQueueGateway";
import { StudioAiSuperSuiteGateway } from "./StudioAiSuperSuiteGateway";
import { StudioProductionWorkflowPanel } from "./StudioProductionWorkflowPanel";
import { StudioComicWorldDraftButton } from "./world/StudioComicWorldDraftButton";

import type { StudioMenu } from "../workspace/editor-tool-model";
import type { StudioServerAiProviderPreference } from "../workspace/server-ai-client";
import type { StudioAiEpisodeProductionPlan } from "./studio-ai-episode-production-director";
import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import type { PageState } from "../project/page-state";
import { useStudioLiveCanvasBridge } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import {
  useUserAi,
  userAiAutomaticExternalConnectionsForCapability,
} from "@/shared/ai/user-ai-store";
import { useT } from "@/shared/lib/i18n";

import "../lettering/studio-dialogue-ocr-i18n";
import "./studio-free-image-layer-edit-i18n";
import "../shading/studio-shading-depth-i18n";

export interface StudioAiToolPopoverBodyProps {
  readonly toolBelt: StudioToolBeltContentProps;
}

export function StudioAiToolPopoverBody({
  toolBelt,
}: StudioAiToolPopoverBodyProps) {
  const t = useT();
  const bt = useBilingual("StudioAiToolPopoverBody");
  const { data: session, ready: sessionReady, status: sessionStatus } = useSession();
  useUserAi();
  const lt = (fallback: string, key: string) => {
    const translated = t(key, fallback);
    return translated === key ? fallback : translated;
  };

  const {
    activePage,
    activeServerAiProviderLabel,
    aiAssistTool,
    aiBgBusy,
    aiBgError,
    aiBgPrompt,
    aiBgSize,
    aiCharacterBusy,
    aiCharacterError,
    aiCharacterPrompt,
    aiCompositionDraft,
    aiDialogueSuggestBusy,
    aiDialogueSuggestCandidates,
    aiDialogueSuggestError,
    aiDialogueSuggestIncludeContext,
    aiDialogueSuggestLockedTarget,
    aiDialogueSuggestSituation,
    aiPaletteSuggestBusy,
    aiPaletteSuggestError,
    aiPaletteSuggestion,
    aiPaletteSuggestMood,
    aiPaletteSuggestSavedMsg,
    aiRecentPrompts,
    aiSettings,
    configuredServerAiProviders,
    masterEditMode,
    menu,
    selected,
    serverAiProvider,
    serverAiStatus,
    setAiAssistTool,
    setAiBgPrompt,
    setAiBgSize,
    setAiCharacterPrompt,
    setAiCompositionDraft,
    setAiDialogueSuggestIncludeContext,
    setAiDialogueSuggestSituation,
    setAiPaletteSuggestMood,
    setAiRecentPrompts,
    setBg3dOpen,
    setDialogueTranslateOpen,
    setMenu,
    setScenarioOpen, setMannequinPoserOpen,
    setTool,
    textAiConfigured,
    textAiTransport,
  } = toolBelt;
  // 캔버스 삽입 같은 호스트 동작은 렌더마다 새로 만들어지므로 props가 아니라 안정 핸들러
  // 묶음으로만 전달된다(@ts-nocheck 호출 지점은 props 누락을 타입으로 잡지 못한다).
  const {
    addDialogueSuggestionToScript,
    addRenderedImage,
    announceDrawingShortcut,
    applyAiAssistPresetPrompt,
    beginTrackedStudioAiOperation,
    cancelSuggestDialogueLines,
    disarmAllPixelTools,
    executeSuggestColorPalette,
    executeSuggestDialogueLines,
    insertAiCompositionNote,
    insertDialogueSuggestionToSelected,
    insertStockImage,
    onCancelAiBackground,
    onCancelAiCharacter,
    onCancelSuggestColorPalette,
    onGenerateAiBackground,
    onGenerateAiCharacter,
    pendingTextAiProviderContext,
    openInspectorRoute,
    saveSuggestedPaletteToLibrary,
    settleTrackedTextAiOperation,
    updateAiSettings,
    updateServerAiProvider,
  } = toolBelt.stableHandlers;

  const assistToolAnchorRef = useRef<HTMLDivElement>(null);
  // LoRA 패널의 키 없는 안내가 캐릭터 일관성으로 보낼 때 키보드 포커스를 옮길 그 패널의 제목.
  const characterHeadingRef = useRef<HTMLHeadingElement>(null);
  const modelBridge = useContext(StudioGeneratedModelContext);
  const liveCanvasBridge = useStudioLiveCanvasBridge();
  const liveCanvasBridgeRef = useRef(liveCanvasBridge);
  liveCanvasBridgeRef.current = liveCanvasBridge;
  const agentCommitBlocked =
    masterEditMode
    || toolBelt.activeSurfaceReviewLocked
    || toolBelt.pageEditLocked
    || toolBelt.collaborationDocumentLocked;
  const agentCommitBlockedRef = useRef(agentCommitBlocked);
  agentCommitBlockedRef.current = agentCommitBlocked;
  const assemblyProjectId = liveCanvasBridge?.projectId;
  const prepareActivePageForAssembly = (expectedPageId: string | null): PageState | null => {
    const bridge = liveCanvasBridgeRef.current;
    if (!bridge || bridge.projectId !== assemblyProjectId || agentCommitBlockedRef.current
      || (expectedPageId && bridge.currentPageId !== expectedPageId)) return null;
    bridge.settlePendingFill?.();
    return (bridge.readPages?.() ?? bridge.pages).find((page) => page.id === bridge.currentPageId) ?? null;
  };
  const commitAssembledPage = (nextPage: PageState, expectedPage: PageState): boolean => {
    const bridge = liveCanvasBridgeRef.current;
    if (!bridge || bridge.projectId !== assemblyProjectId || agentCommitBlockedRef.current
      || bridge.currentPageId !== nextPage.id || expectedPage.id !== nextPage.id) return false;
    bridge.settlePendingFill?.();
    const latestPages = bridge.readPages?.() ?? bridge.pages;
    const currentPage = latestPages.find((page) => page.id === nextPage.id);
    // The assembler and rollback hold deep snapshots; never replace intervening edits.
    if (!currentPage || JSON.stringify(currentPage) !== JSON.stringify(expectedPage)) return false;
    return bridge.commitPages(latestPages.map((page) => (page.id === nextPage.id ? nextPage : page)));
  };

  const personalTextRoutes = userAiAutomaticExternalConnectionsForCapability("text");
  const personalTextConfigured = personalTextRoutes.length > 0;
  const personalFreeTextConfigured = personalTextRoutes.some((route) =>
    route.costPolicy === "provider-free-tier" || route.costPolicy === "openrouter-free"
  );
  const managedTextReady = textAiTransport.mode === "server"
    && serverAiStatus?.configured === true
    && (!serverAiStatus.requiresAuth || sessionStatus === "authenticated");
  const serverStatusPending = textAiTransport.mode === "server"
    && serverAiStatus === null
    && !personalTextConfigured;
  const serverSessionChecking = sessionReady === false
    && textAiTransport.mode === "server"
    && serverAiStatus?.configured === true
    && Boolean(serverAiStatus.requiresAuth)
    && !personalTextConfigured;
  const serverLoginRequired = sessionReady
    && textAiTransport.mode === "server"
    && serverAiStatus?.configured === true
    && Boolean(serverAiStatus.requiresAuth)
    && sessionStatus === "unauthenticated"
    && !personalTextConfigured;
  const textAiReady = personalTextConfigured
    || managedTextReady
    || (textAiTransport.mode !== "server" && textAiConfigured);
  // 개인 키로 이미지를 그릴 경로가 있을 때만 참(텍스트 키만 있으면 서버 무료 이미지 경로를 쓴다).
  const imageAiConfigured = useStudioPersonalImageRoute();

  const openTranslationSurface = (surface: "translate" | "qa" | "review" | "ocr") => {
    setDialogueTranslateOpen(surface);
    setMenu(null);
    announceDrawingShortcut(
      surface === "translate"
        ? "대사 번역 검토 화면을 열었어요."
        : surface === "qa"
          ? "현지화 QA와 말풍선 넘침 검사를 열었어요."
          : surface === "review"
            ? "번역 대조 검수 화면을 열었어요."
            : t("studio.aiToolPopover.comicOcrOpened", "그림 속 글자 번역 화면을 열었어요."),
    );
  };

  // 그림 레이어 AI 지우기·채우기·넓히기: 인스펙터에 열기 요청을 보내고 결과를 알린다(REA 8회차).
  const openLayerEdit = () => {
    const routed = requestStudioFreeLayerEdit("remove", Date.now(), { wakeInspector: false });
    const [noticeKey, noticeKo] = studioFreeLayerEditRouteNoticeKey(routed.outcome);
    if (routed.outcome !== "unsupported") {
      openInspectorRoute({ primary: "properties", image: "quick" });
      setMenu(null);
    }
    announceDrawingShortcut(routed.outcome === "unhandled"
      ? t("studio.productionWorkflow.openingInspector", "그림 도구 패널을 여는 중이에요.")
      : t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
  };
  const openShadingDepth = () => {
    const routed = requestStudioShadingAssistOpen("depth", Date.now(), { wakeInspector: false });
    const [noticeKey, noticeKo] = studioShadingAssistRouteNoticeKey(routed.outcome);
    if (routed.outcome !== "unsupported") {
      openInspectorRoute({ primary: "properties", image: "quick" });
      setMenu(null);
    }
    announceDrawingShortcut(routed.outcome === "unhandled"
      ? t("studio.productionWorkflow.openingInspector", "그림 도구 패널을 여는 중이에요.")
      : t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
  };

  const applyEpisodeProductionPlan = (plan: StudioAiEpisodeProductionPlan) => {
    if (masterEditMode) {
      announceDrawingShortcut(t("studio.aiToolPopover.masterEditAiCutDisabled", "마스터 편집 중에는 회차 AI 컷 제작을 사용할 수 없어요."));
      return;
    }
    const handoff = createStudioAiComicComposerHandoff(plan);
    requestStudioAiComicComposerOpen(handoff);
    setMenu(null);
    announceDrawingShortcut(
      `${handoff.totalCuts}컷 전체 제작 계획을 편집 가능한 후보 보드로 넘겼어요.`
    );
  };

  const applySuperSuitePrompt = (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const target = aiAssistTool === "character" ? "character" : "background";
    if (target === "character") setAiCharacterPrompt(trimmed);
    else setAiBgPrompt(trimmed);
    setAiAssistTool(target);
    setAiRecentPrompts(
      pushStudioAiRecentPrompt(globalThis.sessionStorage, target, trimmed)
    );
    setMenu("aiAssist");
    announceDrawingShortcut(
      target === "character"
        ? "슈퍼 스위트 프롬프트를 캐릭터 생성 도구에 적용했어요."
        : "슈퍼 스위트 프롬프트를 배경 생성 도구에 적용했어요."
    );
  };

  return (
    <>
      <StudioMenuPopoverHeader
        icon={SlidersHorizontal}
        title={lt("AI 연동", "studio.aiToolPopover.title")}
        description={lt(
          "회차 제작, 초안, 스톡, 시나리오를 연결하고, 키 설정은 연동 탭에서 관리해요.",
          "studio.aiToolPopover.description"
        )}
        className="shrink-0"
      />
      <StudioMenuSubtabs
        aria-label={lt("AI 메뉴 구역", "studio.aiToolPopover.menuAria")}
        className="shrink-0"
        activeId={
          menu === "aiAssist" || menu === "stockImage" || menu === "integrations"
            ? menu
            : translateCurrentStaticSourceText("domains.creator.ai.StudioAiToolPopoverBody", "en", "aiAssist")
        }
        onSelect={(id) => {
          if (id === "scenario") {
            if (masterEditMode) return;
            setScenarioOpen(true);
            setMenu(null);
            return;
          }
          if (id === "stockImage") preloadStudioStockImagePanel();
          if (id === "integrations") preloadStudioIntegrationsSettingsPanel();
          setMenu(id as StudioMenu);
        }}
        items={[
          {
            id: "aiAssist",
            label: lt("어시스트", "studio.aiToolPopover.tabAssist"),
            icon: PenTool,
            title: lt("회차 제작·배경·캐릭터·구도 제안", "studio.aiToolPopover.tabAssistTitle"),
          },
          {
            id: "scenario",
            label: lt("시나리오", "studio.aiToolPopover.tabScenario"),
            icon: Clapperboard,
            disabled: masterEditMode,
            title: masterEditMode
              ? lt("마스터 편집 중에는 사용할 수 없어요", "studio.aiToolPopover.tabScenarioDisabled")
              : lt("시나리오 설계", "studio.aiToolPopover.tabScenarioTitle"),
          },
          {
            id: "stockImage",
            label: lt("스톡", "studio.aiToolPopover.tabStock"),
            icon: Images,
            title: lt("Unsplash 무료 사진", "studio.aiToolPopover.tabStockTitle"),
          },
          {
            id: "integrations",
            label: lt("설정", "studio.aiToolPopover.tabIntegrations"),
            icon: Settings2,
            title: lt("자동 무료 AI·개인 키 설정", "studio.aiToolPopover.tabIntegrationsTitle"),
          },
        ]}
      />
      {menu === "aiAssist" && (
        <div
          className="pointer-events-auto relative z-[4] flex min-h-0 flex-1 flex-col isolate"
          data-studio-ai-pointer-shield="true"
        >
          <Suspense
            fallback={
              <StudioPanelLoading label={lt("AI 어시스트 패널을 여는 중...", "studio.aiToolPopover.panelLoadingAssist")} />
            }
          >
            <StudioAiAssistHub
              className="min-h-0 flex-1"
              activePage={activePage}
              onPrepareActivePage={prepareActivePageForAssembly}
              onCommitAssembledPage={commitAssembledPage}
              activeTool={aiAssistTool}
              onToolChange={setAiAssistTool}
              imageConfigured={imageAiConfigured}
              textConfigured={textAiReady}
              connectionOk={textAiReady || imageAiConfigured}
              connectionLabel={
                serverStatusPending || serverSessionChecking
                  ? lt("무료 AI 상태 확인 중", "studio.aiToolPopover.serverSessionChecking")
                  : serverLoginRequired
                    ? lt("무료 AI 준비됨 · 로그인 필요", "studio.aiToolPopover.serverLoginRequired")
                    : personalTextConfigured && sessionStatus === "unauthenticated"
                      ? personalFreeTextConfigured
                        ? lt("내 무료 API 연결됨", "studio.aiToolPopover.personalFreeConnected")
                        : lt("내 BYOK 연결됨", "studio.aiToolPopover.personalByokConnected")
                      : textAiConfigured
                      ? textAiTransport.mode === "server"
                      ? lt(
                          `${activeServerAiProviderLabel} 연결됨`,
                          "studio.aiToolPopover.serverProviderConnected"
                        ).replace("{provider}", activeServerAiProviderLabel)
                      : lt("내 API 연결됨", "studio.aiToolPopover.internalProviderConnected")
                  : imageAiConfigured
                    ? lt("이미지 API 연결됨", "studio.aiToolPopover.imageApiConnected")
                    : serverAiStatus?.configured
                      ? lt("로그인하면 자동 무료 AI 사용", "studio.aiToolPopover.serverLoginHint")
                      : lt("무료 AI 준비 중 · 개인 키 연결 가능", "studio.aiToolPopover.apiKeyNeed")
              }
              onOpenSettings={() => {
                preloadStudioIntegrationsSettingsPanel();
                setMenu("integrations");
              }}
              onPreloadSettings={preloadStudioIntegrationsSettingsPanel}
              onOpenEpisodeProduction={() => requestStudioAiEpisodeProductionOpen()}
              onPreloadEpisodeProduction={preloadStudioAiEpisodeProductionModal}
              onPreloadSuperSuite={preloadStudioAiSuperSuiteModal}
              recentState={aiRecentPrompts}
              onApplyPresetPrompt={applyAiAssistPresetPrompt}
              onOpenScenario={() => {
                if (masterEditMode) return;
                setScenarioOpen(true);
                setMenu(null);
              }}
              scenarioDisabled={masterEditMode}
              scenarioDisabledReason={translateCurrentStaticSourceText("domains.creator.ai.StudioAiToolPopoverBody", "ko", "마스터 편집 중에는 시나리오 제작을 사용할 수 없어요.")}
              onOpenSuperSuite={() => {
                requestStudioAiSuperSuiteOpen();
              }}
              providerSlot={
                <div className="grid gap-2">
                  {serverLoginRequired ? (
                    <AiRecoveryNotice
                      code="login_required"
                      message="로그인하면 현재 입력을 유지한 채 자동 무료 AI를 사용할 수 있어요. 로그인 없이 쓰려면 개인 무료 API 키를 연결하세요."
                      compact
                    />
                  ) : null}
                  {textAiTransport.mode === "server"
                    && configuredServerAiProviders.length > 0
                    && !serverLoginRequired
                    && !serverSessionChecking
                    && !(personalTextConfigured && sessionStatus === "unauthenticated") ? (
                    <div className="rounded-xl border border-line bg-card/35 p-2.5">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
                      <span>{lt("텍스트 AI 제공자", "studio.aiToolPopover.textAiProvider")}</span>
                      <select
                        value={serverAiProvider}
                        onChange={(event) =>
                          updateServerAiProvider(event.target.value as StudioServerAiProviderPreference)
                        }
                        className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-xs text-fg outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25"
                        aria-label={lt("서버 텍스트 AI 제공자", "studio.aiToolPopover.serverTextAiProviderAria")}
                      >
                        <option value="auto">{lt("자동 전환", "studio.aiToolPopover.serverProviderAuto")}</option>
                        {(serverAiStatus?.providers?.length
                          ? serverAiStatus.providers
                          : [
                              { id: "anthropic" as const, label: "ToonStudio 고성능 AI", configured: false, model: "" },
                              { id: "gemini" as const, label: "Gemini 무료", configured: false, model: "" },
                              { id: "qwen" as const, label: "Qwen 베이징 무료 할당량", configured: false, model: "" },
                              { id: "groq" as const, label: "Groq 무료", configured: false, model: "" },
                              { id: "sambanova" as const, label: "SambaNova 무료", configured: false, model: "" },
                              { id: "zai" as const, label: "Z.AI 무료 Flash", configured: false, model: "" },
                              { id: "mistral" as const, label: "Mistral 무료", configured: false, model: "" },
                              { id: "cloudflare" as const, label: "Cloudflare Workers AI 무료", configured: false, model: "" },
                              { id: "openrouter" as const, label: "OpenRouter 무료", configured: false, model: "" },
                              { id: "siliconflow" as const, label: "SiliconFlow 무료 텍스트", configured: false, model: "" },
                            ]
                        ).map((provider) => (
                          <option key={provider.id} value={provider.id} disabled={!provider.configured}>
                            {provider.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
                      {lt(
                        "무료 한도·요청 제한으로 추론 전에 거절된 경우에만 다음 무료 제공자로 전환해요. 네트워크 오류, 타임아웃, 5xx에는 중복 요청하지 않아요.",
                        "studio.aiToolPopover.serverFallbackMessage"
                      )}
                    </p>
                  </div>
                ) : null}
                </div>
              }
              toolPanel={
                <>
                  <StudioProductionWorkflowPanel
                    planningDisabled={masterEditMode} hasSelectedImage={selected?.type === "image"}
                    onOpenScenario={() => { if (!masterEditMode) { setScenarioOpen(true); setMenu(null); } }}
                    onOpenComposition={() => { setAiAssistTool("composition"); assistToolAnchorRef.current?.scrollIntoView({ block: "nearest" }); }}
                    onOpenPose={() => { setMannequinPoserOpen(true); setMenu(null); }}
                    onOpenLayerEdit={openLayerEdit}
                    onOpenShadingDepth={openShadingDepth}
                    onOpenImageInspector={(image) => openInspectorRoute({ primary: "properties", image })}
                    onLeavePopover={() => setMenu(null)}
                    onAnnounce={announceDrawingShortcut}
                  />
                  <section
                    className="rounded-xl border border-line bg-card/55 p-2"
                    aria-label="AI 번역·검수 바로가기"
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <strong className="text-xs font-bold text-fg-2">번역·검수</strong>
                      <span className="text-xs text-fg-3">현재 문서 기준</span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => openTranslationSurface("translate")}
                        data-studio-ai-translation-launcher="true"
                        className="flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left transition-colors hover:border-accent/45 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
                          <Languages size={14} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate text-xs font-bold text-fg">대사 번역</strong>
                          <span className="block truncate text-xs text-fg-3">검토 후 적용</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openTranslationSurface("qa")}
                        data-studio-ai-localization-qa-launcher="true"
                        className="flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left transition-colors hover:border-accent/45 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
                          <ScanText size={14} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate text-xs font-bold text-fg">현지화 QA</strong>
                          <span className="block truncate text-xs text-fg-3">넘침·문체 검사</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openTranslationSurface("review")}
                        data-studio-ai-translation-review-launcher="true"
                        className="col-span-2 flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left transition-colors hover:border-accent/45 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
                          <ListChecks size={14} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate text-xs font-bold text-fg">번역 대조 검수</strong>
                          <span className="block truncate text-xs text-fg-3">원문·번역 나란히 승인/수정 필요</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openTranslationSurface("ocr")}
                        data-studio-ai-comic-ocr-launcher="true"
                        className="col-span-2 flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left transition-colors hover:border-accent/45 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
                          <ScanEye size={14} aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <strong className="block truncate text-xs font-bold text-fg">{t("studio.aiToolPopover.comicOcr", "그림 속 글자 번역")}</strong>
                          <span className="block truncate text-xs text-fg-3">{t("studio.aiToolPopover.comicOcrHint", "기기 안에서 읽고, 지우고, 식자해요")}</span>
                        </span>
                      </button>
                    </div>
                  </section>
                  <div ref={assistToolAnchorRef} aria-hidden="true" />
                  {aiAssistTool === "background" ? (
                    <>
                    <StudioAiBackgroundPanel
                      configured={imageAiConfigured}
                      prompt={aiBgPrompt}
                      onPromptChange={setAiBgPrompt}
                      size={aiBgSize}
                      onSizeChange={setAiBgSize}
                      busy={aiBgBusy}
                      error={aiBgError}
                      onGenerate={onGenerateAiBackground}
                      onCancel={onCancelAiBackground}
                    />
                    {selected?.type === "image" && <StudioComicWorldDraftButton disabled={aiBgBusy} source={{ id: `background:${activePage.id}:${selected.id}`, description: aiBgPrompt, referenceImage: selected.src }}
                      label={bt("선택한 배경을 장소 초안으로 검토", "Review the selected background as a place draft")} />}
                    </>
                  ) : null}
                  {aiAssistTool === "character" ? (
                    <>
                    <StudioAiCharacterConsistencyPanel
                      configured={imageAiConfigured}
                      hasReference={selected?.type === "image"}
                      referenceThumbnail={selected?.type === "image" ? selected.src : null}
                      prompt={aiCharacterPrompt}
                      onPromptChange={setAiCharacterPrompt}
                      busy={aiCharacterBusy}
                      error={aiCharacterError}
                      onRequestSelectReference={() => {
                        disarmAllPixelTools();
                        setTool("select");
                        announceDrawingShortcut(
                          "기준 캐릭터 이미지를 선택하세요 · Esc로 취소",
                        );
                      }}
                      onGenerate={() => {
                        const prompt = aiCharacterPrompt.trim();
                        if (prompt) {
                          setAiRecentPrompts(
                            pushStudioAiRecentPrompt(globalThis.sessionStorage, "character", prompt)
                          );
                        }
                        onGenerateAiCharacter();
                      }}
                      onCancel={onCancelAiCharacter}
                      headingRef={characterHeadingRef}
                    />
                    <StudioAiLoraTrainingPanel
                      selectedImageSrc={selected?.type === "image" ? selected.src : null}
                      onInsertImage={(dataUrl, width, height) => {
                        addRenderedImage(dataUrl, width, height);
                      }}
                      // fal 키가 없을 때의 안내: 바로 위 캐릭터 일관성 자리로 스크롤하고 포커스도 그 제목으로 옮기거나
                      // (LoRA 패널에 남지 않게), 시나리오 AI 코믹 디렉터('화풍' 참조)를 연다. 마스터 편집 중에는 시나리오 단추를 숨긴다.
                      onShowCharacterConsistency={() => {
                        assistToolAnchorRef.current?.scrollIntoView({ block: "nearest" });
                        characterHeadingRef.current?.focus({ preventScroll: true });
                      }}
                      onOpenScenario={masterEditMode ? undefined : () => { setScenarioOpen(true); setMenu(null); }}
                    />
                    </>
                  ) : null}
                  {aiAssistTool === "composition" ? (
                    <StudioAiCompositionPanel
                      settings={aiSettings}
                      transport={textAiTransport}
                      configured={textAiReady}
                      sceneText={aiCompositionDraft}
                      onSceneTextChange={setAiCompositionDraft}
                      activePageId={activePage.id}
                      activePageLabel={activePage.name}
                      onInsertAsNote={insertAiCompositionNote}
                      onOperationStart={(prompt) => {
                        setAiRecentPrompts(
                          pushStudioAiRecentPrompt(globalThis.sessionStorage, "composition", prompt)
                        );
                        const provider = pendingTextAiProviderContext();
                        return beginTrackedStudioAiOperation("composition", {
                          kind: "text",
                          task: "composition",
                          provider: provider.provider,
                          model: provider.model,
                          transport: provider.transport,
                          promptVersion: 1,
                          prompt,
                          target: { pageId: activePage.id },
                          references: [],
                        });
                      }}
                      onOperationSettled={({ operationId, result, textProvenance, aborted }) => {
                        settleTrackedTextAiOperation(operationId, result, textProvenance, aborted);
                      }}
                    />
                  ) : null}
                  {aiAssistTool === "dialogue" ? (
                    <StudioDialogueSuggestPanel
                      configured={textAiReady}
                      situationText={aiDialogueSuggestSituation}
                      onSituationTextChange={setAiDialogueSuggestSituation}
                      hasContext={activePage.elements.some(
                        (el) => (el.type === "bubble" || el.type === "text") && el.text.trim().length > 0
                      )}
                      includeContext={aiDialogueSuggestIncludeContext}
                      onIncludeContextChange={setAiDialogueSuggestIncludeContext}
                      busy={aiDialogueSuggestBusy}
                      error={aiDialogueSuggestError}
                      candidates={aiDialogueSuggestCandidates}
                      onGenerate={() => {
                        const prompt = aiDialogueSuggestSituation.trim();
                        if (prompt) {
                          setAiRecentPrompts(
                            pushStudioAiRecentPrompt(globalThis.sessionStorage, "dialogue", prompt)
                          );
                        }
                        void executeSuggestDialogueLines();
                      }}
                      onGenerateLocally={() => void executeSuggestDialogueLines(true)}
                      onCancel={cancelSuggestDialogueLines}
                      canInsertToSelected={
                        !!selected && (selected.type === "bubble" || selected.type === "text")
                      }
                      lockedTarget={aiDialogueSuggestLockedTarget}
                      currentPageId={activePage.id}
                      currentSelectedId={selected?.id ?? null}
                      currentSelectedOriginalText={
                        selected && (selected.type === "bubble" || selected.type === "text")
                          ? selected.text
                          : null
                      }
                      onAddToScript={addDialogueSuggestionToScript}
                      onInsertToSelected={insertDialogueSuggestionToSelected}
                    />
                  ) : null}
                  {aiAssistTool === "palette" ? (
                    <StudioPaletteSuggestPanel
                      configured={textAiReady}
                      moodText={aiPaletteSuggestMood}
                      onMoodTextChange={setAiPaletteSuggestMood}
                      busy={aiPaletteSuggestBusy}
                      error={aiPaletteSuggestError}
                      suggestion={aiPaletteSuggestion}
                      savedMessage={aiPaletteSuggestSavedMsg}
                      onGenerate={() => {
                        const prompt = aiPaletteSuggestMood.trim();
                        if (prompt) {
                          setAiRecentPrompts(
                            pushStudioAiRecentPrompt(globalThis.sessionStorage, "palette", prompt)
                          );
                        }
                        void executeSuggestColorPalette();
                      }}
                      onCancel={onCancelSuggestColorPalette}
                      onSaveToLibrary={saveSuggestedPaletteToLibrary}
                    />
                  ) : null}
                  <StudioAiGenerationQueueGateway
                    documentId={activePage.id}
                    onAnnounce={announceDrawingShortcut}
                    onOpenAssistTool={(tool) => {
                      // AI 작업 바로가기: 같은 팝오버 위쪽의 실제 도구로 바꾸고 그 자리로 스크롤한다(알림은 바로가기가 한다).
                      setAiAssistTool(tool);
                      assistToolAnchorRef.current?.scrollIntoView({ block: "nearest" });
                    }}
                  />
                  <StudioAdvancedAiTools
                    key={modelBridge?.scope}
                    userId={session?.user.id}
                    onInsertGenerated3d={modelBridge && !masterEditMode ? (input) => {
                      if (!modelBridge.begin({ ...input, ownerId: session?.user.id ?? null })) {
                        throw new Error(bt("현재 원고에서 이 모델을 열 수 없어요. 페이지와 모델을 확인해 주세요.",
                          "Unable to open this model. Check the active page and model."));
                      }
                      setBg3dOpen(true);
                      setMenu(null);
                    } : undefined}
                    onSaveGenerated3d={async (blob, revisionId, signal) => {
                      try {
                        await saveGenerated3dModelToBg3dLibrary(blob, revisionId, session?.user.id, signal);
                        if (signal.aborted) return;
                        announceDrawingShortcut("생성된 3D 모델을 배경 3D 라이브러리에 저장했어요.");
                      } catch (error) {
                        if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
                        announceDrawingShortcut("3D 모델을 라이브러리에 저장하지 못했어요. GLB 다운로드로 보관해 주세요.");
                      }
                    }}
                  />
                </>
              }
            />
          </Suspense>
        </div>
      )}
      {menu === "stockImage" && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Suspense
            fallback={
              <StudioPanelLoading label={lt("스톡 사진 패널을 여는 중...", "studio.aiToolPopover.panelLoadingStock")} />
            }
          >
            <StudioStockImagePanel
              onInsert={insertStockImage}
              onOpenSettings={() => {
                preloadStudioIntegrationsSettingsPanel();
                setMenu("integrations");
              }}
            />
          </Suspense>
        </div>
      )}
      {menu === "integrations" && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Suspense
            fallback={
              <StudioPanelLoading
                label={lt("연동 설정 패널을 여는 중...", "studio.aiToolPopover.panelLoadingIntegrations")}
              />
            }
          >
            <StudioIntegrationsSettingsPanel aiSettings={aiSettings} onAiSettingsChange={updateAiSettings} />
          </Suspense>
        </div>
      )}

      <StudioAiEpisodeProductionGateway onApplyPlan={applyEpisodeProductionPlan} />

      <StudioAiSuperSuiteGateway onApplyPrompt={applySuperSuitePrompt} storyEditingBlocked={toolBelt.masterEditMode || toolBelt.activeSurfaceReviewLocked || toolBelt.pageEditLocked || toolBelt.collaborationDocumentLocked} />
    </>
  );
}
