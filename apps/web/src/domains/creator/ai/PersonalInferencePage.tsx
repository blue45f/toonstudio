import { ChevronDown, Cpu } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { setUserAiConfiguration, useUserAi } from "@/shared/ai/user-ai-store";
import type { UserAiConfiguration, UserAiConnection } from "@/shared/ai/user-ai-types";
import { Container } from "@/shared/components/section";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
  type UserByokProviderId,
} from "../ai-simple-setup";
import {
  getStudioServerAiStatus,
  type StudioServerAiStatus,
} from "../studio-server-ai-client";

import { AiCreativeDirectorPanel } from "./AiCreativeDirectorPanel";
import { AiStudioPageHeader, AiStudioSurfaceCards } from "./AiStudioSurfaceNav";
import { PersonalRuntimeWorkspace } from "./PersonalRuntimeWorkspace";
import { AI_DIRECTOR_ANCHOR, AI_RUNTIME_ANCHOR } from "./ai-studio-hub";
import { useHashAnchorScroll } from "./useHashAnchorScroll";

const GENERATION_SETTINGS_ANCHOR = "ai-generation-settings";
const HUB_ANCHORS: readonly string[] = [AI_DIRECTOR_ANCHOR, "ai-stage-workbench", "ai-tools", AI_RUNTIME_ANCHOR, GENERATION_SETTINGS_ANCHOR];
/** 이 해시로 들어오면 접어 둔 "내 AI 런타임"을 먼저 펼친다(접힌 안쪽은 화면에 없어 스크롤할 곳이 없다). */
const RUNTIME_HASHES: readonly string[] = [`#${AI_RUNTIME_ANCHOR}`, `#${GENERATION_SETTINGS_ANCHOR}`];
const AI_LAB_SIMPLE_PREFS_STORAGE_KEY = "toonstudio:ai-lab:simple-preferences:v1";

type ServerAiStatusWithPremium = StudioServerAiStatus & {
  readonly premium?: {
    readonly configured?: boolean;
    readonly automatic?: boolean;
    readonly model?: string;
  };
};

interface CloudByokProviderEndpointSpec {
  readonly id: Exclude<UserByokProviderId, "ollama">;
  readonly label: string;
  readonly baseUrl: string;
  readonly chatCompletionsPath: string;
  readonly costPolicy: UserAiConnection["costPolicy"];
  readonly defaultModel: string;
}

const CLOUD_BYOK_ENDPOINT_SPECS: Readonly<
  Record<Exclude<UserByokProviderId, "ollama">, CloudByokProviderEndpointSpec>
> = Object.freeze({
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "provider-free-tier",
    defaultModel: "gemini-2.5-pro",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "openrouter-free",
    defaultModel: "openrouter/free",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "user-funded-byok",
    defaultModel: "gpt-4.1",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    chatCompletionsPath: "/messages",
    costPolicy: "user-funded-byok",
    defaultModel: "claude-sonnet-5-5",
  },
});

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

export function detectByokFromConfiguration(configuration: UserAiConfiguration): AiWaterfallState["userByok"] {
  const assignedId = configuration.assignments.text;
  const active =
    configuration.connections.find((conn) => conn.id === assignedId && conn.enabled !== false)
    ?? configuration.connections.find((conn) => conn.enabled !== false && conn.apiKey.trim().length > 0);
  if (!active || !active.apiKey.trim()) return null;
  let endpoint: URL;
  try {
    endpoint = new URL(active.baseUrl);
  } catch {
    return null;
  }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    return null;
  }
  const endpointPath = endpoint.pathname.replace(/\/$/u, "");
  const spec = Object.values(CLOUD_BYOK_ENDPOINT_SPECS).find(({ baseUrl }) => {
    const expected = new URL(baseUrl);
    return endpoint.origin === expected.origin && endpointPath === expected.pathname;
  });
  // 고급 설정의 사용자 지정 연결은 유지하지만, 지원하는 간편 연결로 표시하지 않는다.
  if (!spec) return null;
  const key = active.apiKey.trim();
  const maskedFingerprint = key.length <= 8
    ? `${key.slice(0, 2)}••••`
    : `${key.slice(0, 4)}••••${key.slice(-4)}`;
  return {
    providerId: spec.id,
    configured: true,
    keyFingerprint: maskedFingerprint,
    endpointUrl: spec.baseUrl,
    modelOverride: active.textModel || getUserByokProviderGuide(spec.id).defaultModel,
  };
}

