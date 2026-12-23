import { ChevronDown, Clapperboard, Cpu, KeyRound, LayoutGrid, Lightbulb, PenLine, Rows3, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { GEMINI_GROUNDING_FILES_ANCHOR } from "@/shared/ai/gemini-native-tools-files";
import { useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { setUserAiConfiguration, useUserAi } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration, UserAiConnection } from "@/shared/ai/user-ai-types";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  StudioSimpleAiSetupCard,
  createInitialAiWaterfallState,
  getUserByokProviderGuide,
  registerUserByokKeyInState,
  type AiSimpleModePreferences,
  type AiWaterfallState,
  type StudioSimpleAiKeyRegistrationPayload,
} from "../ai-simple-setup";
import { getStudioServerAiStatus, type StudioServerAiStatus } from "../workspace/server-ai-client";
import { StudioStoryToolsHubLinks } from "../story-tools/StudioStoryToolsHubLinks";

import { AiCreativeDirectorPanel } from "./AiCreativeDirectorPanel";
import { AiStudioSurfaceCards } from "./AiStudioSurfaceNav";
import { useAiStudioSurfaceItems } from "./ai-studio-surface-items";
import { AiToolPicker } from "./AiToolPicker";
import type { AiToolGroupId } from "./ai-tool-groups";
import { CreditCascadePriorityPanel } from "./CreditCascadePriorityPanel";
import { CreditUtilizationPlaybookSection } from "./CreditUtilizationPlaybookSection";
import { PersonalInferenceVisualStrip } from "./PersonalInferenceVisualStrip";
import { PersonalInferenceWorkbenchSection } from "./PersonalInferenceWorkbenchSection";
import { AI_STAGE_CARDS } from "./personal-inference-stage-cards";
import { PersonalRuntimeWorkspace } from "./PersonalRuntimeWorkspace";
import { AI_DIRECTOR_ANCHOR, AI_RUNTIME_ANCHOR } from "./ai-studio-hub";
import { CREDIT_PLAYBOOK_ANCHOR } from "./credit-utilization-playbook";
import { GEMINI_CACHE_BATCH_ANCHOR } from "./gemini-cache-batch-engine";
import {
  CLOUD_BYOK_ENDPOINT_SPECS,
  describeByokForCreditCascade,
  detectByokFromConfiguration,
  isLocalOllamaByok,
} from "./personal-inference-byok";
import {
  buildPersonalInferenceStageCsv,
  downloadPersonalInferenceCsv,
  parseAiStageCategoryParam,
  type AiStageCategory,
} from "./personal-inference-csv";
import { useHashAnchorScroll } from "./useHashAnchorScroll";

const GeminiCacheBatchWorkbench = lazyRetry(
  () => import("./GeminiCacheBatchWorkbench"),
  "GeminiCacheBatchWorkbench",
);
const GeminiGroundedResearchAndFilePanel = lazyRetry(
  () => import("./GeminiGroundedResearchAndFilePanel"),
  "GeminiGroundedResearchAndFilePanel",
);

const GENERATION_SETTINGS_ANCHOR = "ai-generation-settings";
const HUB_ANCHORS: readonly string[] = [
  AI_DIRECTOR_ANCHOR,
  "ai-credit-cascade",
  CREDIT_PLAYBOOK_ANCHOR,
  GEMINI_CACHE_BATCH_ANCHOR,
  GEMINI_GROUNDING_FILES_ANCHOR,
  "ai-stage-workbench",
  "ai-tools",
  AI_RUNTIME_ANCHOR,
  GENERATION_SETTINGS_ANCHOR,
];
const STAGE_HASH = "#ai-stage-workbench";
/** 이 해시로 들어오면 "영상·3D" 갈래를 먼저 고른다(감춘 갈래는 화면에 없어 스크롤할 곳이 없다). */
const RUNTIME_HASHES: readonly string[] = [`#${AI_RUNTIME_ANCHOR}`, `#${GENERATION_SETTINGS_ANCHOR}`];
const CREDIT_WORKBENCH_HASHES: readonly string[] = [
  "#ai-credit-cascade",
  `#${CREDIT_PLAYBOOK_ANCHOR}`,
  `#${GEMINI_CACHE_BATCH_ANCHOR}`,
  `#${GEMINI_GROUNDING_FILES_ANCHOR}`,
];

