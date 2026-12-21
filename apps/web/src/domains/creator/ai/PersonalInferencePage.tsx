import { ChevronDown, Cpu, Download, Link2 } from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { GEMINI_GROUNDING_FILES_ANCHOR } from "@/shared/ai/gemini-native-tools-files";
import { useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { setUserAiConfiguration, useUserAi } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration, UserAiConnection } from "@/shared/ai/user-ai-types";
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
import { AiStudioPageHeader, AiStudioSurfaceCards } from "./AiStudioSurfaceNav";
import { CreditCascadePriorityPanel } from "./CreditCascadePriorityPanel";
import { CreditUtilizationPlaybookSection } from "./CreditUtilizationPlaybookSection";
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
/** 이 해시로 들어오면 접어 둔 "내 AI 런타임"을 먼저 펼친다(접힌 안쪽은 화면에 없어 스크롤할 곳이 없다). */
const RUNTIME_HASHES: readonly string[] = [`#${AI_RUNTIME_ANCHOR}`, `#${GENERATION_SETTINGS_ANCHOR}`];
const CREDIT_WORKBENCH_HASHES: readonly string[] = [
  "#ai-credit-cascade",
  `#${CREDIT_PLAYBOOK_ANCHOR}`,
  `#${GEMINI_CACHE_BATCH_ANCHOR}`,
  `#${GEMINI_GROUNDING_FILES_ANCHOR}`,
];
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

interface AiStageAssistantCard {
  readonly id: string;
  readonly category: Exclude<AiStageCategory, "all">;
  readonly badge: { readonly ko: string; readonly en: string };
  readonly title: { readonly ko: string; readonly en: string };
  readonly description: { readonly ko: string; readonly en: string };
  readonly image: string;
  readonly href: string;
  readonly cta: { readonly ko: string; readonly en: string };
}

const AI_STAGE_CATEGORIES: readonly { readonly id: AiStageCategory; readonly label: { readonly ko: string; readonly en: string } }[] = [
  { id: "all", label: { ko: "전체 공정 (6)", en: "All stages (6)" } },
  { id: "story", label: { ko: "기획 · 콘티", en: "Story & Storyboard" } },
  { id: "art", label: { ko: "선화 · 채색 보조", en: "Inking & Color Assist" } },
  { id: "spatial", label: { ko: "3D · 구도 변환", en: "3D & Camera Staging" } },
  { id: "review", label: { ko: "검수 · 예고편", en: "QA & Promo Reel" } },
];