type AiStageCategory = "all" | "story" | "art" | "spatial" | "review";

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
      ko: "원작 소설이나 기획 메모에서 회차별 클리프행어와 대사 호흡을 정리해 스토리랩 보드로 바로 넘겨요.",
      en: "Turns story notes or novel chapters into episodic cliffhangers and dialogue pacing for Story Lab.",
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
      ko: "대사가 몰리는 구간을 감지하고 감정 고조 컷 직전 여백과 말풍선 읽기 순서를 제안해요.",
      en: "Detects dialogue-heavy zones and suggests scroll whitespace and balloon reading order before climax cuts.",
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
      ko: "캐릭터 파츠별 컬러 팔레트를 유지하면서 닫히지 않은 선화 틈을 보정해 밑색과 그림자 레이어를 분리해요.",
      en: "Preserves character color sheets while sealing line gaps and separating flat colors from shadow layers.",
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
      ko: "복잡한 실내·거리 3D 세트의 카메라 화각과 역광을 맞춘 뒤 웹툰 선화·음영 톤으로 자연스럽게 변환해요.",
      en: "Matches lens FOV and rim lighting on 3D stages, then converts captures into webtoon line and cel tones.",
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
      ko: "내 원고의 선 굵기, 채도, 시대 배경에 어울리는 3D 소품과 효과음 세트를 추천하고 라이선스를 검증해요.",
      en: "Recommends 3D props and SFX sets that match your manuscript's line weight and palette with license checks.",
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
      ko: "연재 업로드 전 레이어 누락, 해상도, 식자 가독성을 점검하고 핵심 컷으로 숏폼 홍보 영상을 조합해요.",
      en: "Checks uncolored gaps, resolution, and lettering legibility before upload, and builds short promo reels.",
    },
    image: "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
    href: "/studio/ops",
    cta: { ko: "프로덕션 관제 열기", en: "Open Production Ops" },
  },
];

/**
 * `/studio/ai-lab` — AI 창작 허브.
 * 1) Luna 제안 목록으로 시작하고, 2) AI 화면별 비용·키·데이터 조건을 한눈에 비교한 뒤,
 * 3) 필요하면 내 Creator Runtime으로 영상·3D 변환을 이어간다. 3)은 고급 기능이라
 *    런타임을 이미 연결했거나 해시로 찾아온 경우에만 펼쳐 두어, 처음 오는 사람의 페이지를 길게 만들지 않는다.
 */