/** 섹션 주소가 가리키는 갈래. 감춰 둔 섹션은 먼저 보여야 스크롤할 수 있다. */
function groupForHash(hash: string): AiToolGroupId | null {
  if (hash === `#${AI_DIRECTOR_ANCHOR}`) return "idea";
  if (hash === STAGE_HASH) return "stage";
  if (hash === "#ai-tools") return "terms";
  if (RUNTIME_HASHES.includes(hash)) return "runtime";
  return CREDIT_WORKBENCH_HASHES.includes(hash) ? "setup" : null;
}

const AI_LAB_SIMPLE_PREFS_STORAGE_KEY = "toonstudio:ai-lab:simple-preferences:v1";

type ServerAiStatusWithPremium = StudioServerAiStatus & {
  readonly premium?: {
    readonly configured?: boolean;
    readonly automatic?: boolean;
    readonly model?: string;
  };
};

function readStoredSimpleAiPreferences(): Partial<AiSimpleModePreferences> {
  try {
    const raw = globalThis.localStorage?.getItem(AI_LAB_SIMPLE_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    return {
      ...(typeof record.autoBestQuality === "boolean" ? { autoBestQuality: record.autoBestQuality } : {}),
      ...(typeof record.preferOfflineZeroCost === "boolean"
        ? { preferOfflineZeroCost: record.preferOfflineZeroCost }
        : {}),
      ...(typeof record.taskCategory === "string"
        ? { taskCategory: record.taskCategory as AiSimpleModePreferences["taskCategory"] }
        : {}),
      ...(typeof record.preferredModelOverride === "string" || record.preferredModelOverride === null
        ? { preferredModelOverride: record.preferredModelOverride }
        : {}),
      ...(typeof record.temperature === "number" ? { temperature: record.temperature } : {}),
      ...(typeof record.maxOutputTokens === "number" ? { maxOutputTokens: record.maxOutputTokens } : {}),
      ...(typeof record.systemPromptNote === "string" ? { systemPromptNote: record.systemPromptNote } : {}),
    };
  } catch {
    return {};
  }
}

function writeStoredSimpleAiPreferences(next: AiSimpleModePreferences): void {
  try {
    globalThis.localStorage?.setItem(AI_LAB_SIMPLE_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장 공간 제한 시에도 현재 세션 상태는 유지한다.
  }
}

/**
 * `/studio/ai-lab` — AI 창작 허브.
 * 1) Luna 제안 목록으로 시작하고, 2) AI 화면별 비용·키·데이터 조건을 한눈에 비교한 뒤,
 * 3) 필요하면 내 Creator Runtime으로 영상·3D 변환을 이어간다.
 */
export function PersonalInferencePage() {
  const bt = useBilingual("PersonalInferencePage");
  const surfaceItems = useAiStudioSurfaceItems("director");
  useDocumentTitle(bt("AI 크리에이티브 디렉터 · ToonStudio", "AI creative director · ToonStudio"));
  useHashAnchorScroll(HUB_ANCHORS);

  const { hash, key: locationKey } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const stageCategory = parseAiStageCategoryParam(searchParams.get("stage"));
  const aux = useUnifiedAiAuxSettings();
  const userAi = useUserAi();
  const runtimeConnected = Boolean(aux.settings.creatorRuntimeBaseUrl && aux.settings.creatorRuntimeToken);
  const [creditWorkbenchOpen, setCreditWorkbenchOpen] = useState(() => CREDIT_WORKBENCH_HASHES.includes(hash));
  const [simpleAiSetupOpen, setSimpleAiSetupOpen] = useState(false);
  const [picked, setPicked] = useState<AiToolGroupId | null>(
    () => groupForHash(hash) ?? (searchParams.has("stage") ? "stage" : runtimeConnected ? "runtime" : null),
  );
  const groupRef = useRef<HTMLDivElement>(null);
  const pickGroup = (next: AiToolGroupId | null) => {
    setPicked(next);
    if (next === "setup") setSimpleAiSetupOpen(true);
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => groupRef.current?.scrollIntoView?.({ behavior: smooth ? "smooth" : "auto", block: "start" }));
  };
  const [copiedLink, setCopiedLink] = useState(false);
  const [serverAiStatus, setServerAiStatus] = useState<ServerAiStatusWithPremium | null>(null);
  const [serverStatusChecked, setServerStatusChecked] = useState(false);
  const [localOllamaByok, setLocalOllamaByok] = useState<AiWaterfallState["userByok"]>(null);
  const [simplePreferences, setSimplePreferences] = useState<Partial<AiSimpleModePreferences>>(
    () => readStoredSimpleAiPreferences(),
  );
  const [setupFeedbackKo, setSetupFeedbackKo] = useState<string | null>(null);

  useEffect(() => {
    const group = groupForHash(hash);
    if (group) setPicked(group);
    if (CREDIT_WORKBENCH_HASHES.includes(hash)) setCreditWorkbenchOpen(true);
    // 같은 해시의 링크를 다시 눌러도 갈래가 열리게 이동마다 바뀌는 key도 함께 본다.
  }, [hash, locationKey]);

  useEffect(() => {
    let active = true;
    getStudioServerAiStatus()
      .then((status) => {
        if (!active) return;
        setServerAiStatus(status as ServerAiStatusWithPremium);
        setServerStatusChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setServerAiStatus(null);
        setServerStatusChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectStageCategory = (nextStage: AiStageCategory) => {
    setCopiedLink(false);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextStage === "all") next.delete("stage"); else next.set("stage", nextStage);
      return next;
    }, { replace: true });
  };

  const userKeyFromStore = useMemo(
    () => detectByokFromConfiguration(userAi.configuration),
    [userAi.configuration],
  );
  const activeUserByok = userKeyFromStore ?? localOllamaByok;
  const cascadeUserByok = useMemo(
    () => describeByokForCreditCascade(activeUserByok),
    [activeUserByok],
  );
  const localOllamaConnected = isLocalOllamaByok(activeUserByok);
  const localComfyUiConnected = useMemo(() => {
    const raw = aux.settings.creatorRuntimeBaseUrl?.trim();
    if (!raw) return false;
    try {
      const parsed = new URL(raw);
      const isLocalHost = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]";
      return isLocalHost && parsed.port === "8188";
    } catch {
      return false;
    }
  }, [aux.settings.creatorRuntimeBaseUrl]);

  const serverPoolConnected = Boolean(serverAiStatus?.configured || serverAiStatus?.premium?.configured);

  const waterfallState = useMemo<AiWaterfallState>(() => {
    const quotaLimit = serverAiStatus?.quota?.dailyTokenLimit ?? 120_000;
    return createInitialAiWaterfallState({
      tier1GeminiFree: {
        totalTokens: quotaLimit,
        remainingTokens: serverPoolConnected ? quotaLimit : 0,
      },
      tier2OpenRouterFree: {
        totalTokens: 80_000,
        remainingTokens: serverAiStatus?.configured ? 80_000 : 0,
      },
      userByok: activeUserByok,
      localOfflineReady: true,
      serverPoolConnected,
    });
  }, [serverAiStatus, activeUserByok, serverPoolConnected]);

  const handleSaveUserApiKey = (payload: StudioSimpleAiKeyRegistrationPayload) => {
    if (payload.providerId === "ollama") {
      const next = registerUserByokKeyInState(waterfallState, "ollama", {
        valid: true, reasonKo: null, maskedFingerprint: payload.maskedFingerprint, normalizedEndpointUrl: payload.endpointUrl,
      }, getUserByokProviderGuide("ollama").defaultModel);
      setLocalOllamaByok(next.userByok);
      setSetupFeedbackKo(`로컬 Ollama 엔드포인트(${payload.endpointUrl ?? "http://127.0.0.1:11434"})를 연결했어요.`);
      return;
    }

    const spec = CLOUD_BYOK_ENDPOINT_SPECS[payload.providerId];
    const connId = `ai-lab-${spec.id}`;
    const existing = userAi.configuration.connections.filter((item) => item.id !== connId);
    const nextConnection: UserAiConnection = {
      id: connId,
      label: spec.label,
      baseUrl: spec.baseUrl,
      apiKey: payload.apiKey,
      textModel: spec.defaultModel,
      imageModel: "",
      imageGenerationPath: "/images/generations",
      imageEditPath: "/images/edits",
      chatCompletionsPath: spec.chatCompletionsPath,
      costPolicy: spec.costPolicy,
      enabled: true,
      priority: 100,
      ...(spec.id === "openrouter" ? { openRouterFreeBillingConfirmed: true } : {}),
    };
    const nextConfig: UserAiConfiguration = {
      ...userAi.configuration,
      version: 1,
      connections: [nextConnection, ...existing],
      assignments: { ...userAi.configuration.assignments, text: connId },
    };
    setUserAiConfiguration(nextConfig);
    setLocalOllamaByok(null);
    setSetupFeedbackKo(`${spec.label} 개인 키(${payload.maskedFingerprint})를 현재 세션 보관함에 저장했어요.`);
  };

  const handlePreferencesChange = (nextPrefs: AiSimpleModePreferences) => {
    setSimplePreferences(nextPrefs);
    writeStoredSimpleAiPreferences(nextPrefs);
  };

  const handleContinueOfflineZeroCost = () => {
    const merged: AiSimpleModePreferences = {
      autoBestQuality: simplePreferences.autoBestQuality ?? true,
      preferOfflineZeroCost: true,
      taskCategory: simplePreferences.taskCategory ?? "story-dialogue",
      preferredModelOverride: simplePreferences.preferredModelOverride ?? null,
      temperature: simplePreferences.temperature ?? 0.72,
      maxOutputTokens: simplePreferences.maxOutputTokens ?? 2048,
      systemPromptNote: simplePreferences.systemPromptNote ?? "",
    };
    setSimplePreferences(merged);
    writeStoredSimpleAiPreferences(merged);
    setSetupFeedbackKo("오프라인 ₩0 로컬 모드로 전환했고 다음 방문에도 유지돼요.");
  };

  const serverStatusBadgeKo = !serverStatusChecked
    ? "서버 상태 확인 중..."
    : serverAiStatus?.premium?.configured
      ? `서버 Claude 연결됨 (${serverAiStatus.premium.model || "claude-sonnet-5-5"})`
      : serverAiStatus?.configured
        ? `서버 공용 AI 연결됨 (${serverAiStatus.provider})`
        : "서버 AI 미연결 (오프라인·로컬 모드)";

  const userKeyStatusBadgeKo = activeUserByok?.configured
    ? `내 키 연결됨 (${getUserByokProviderGuide(activeUserByok.providerId).labelKo} · ${activeUserByok.keyFingerprint ?? "보관 중"})`
    : "내 연결 키 없음 (키 없이도 기본 편집 가능)";

  const groupItems: readonly { readonly id: AiToolGroupId; readonly label: string; readonly icon: LucideIcon; readonly scene: SceneId }[] = [
    { id: "idea", label: bt("아이디어 받기", "Get ideas"), icon: Lightbulb, scene: "tophat" },
    { id: "write", label: bt("글·코믹", "Write"), icon: PenLine, scene: "draw" },
    { id: "stage", label: bt("단계별", "By stage"), icon: Rows3, scene: "slice" },
    { id: "setup", label: bt("AI 연결", "Connect"), icon: KeyRound, scene: "key" },
    { id: "runtime", label: bt("영상·3D", "Video & 3D"), icon: Clapperboard, scene: "engine" },
    { id: "terms", label: bt("쓰는 조건", "Terms"), icon: ShieldCheck, scene: "pact" },
  ];
  const visibleStageCards = stageCategory === "all"
    ? AI_STAGE_CARDS
    : AI_STAGE_CARDS.filter((card) => card.category === stageCategory);

  const handleCopyWorkbenchLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/ai-lab${suffix ? `?${suffix}` : ""}${hash}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportWorkbenchCsv = () => {
    const rows = visibleStageCards.map((card) => ({
      id: card.id,
      category: card.category,
      badgeKo: card.badge.ko,
      titleKo: card.title.ko,
      href: card.href,
    }));
    const csv = buildPersonalInferenceStageCsv(rows, {
      serverConnected: serverPoolConnected, userByokConnected: Boolean(activeUserByok?.configured), preferOfflineZeroCost: Boolean(simplePreferences.preferOfflineZeroCost),
    });
    downloadPersonalInferenceCsv("toonstudio-ai-stage-workbench.csv", csv);
  };

  return (
    <div data-ai-hub="director" className="min-w-0 break-keep">
      <Container size="wide" className="space-y-4 py-4 sm:space-y-6 sm:py-6">
        <div ref={groupRef} className="scroll-mt-24">
        <SceneHead
          scene="cabin"
          size="strip"
          title={bt("AI 도우미", "AI helper")}
          corner={picked ? (
            <SceneSwitch
              label={bt("AI 도구 갈래", "AI tool groups")}
              items={[
                { id: "all", label: bt("모두 보기", "All tools"), icon: LayoutGrid, scene: "cabin", active: false, onSelect: () => pickGroup(null) },
                ...groupItems.map((item) => ({ ...item, active: item.id === picked, onSelect: () => pickGroup(item.id) })),
              ]}
            />
          ) : undefined}
          {...(picked ? {} : { action: { label: bt("아이디어 받기", "Get ideas"), icon: Lightbulb, onSelect: () => pickGroup("idea") } })}
          moreLabel={bt("더보기", "More")}
          more={[
            { id: "terms", label: bt("AI로 할 수 있는 일", "What AI can do"), icon: ShieldCheck, onSelect: () => pickGroup("terms") },
            ...surfaceItems,
          ]}
        />
        </div>

        {picked ? null : <AiToolPicker picked={picked} onPick={pickGroup} />}

        <PersonalInferenceVisualStrip />
        <PageExtra>
          <p className="m-0 text-sm text-fg-2">{bt("루나 제안부터 3D·영상 변환까지, 비용·키 조건을 먼저 확인해요.", "From Luna ideas to 3D and video, with clear cost and key terms up front.")}</p>
          <SiteArtSurfaceSpotlight pathname="/studio/ai-lab" defaultLensId="recipe" compact />
        </PageExtra>

        <div>
        <div hidden={picked !== "write"}><StudioStoryToolsHubLinks /></div>

        <div hidden={picked !== "setup"} className="space-y-4">
        <details
          data-testid="studio-simple-ai-setup-disclosure"
          open={simpleAiSetupOpen}
          className="group/simple-ai rounded-2xl border border-line bg-card"
          onToggle={(event) => setSimpleAiSetupOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2.5">
              <Cpu className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0 [word-break:keep-all]">
                {bt(
                  "지금 연결 상태",
                  "Connection status",
                )}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span
                data-testid="ai-waterfall-tier-meter"
                aria-hidden="true"
                className="hidden items-center gap-1 text-[11px] font-semibold sm:inline-flex"
              >
                {[
                  { id: "pool", ko: "공용", en: "Pool", active: serverPoolConnected && !simplePreferences.preferOfflineZeroCost },
                  { id: "router", ko: "무료", en: "Free", active: Boolean(serverAiStatus?.configured) && !simplePreferences.preferOfflineZeroCost },
                  { id: "byok", ko: "내 키", en: "My key", active: Boolean(activeUserByok?.configured) && !simplePreferences.preferOfflineZeroCost },
                  { id: "local", ko: "내 기기 ₩0", en: "On device ₩0", active: Boolean(simplePreferences.preferOfflineZeroCost) || (!serverPoolConnected && !activeUserByok?.configured) },
                ].map((tier, idx) => (
                  <span key={tier.id} className="inline-flex items-center gap-1">
                    {idx > 0 ? <span className="text-fg-3">→</span> : null}
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5",
                        tier.active ? "bg-accent-soft text-accent ring-1 ring-accent/35" : "bg-raised/70 text-fg-3",
                      )}
                    >
                      <span className={cn("size-1.5 rounded-full", tier.active ? "bg-good" : "bg-fg-3/50")} />
                      {bt(tier.ko, tier.en)}
                    </span>
                  </span>
                ))}
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-fg-3 transition-transform group-open/simple-ai:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </span>
          </summary>
          {simpleAiSetupOpen ? (
            <div className="space-y-3 border-t border-line p-3 sm:p-4">
              <div
                data-testid="ai-lab-live-status-strip"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-raised/65 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="ai-lab-server-status"
                    className={cn(
                      "rounded-full px-2.5 py-1 font-semibold",
                      serverAiStatus?.premium?.configured || serverAiStatus?.configured
                        ? "bg-good/12 text-good"
                        : "bg-warn/12 text-warn",
                    )}
                  >
                    {serverStatusBadgeKo}
                  </span>
                  <span
                    data-testid="ai-lab-user-key-status"
                    className={cn(
                      "rounded-full px-2.5 py-1 font-semibold",
                      activeUserByok?.configured
                        ? "bg-accent-soft text-accent"
                        : "bg-card text-fg-2",
                    )}
                  >
                    {userKeyStatusBadgeKo}
                  </span>
                </div>
                <Link
                  href="/settings/ai"
                  className="inline-flex min-h-11 items-center text-xs font-bold text-accent underline-offset-4 hover:underline"
                >
                  AI 설정 열기 →
                </Link>
              </div>
              {setupFeedbackKo ? (
                <p
                  data-testid="ai-lab-setup-feedback"
                  role="status"
                  className="rounded-lg bg-good/10 px-3 py-2 text-xs font-medium text-fg"
                >
                  {setupFeedbackKo}
                </p>
              ) : null}
              <StudioSimpleAiSetupCard
                state={waterfallState}
                serverPoolConnected={serverPoolConnected}
                initialPreferences={simplePreferences}
                onSaveUserApiKey={handleSaveUserApiKey}
                onContinueOfflineZeroCost={handleContinueOfflineZeroCost}
                onPreferencesChange={(next) => handlePreferencesChange(next)}
              />
            </div>
          ) : null}
        </details>

        <details
          open={creditWorkbenchOpen}
          onToggle={(event) => setCreditWorkbenchOpen(event.currentTarget.open)}
          data-testid="ai-advanced-credit-workbenches"
          className="group/credit-workbench rounded-2xl border border-line bg-panel/60"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-base font-bold text-fg">
                {bt("무료 사용량 · 긴 글 재사용 · 자료 확인", "Free usage · long-text reuse · fact check")}
              </span>
            </span>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform group-open/credit-workbench:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="space-y-5 border-t border-line p-4 sm:p-5">
            <CreditCascadePriorityPanel
              userByok={cascadeUserByok}
              serverPoolConnected={serverPoolConnected}
              localOllamaConnected={localOllamaConnected}
              localComfyUiConnected={localComfyUiConnected}
              onOpenSimpleByokSetup={() => setSimpleAiSetupOpen(true)}
            />

            <CreditUtilizationPlaybookSection
              activeUserByokProvider={activeUserByok?.configured ? activeUserByok.providerId : null}
              serverPoolConnected={serverPoolConnected}
            />

            <Suspense
              fallback={
                <section
                  id={GEMINI_CACHE_BATCH_ANCHOR}
                  aria-busy="true"
                  className="scroll-mt-24 rounded-3xl border border-line bg-card/75 p-5 text-sm text-fg-2"
                >
                  {bt("Gemini 캐시·배치 워크벤치를 불러오는 중이에요...", "Loading Gemini cache and batch workbench...")}
                </section>
              }
            >
              <GeminiCacheBatchWorkbench />
            </Suspense>

            <Suspense
              fallback={
                <section
                  id={GEMINI_GROUNDING_FILES_ANCHOR}
                  aria-busy="true"
                  className="scroll-mt-24 rounded-3xl border border-line bg-card/75 p-5 text-sm text-fg-2"
                >
                  {bt("Gemini 고증 검색·원고 검수 패널을 불러오는 중이에요...", "Loading Gemini research and manuscript audit panel...")}
                </section>
              }
            >
              <GeminiGroundedResearchAndFilePanel />
            </Suspense>
          </div>
        </details>
        </div>

        <div hidden={picked !== "idea"}><AiCreativeDirectorPanel /></div>

        <div hidden={picked !== "stage"}>
        <PersonalInferenceWorkbenchSection
          stageCategory={stageCategory}
          visibleStageCards={visibleStageCards}
          copiedLink={copiedLink}
          bt={bt}
          onSelectStageCategory={selectStageCategory}
          onCopyWorkbenchLink={() => void handleCopyWorkbenchLink()}
          onExportWorkbenchCsv={handleExportWorkbenchCsv}
        />
        </div>

        <div hidden={picked !== "terms"}>
        <section id="ai-tools" data-testid="ai-tools-disclosure" aria-labelledby="ai-tools-title" className="scroll-mt-24 outline-none!">
          <h2 id="ai-tools-title" className="mb-4 text-xl font-bold text-fg">
            {bt("AI로 할 수 있는 일 · 사용 조건", "What AI can do · conditions")}
          </h2>
          <AiStudioSurfaceCards current="director" />
        </section>
        </div>

        <div hidden={picked !== "runtime"} data-ai-runtime-group="">
          <PersonalRuntimeWorkspace />
        </div>
        </div>
      </Container>
    </div>
  );
}