const AI_STAGE_CARDS: readonly AiStageAssistantCard[] = [
  {
    id: "story-arc",
    category: "story",
    badge: { ko: "STEP 1 · 서사 설계", en: "STEP 1 · Story Design" },
    title: { ko: "로그라인, 인물 관계도, 회차 비트 보조", en: "Logline, Character Arc & Beat Sheet Assist" },
    description: {
      ko: "회차 클리프행어와 대사 호흡을 스토리랩으로 넘겨요.",
      en: "Send episode beats and pacing straight to Story Lab.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-planning-storylab-640.webp",
    href: "/story-lab",
    cta: { ko: "스토리랩에서 열기", en: "Open in Story Lab" },
  },
  {
    id: "scroll-pacing",
    category: "story",
    badge: { ko: "STEP 2 · 세로 스크롤 연출", en: "STEP 2 · Scroll Pacing" },
    title: { ko: "모바일 시선 유도, 컷 간격, 말풍선 배치 보조", en: "Mobile Eye-Flow, Cut Spacing & Balloon Assist" },
    description: {
      ko: "컷 간격 여백과 말풍선 읽기 순서를 제안해요.",
      en: "Suggests cut spacing and balloon reading order.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-workflow-bridge-640.webp",
    href: "/studio/new?lane=blank",
    cta: { ko: "콘티 캔버스 열기", en: "Open Storyboard Canvas" },
  },
  {
    id: "cel-color",
    category: "art",
    badge: { ko: "STEP 3 · 작화와 채색", en: "STEP 3 · Line & Cel Color" },
    title: { ko: "선화 틈새 보정, 밑색 채우기, 조명 림라이트 보조", en: "Gap-Closed Flats, Cel Shading & Rim-Light Assist" },
    description: {
      ko: "선화 틈을 메우고 밑색·그림자 레이어를 나눠요.",
      en: "Seals line gaps and splits flat and shadow layers.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
    href: "/studio",
    cta: { ko: "작화 스튜디오 열기", en: "Open Drawing Studio" },
  },
  {
    id: "spatial-2d",
    category: "spatial",
    badge: { ko: "STEP 4 · 3D 공간을 2D로 변환", en: "STEP 4 · 3D Stage to 2D" },
    title: { ko: "3D 배경 · 캐릭터 구도 캡처 및 만화풍 2D 변환", en: "3D Stage Capture & Comic 2D Style Conversion" },
    description: {
      ko: "3D 세트 화각·역광을 웹툰 선화·음영으로 바꿔요.",
      en: "Converts 3D camera angles into webtoon line and cel tones.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-spatial-stage-640.webp",
    href: "/studio/generate",
    cta: { ko: "생성 실험실 열기", en: "Open Generative Lab" },
  },
  {
    id: "asset-match",
    category: "spatial",
    badge: { ko: "STEP 5 · 소재 톤 매칭", en: "STEP 5 · Asset Tone Match" },
    title: { ko: "배경, 브러시, 식자 소재를 작품 톤에 자동으로 맞추기", en: "Background, Brush & SFX Tone Matching" },
    description: {
      ko: "원고 톤에 맞는 3D 소품·효과음을 추천해요.",
      en: "Matches 3D props and SFX to your line weight and palette.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-market-atelier-640.webp",
    href: "/market",
    cta: { ko: "소재 아틀리에 열기", en: "Open Asset Atelier" },
  },
  {
    id: "qa-promo",
    category: "review",
    badge: { ko: "STEP 6 · 마감 검수와 예고편", en: "STEP 6 · Preflight & Promo" },
    title: { ko: "누락 채색 · 오탈자 검수 및 무빙툰 예고편 제작", en: "Preflight Diff Check & Moving-Toon Promo Reel" },
    description: {
      ko: "누락 채색·식자를 검수하고 숏폼 예고편을 묶어요.",
      en: "Runs preflight checks and builds short promo reels.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
    href: "/production",
    cta: { ko: "연재 관리 열기", en: "Open series management" },
  },
];

/**
 * `/studio/ai-lab` — AI 창작 허브.
 * 1) Luna 제안 목록으로 시작하고, 2) AI 화면별 비용·키·데이터 조건을 한눈에 비교한 뒤,
 * 3) 필요하면 내 Creator Runtime으로 영상·3D 변환을 이어간다.
 */
export function PersonalInferencePage() {
  const bt = useBilingual("PersonalInferencePage");
  useDocumentTitle(bt("AI 크리에이티브 디렉터 · ToonStudio", "AI creative director · ToonStudio"));
  useHashAnchorScroll(HUB_ANCHORS);

  const { hash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const stageCategory = parseAiStageCategoryParam(searchParams.get("stage"));
  const aux = useUnifiedAiAuxSettings();
  const userAi = useUserAi();
  const runtimeConnected = Boolean(aux.settings.creatorRuntimeBaseUrl && aux.settings.creatorRuntimeToken);
  const [runtimeOpen, setRuntimeOpen] = useState(() => runtimeConnected || RUNTIME_HASHES.includes(hash));
  const [toolsOpen, setToolsOpen] = useState(() => hash === "#ai-tools");
  const [creditWorkbenchOpen, setCreditWorkbenchOpen] = useState(() => CREDIT_WORKBENCH_HASHES.includes(hash));
  const [simpleAiSetupOpen, setSimpleAiSetupOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [serverAiStatus, setServerAiStatus] = useState<ServerAiStatusWithPremium | null>(null);
  const [serverStatusChecked, setServerStatusChecked] = useState(false);
  const [localOllamaByok, setLocalOllamaByok] = useState<AiWaterfallState["userByok"]>(null);
  const [simplePreferences, setSimplePreferences] = useState<Partial<AiSimpleModePreferences>>(
    () => readStoredSimpleAiPreferences(),
  );
  const [setupFeedbackKo, setSetupFeedbackKo] = useState<string | null>(null);

  useEffect(() => {
    if (RUNTIME_HASHES.includes(hash)) setRuntimeOpen(true);
    if (hash === "#ai-tools") setToolsOpen(true);
    if (CREDIT_WORKBENCH_HASHES.includes(hash)) setCreditWorkbenchOpen(true);
  }, [hash]);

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
      <Container size="wide" className="space-y-5 py-4 sm:space-y-10 sm:py-10">
        <AiStudioPageHeader
          current="director"
          eyebrow={bt("AI 창작 허브", "AI Creative Hub")}
          title={bt("AI와 함께, 아이디어를 장면으로", "Turn ideas into scenes with AI")}
          lede={bt("루나 제안부터 3D·영상 변환까지, 비용·키 조건을 먼저 확인해요.", "From Luna ideas to 3D and video, with clear cost and key terms up front.")}
          introMotif="spark"
        />

        <StudioStoryToolsHubLinks />

        <div className="hidden md:block">
          <SiteArtSurfaceSpotlight pathname="/studio/ai-lab" defaultLensId="recipe" compact />
        </div>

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
                  "1초 AI 설정 · 무료 토큰 우선 → 내 키 연결",
                  "1-Second AI Setup · Free Pool → BYOK",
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
                  { id: "router", ko: "라우터", en: "Router", active: Boolean(serverAiStatus?.configured) && !simplePreferences.preferOfflineZeroCost },
                  { id: "byok", ko: "내 키", en: "BYOK", active: Boolean(activeUserByok?.configured) && !simplePreferences.preferOfflineZeroCost },
                  { id: "local", ko: "로컬 ₩0", en: "Local ₩0", active: Boolean(simplePreferences.preferOfflineZeroCost) || (!serverPoolConnected && !activeUserByok?.configured) },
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
                  암호화 키 보관함 관리 →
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

        <AiCreativeDirectorPanel />

        <section id="ai-stage-workbench" aria-labelledby="ai-stage-workbench-title" className="scroll-mt-24 rounded-3xl border border-line bg-card/75 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.16em] text-accent">
                <Cpu size={13} aria-hidden="true" />
                {bt("단계별 AI 보조 도구", "Smart AI assist by stage")}
              </p>
              <h2 id="ai-stage-workbench-title" className="mt-1 text-2xl font-bold tracking-[-0.03em] text-fg">
                {bt("공정별 스마트 AI 창작 보조 워크벤치", "Smart AI Assist Workbench by Creation Stage")}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label={bt("창작 공정 필터", "Creation stage filter")} className="flex flex-wrap gap-1.5">
                {AI_STAGE_CATEGORIES.map((cat) => {
                  const active = stageCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectStageCategory(cat.id)}
                      className={cn(
                        "min-h-11 min-w-11 rounded-full px-3.5 text-xs font-bold transition-colors",
                        active
                          ? "bg-accent text-on-accent"
                          : "bg-raised/70 text-fg-2 hover:bg-raised hover:text-fg",
                      )}
                    >
                      {bt(cat.label.ko, cat.label.en)}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyWorkbenchLink()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
              >
                <Link2 size={14} aria-hidden="true" />
                {copiedLink ? bt("공정 링크 복사됨", "Copied link") : bt("공정 링크 복사", "Copy stage link")}
              </button>
              <button
                type="button"
                onClick={handleExportWorkbenchCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
              >
                <Download size={14} aria-hidden="true" />
                {bt("AI 공정표 CSV", "Export AI stage CSV")}
              </button>
            </div>
          </div>

          <ul className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleStageCards.map((card) => (
              <li key={card.id} className="min-w-0">
                <article className="flex h-full flex-col justify-between rounded-2xl bg-raised/65 p-4 transition-colors hover:bg-raised">
                  <div>
                    <span
                      aria-hidden="true"
                      className="mb-3 block h-28 w-full rounded-xl bg-cover bg-center"
                      style={{ backgroundImage: `url(${card.image})` }}
                    />
                    <p className="text-xs font-bold uppercase tracking-[0.13em] text-accent">
                      {bt(card.badge.ko, card.badge.en)}
                    </p>
                    <h3 className="mt-1 text-base font-bold leading-snug text-fg">
                      {bt(card.title.ko, card.title.en)}
                    </h3>
                    <p className="mt-1.5 text-xs leading-5 text-fg-2">
                      {bt(card.description.ko, card.description.en)}
                    </p>
                  </div>
                  <Link
                    href={card.href}
                    className="mt-3.5 inline-flex min-h-11 items-center gap-1 self-start rounded-xl bg-accent-soft/70 px-3 text-xs font-bold text-accent hover:bg-accent-soft"
                  >
                    {bt(card.cta.ko, card.cta.en)}
                    <span aria-hidden="true">→</span>
                  </Link>
                </article>
              </li>
            ))}
          </ul>
        </section>

        <details
          open={creditWorkbenchOpen}
          onToggle={(event) => setCreditWorkbenchOpen(event.currentTarget.open)}
          data-testid="ai-advanced-credit-workbenches"
          className="group/credit-workbench rounded-2xl border border-line bg-panel/60"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-[0.16em] text-accent">
                {bt("크레딧 · 캐시 · 고증 워크벤치", "Credits · Cache · Grounding")}
              </span>
              <span className="mt-0.5 block text-base font-bold text-fg">
                {bt("크레딧 우선순위 · 컨텍스트 캐시 배치 · 고증 원고 검수", "Credit Cascade · Context Cache Batch · Grounded Audit")}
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

        <details
          id="ai-tools"
          open={toolsOpen}
          onToggle={(event) => setToolsOpen(event.currentTarget.open)}
          data-testid="ai-tools-disclosure"
          aria-labelledby="ai-tools-title"
          className="group/ai-tools scroll-mt-24 rounded-2xl border border-line bg-panel/60"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <div className="min-w-0 max-w-3xl">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">{bt("지원 범위와 조건", "What AI can do")}</p>
              <h2 id="ai-tools-title" className="mt-0.5 text-lg font-bold tracking-[-0.02em] text-fg sm:text-xl">
                {bt("AI로 할 수 있는 일 · 사용 조건", "What AI can do · conditions")}
              </h2>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {bt("자동 반영 없이 조건과 대안을 먼저 보여 드려요.", "Never edits your work automatically; shows clear conditions first.")}
              </p>
            </div>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform group-open/ai-tools:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="border-t border-line p-4 sm:p-5">
            <AiStudioSurfaceCards current="director" />
          </div>
        </details>

        <details
          open={runtimeOpen}
          onToggle={(event) => setRuntimeOpen(event.currentTarget.open)}
          data-ai-runtime-disclosure
          className="group"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl border border-line bg-panel/60 px-4 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Cpu size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-fg">{bt("내 AI 런타임 · 고급", "My AI runtime · advanced")}</span>
              <span className="mt-0.5 block text-sm leading-6 text-fg-2">
                {bt("연결한 클라우드 런타임으로 영상·3D를 변환해요.", "Convert video and 3D on your own cloud runtime.")}
              </span>
            </span>
            <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="mt-4">
            <PersonalRuntimeWorkspace />
          </div>
        </details>
      </Container>
    </div>
  );
}