export function PersonalInferencePage() {
  const bt = useBilingual("PersonalInferencePage");
  useDocumentTitle(bt("AI 크리에이티브 디렉터 · ToonStudio", "AI creative director · ToonStudio"));
  useHashAnchorScroll(HUB_ANCHORS);

  const { hash } = useLocation();
  const aux = useUnifiedAiAuxSettings();
  const userAi = useUserAi();
  const runtimeConnected = Boolean(aux.settings.creatorRuntimeBaseUrl && aux.settings.creatorRuntimeToken);
  const [runtimeOpen, setRuntimeOpen] = useState(() => runtimeConnected || RUNTIME_HASHES.includes(hash));
  const [toolsOpen, setToolsOpen] = useState(() => hash === "#ai-tools");
  const [simpleAiSetupOpen, setSimpleAiSetupOpen] = useState(false);
  const [stageCategory, setStageCategory] = useState<AiStageCategory>("all");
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

  const userKeyFromStore = useMemo(
    () => detectByokFromConfiguration(userAi.configuration),
    [userAi.configuration],
  );
  const activeUserByok = userKeyFromStore ?? localOllamaByok;

  const serverPoolConnected = Boolean(serverAiStatus?.configured || serverAiStatus?.premium?.configured);

  const waterfallState = useMemo<AiWaterfallState>(() => {
    const quotaLimit = serverAiStatus?.quota?.dailyTokenLimit ?? 120_000;
    const base = createInitialAiWaterfallState({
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
    return base;
  }, [serverAiStatus, activeUserByok, serverPoolConnected]);

  const handleSaveUserApiKey = (payload: StudioSimpleAiKeyRegistrationPayload) => {
    if (payload.providerId === "ollama") {
      const next = registerUserByokKeyInState(
        waterfallState,
        "ollama",
        {
          valid: true,
          reasonKo: null,
          maskedFingerprint: payload.maskedFingerprint,
          normalizedEndpointUrl: payload.endpointUrl,
        },
        getUserByokProviderGuide("ollama").defaultModel,
      );
      setLocalOllamaByok(next.userByok);
      setSetupFeedbackKo(
        `로컬 Ollama 엔드포인트(${payload.endpointUrl ?? "http://127.0.0.1:11434"})를 연결했어요.`,
      );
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
      assignments: {
        ...userAi.configuration.assignments,
        text: connId,
      },
    };
    setUserAiConfiguration(nextConfig);
    setLocalOllamaByok(null);
    setSetupFeedbackKo(
      `${spec.label} 개인 키(${payload.maskedFingerprint})를 현재 세션 보관함에 저장했어요.`,
    );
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

  return (
    <div data-ai-hub="director" className="min-w-0 break-keep">
      <Container size="wide" className="space-y-5 py-4 sm:space-y-10 sm:py-10">
        <AiStudioPageHeader
          current="director"
          eyebrow="AI Creative Hub"
          title={bt("AI와 함께, 아이디어를 장면으로", "Turn ideas into scenes with AI")}
          lede={bt("루나에게 제안을 받고, 필요하면 영상·3D 변환까지 이어가세요. 무엇을 할 수 있는지와 비용·키·데이터 조건을 먼저 보여 드려요.", "Get ideas from Luna, then continue into video or 3D conversion. Every tool shows what it does and its cost, key and data conditions up front.")}
          introMotif="spark"
        />

        <div className="hidden md:block">
          <SiteArtSurfaceSpotlight pathname="/studio/ai-lab" defaultLensId="recipe" compact />
        </div>

        <details
          data-testid="studio-simple-ai-setup-disclosure"
          className="group/simple-ai rounded-2xl border border-line bg-card"
          onToggle={(event) => setSimpleAiSetupOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2.5">
              <Cpu className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0 [word-break:keep-all]">
                {bt(
                  "초보자용 1초 AI 설정: 품질 좋은 무료 토큰부터 쓰고, 다 쓰면 내 키를 연결해요",
                  "1-Second Simple AI Setup · Quality-First Free Token Waterfall · BYOK Guide",
                )}
              </span>
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-fg-3 transition-transform group-open/simple-ai:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          {simpleAiSetupOpen ? (
            <div className="space-y-3 border-t border-line p-3 sm:p-4">
              <div
                data-testid="ai-lab-live-status-strip"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel/60 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="ai-lab-server-status"
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-semibold",
                      serverAiStatus?.premium?.configured || serverAiStatus?.configured
                        ? "border-good/35 bg-good/10 text-good"
                        : "border-warn/35 bg-warn/10 text-warn",
                    )}
                  >
                    {serverStatusBadgeKo}
                  </span>
                  <span
                    data-testid="ai-lab-user-key-status"
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-semibold",
                      activeUserByok?.configured
                        ? "border-accent/35 bg-accent/10 text-accent"
                        : "border-line bg-card text-fg-2",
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
                  className="rounded-lg border border-good/30 bg-good/10 px-3 py-2 text-xs font-medium text-fg"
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
              <p className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.16em] text-accent">
                <Cpu size={13} aria-hidden="true" />
                {bt("SMART AI ASSIST BY STAGE", "SMART AI ASSIST BY STAGE")}
              </p>
              <h2 id="ai-stage-workbench-title" className="mt-1 text-2xl font-black tracking-[-0.03em] text-fg">
                {bt("공정별 스마트 AI 창작 보조 워크벤치", "Smart AI Assist Workbench by Creation Stage")}
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-fg-2">
                {bt(
                  "기획·콘티부터 선화·밑색, 3D 구도 변환, 연재 전 마감 검수까지 필요한 공정만 골라 AI 보조 도구를 바로 호출하세요.",
                  "Filter by creation stage—from storyboarding and cel coloring to 3D staging and preflight QA—and launch the right AI assistant.",
                )}
              </p>
            </div>
            <div role="group" aria-label={bt("창작 공정 필터", "Creation stage filter")} className="flex flex-wrap gap-1.5">
              {AI_STAGE_CATEGORIES.map((cat) => {
                const active = stageCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStageCategory(cat.id)}
                    className={cn(
                      "min-h-11 min-w-11 rounded-full border px-3.5 text-xs font-bold transition-colors",
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel/70 text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {bt(cat.label.ko, cat.label.en)}
                  </button>
                );
              })}
            </div>
          </div>

          <ul className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleStageCards.map((card) => (
              <li key={card.id} className="min-w-0">
                <article className="flex h-full flex-col justify-between rounded-2xl border border-line bg-panel/75 p-4 transition-colors hover:border-accent/45">
                  <div>
                    <span
                      aria-hidden="true"
                      className="mb-3 block h-28 w-full rounded-xl border border-line/60 bg-cover bg-center"
                      style={{ backgroundImage: `url(${card.image})` }}
                    />
                    <p className="text-xs font-black uppercase tracking-[0.13em] text-accent">
                      {bt(card.badge.ko, card.badge.en)}
                    </p>
                    <h3 className="mt-1 text-base font-black leading-snug text-fg">
                      {bt(card.title.ko, card.title.en)}
                    </h3>
                    <p className="mt-1.5 text-xs leading-5 text-fg-2">
                      {bt(card.description.ko, card.description.en)}
                    </p>
                  </div>
                  <Link
                    href={card.href}
                    className="mt-3.5 inline-flex min-h-11 items-center gap-1 self-start rounded-xl border border-accent/35 bg-accent-soft/45 px-3 text-xs font-bold text-accent hover:bg-accent-soft"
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
          id="ai-tools"
          open={toolsOpen}
          onToggle={(event) => setToolsOpen(event.currentTarget.open)}
          data-testid="ai-tools-disclosure"
          aria-labelledby="ai-tools-title"
          className="group/ai-tools scroll-mt-24 rounded-2xl border border-line bg-panel/60"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <div className="min-w-0 max-w-3xl">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-accent">What AI can do</p>
              <h2 id="ai-tools-title" className="mt-0.5 text-lg font-black tracking-[-0.02em] text-fg sm:text-xl">
                {bt("AI로 할 수 있는 일 · 사용 조건", "What AI can do · conditions")}
              </h2>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {bt("어느 화면이든 결과를 작품에 자동 반영하지 않고, 준비되지 않은 기능은 가짜 결과 대신 이유와 대안을 보여줘요.", "No screen applies results to your work automatically, and anything not ready shows the reason and an alternative instead of a fake result.")}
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
              <span className="block text-base font-black text-fg">{bt("내 AI 런타임 · 고급", "My AI runtime · advanced")}</span>
              <span className="mt-0.5 block text-sm leading-6 text-fg-2">
                {bt("내가 연결한 클라우드 런타임으로 영상·3D를 변환해요. 처음이라면 건너뛰어도 괜찮아요.", "Convert video and 3D on a cloud runtime you connect yourself. Safe to skip if you're just starting.")}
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
