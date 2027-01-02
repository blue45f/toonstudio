import { Braces, ChevronDown, Film, Headphones, Images, KeyRound, Layers, ListFilter, Mail, Play, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";

import {
  isStudioStockImageConfigured,
  loadStudioStockImageAccessKey,
  saveStudioStockImageAccessKey,
} from "@/domains/creator/public/studio-stock-image-key";
import {
  browserStudioFalSessionStorage,
  isStudioFalConfigured,
  loadStudioFalApiKey,
  saveStudioFalApiKey,
} from "@/domains/creator/public/studio-lora-fal-key";
import {
  browserNewsletterSessionStorage,
  isNewsletterResendConfigured,
  loadNewsletterResendApiKey,
  saveNewsletterResendApiKey,
} from "@/domains/newsletter/public/newsletter-mail-key";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { useUserAi } from "@/shared/ai/user-ai-store";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import "@/shared/components/scene/scene.css";
import { useI18n } from "@/shared/lib/i18n";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";

import { IntegrationSceneHead } from "../IntegrationSceneHead";
import { AiKeyStatusCard } from "./AiKeyStatusCard";
import { DeveloperApiKeyCard } from "./DeveloperApiKeyCard";
import { ApiKeyVaultVisualHud } from "./ApiKeyVaultVisualHud";
import { FalKeyConnectCard } from "./FalKeyConnectCard";
import { ResendKeyConnectCard } from "./ResendKeyConnectCard";
import { UnsplashKeyConnectCard } from "./UnsplashKeyConnectCard";
import { summarizeAiKeyStatus, summarizeHubConnections } from "./api-key-hub-model";

type ConnectionFilterId = "all" | "connected" | "unconnected";

const API_KEY_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[2];
const API_KEY_VIDEO_OVERVIEW = NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4[2];
const MEDIA_TOGGLE_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
const THUMB_INSET_OUTLINE =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

function browserSessionStorage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function readSessionKeyPresenceSnapshot(): string {
  const unsplash = isStudioStockImageConfigured(
    loadStudioStockImageAccessKey(browserSessionStorage()),
  );
  const resend = isNewsletterResendConfigured(
    loadNewsletterResendApiKey(browserNewsletterSessionStorage()),
  );
  const fal = isStudioFalConfigured(loadStudioFalApiKey(browserStudioFalSessionStorage()));
  return `${unsplash ? "1" : "0"}${resend ? "1" : "0"}${fal ? "1" : "0"}`;
}

function subscribeKeyPresence(onStoreChange: () => void): () => void {
  window.addEventListener("focus", onStoreChange);
  window.addEventListener("storage", onStoreChange);
  window.addEventListener("click", onStoreChange);
  document.addEventListener("visibilitychange", onStoreChange);
  return () => {
    window.removeEventListener("focus", onStoreChange);
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener("click", onStoreChange);
    document.removeEventListener("visibilitychange", onStoreChange);
  };
}

function useSessionKeyPresence(): { unsplash: boolean; resend: boolean; fal: boolean } {
  const snapshot = useSyncExternalStore(
    subscribeKeyPresence,
    readSessionKeyPresenceSnapshot,
    () => "000",
  );
  return {
    unsplash: snapshot.charAt(0) === "1",
    resend: snapshot.charAt(1) === "1",
    fal: snapshot.charAt(2) === "1",
  };
}

/**
 * 허브의 두 그룹. BYOK는 사용자가 외부 서비스에서 발급받아 연결하는 키로
 * 브라우저에만 보관되고, issued는 ToonStudio가 발급하는 개발자 API 키로
 * 서버에 해시만 보관된다. 보안 문구의 범위를 섞지 않는다.
 */
const KEY_GUIDE = [
  {
    id: "api-key-ai",
    group: "byok",
    art: "/brand/ink-tide/jobs/assist.webp",
    icon: KeyRound,
    name: { ko: "AI API 키", en: "AI API keys" },
    unlocks: {
      ko: "글·이미지·영상 생성을 내 AI 계정으로 실행해요. 키가 없어도 기본 무료 AI가 먼저 동작하고, 연결하면 모델 선택과 한도가 내 계정 기준으로 넓어져요.",
      en: "Runs text, image and video generation on your own AI account. The built-in free AI works without a key; connecting one widens model choice and limits to your account.",
    },
  },
  {
    id: "api-key-unsplash",
    group: "byok",
    art: "/brand/ink-tide/jobs/background.webp",
    icon: Images,
    name: { ko: "Unsplash 키", en: "Unsplash key" },
    unlocks: {
      ko: "소재 찾기에서 실제 사진을 검색해 원고에 넣을 수 있게 해요. 키가 없으면 사진 검색이 비활성화돼요.",
      en: "Enables real photo search in the asset finder. Without a key, photo search stays off.",
    },
  },
  {
    id: "api-key-resend",
    group: "byok",
    art: "/brand/ink-tide/states/mailbox.webp",
    icon: Mail,
    name: { ko: "Resend 키", en: "Resend key" },
    unlocks: {
      ko: "작가 뉴스레터를 실제로 발송해요. 키가 없으면 발송 대신 발송 기록만 남아요.",
      en: "Sends author newsletters for real. Without a key, sends are only recorded locally.",
    },
  },
  {
    id: "api-key-fal",
    group: "byok",
    art: "/brand/ink-tide/jobs/model.webp",
    icon: Layers,
    name: { ko: "fal.ai 키", en: "fal.ai key" },
    unlocks: {
      ko: "캐릭터·화풍 LoRA 학습과 생성을 내 fal 계정으로 실행해요. 키가 없으면 학습·생성이 비활성화돼요.",
      en: "Runs character and style LoRA training and generation on your fal account. Without a key, training and generation stay off.",
    },
  },
  {
    id: "api-key-developer",
    group: "issued",
    art: "/brand/atelier-page-heroes/developer-platform-hero.webp",
    icon: Braces,
    name: { ko: "개발자 API 키 (베타)", en: "Developer API keys (beta)" },
    unlocks: {
      ko: "ToonStudio가 발급하는 읽기 전용 키로 내 프로필·사용량을 외부 도구에서 조회해요. 운영자 활성화 전에는 발급되지 않으며, 발급된 키 원문은 한 번만 보여요.",
      en: "Read-only keys issued by ToonStudio for querying your profile and usage from external tools. Issuance waits for operator activation, and a new key is shown only once.",
    },
  },
] as const;

const KEY_FILTERS: readonly { readonly id: ConnectionFilterId; readonly ko: string; readonly en: string }[] = [
  { id: "all", ko: "모든 키 보기", en: "Show all keys" },
  { id: "connected", ko: "연결됨만", en: "Connected only" },
  { id: "unconnected", ko: "미연결만", en: "Not connected only" },
];

export function ApiKeyHubPage() {
  const location = useLocation();
  const keyParams = new URLSearchParams(location.search);
  const requestedKey = keyParams.get("service")
    ?? (keyParams.get("key") === "developer" ? "api-key-developer" : keyParams.get("key"))
    ?? location.hash.slice(1);
  const selectedKey = KEY_GUIDE.find((item) => item.id === requestedKey)?.id;
  keyParams.delete("service");
  keyParams.delete("key");
  const keyHref = (id: string) => {
    const params = new URLSearchParams(location.search);
    params.delete("service");
    params.delete("key");
    if (id === "api-key-developer") params.set("key", "developer");
    else params.set("service", id);
    return { pathname: location.pathname, search: params.toString(), hash: `#${id}` };
  };
  const previousSelection = useRef(selectedKey);
  useEffect(() => {
    if (previousSelection.current === selectedKey) return;
    previousSelection.current = selectedKey;
    const heading = selectedKey ? document.getElementById(selectedKey)?.querySelector("h2") : document.querySelector("main h1, h1");
    if (!(heading instanceof HTMLElement)) return;
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [selectedKey]);
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const heroCopy = resolveAtelierHorizonHeroLocale("api-key-hub", lang);
  useDocumentTitle(ko ? "API 키 허브 · ToonStudio" : "API key hub · ToonStudio");

  const [statusFilter, setStatusFilter] = useState<ConnectionFilterId>("all");
  const [sessionClearedNotice, setSessionClearedNotice] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const { level, isExpert } = useStudioUiExperienceLevel();
  const [guideOpen, setGuideOpen] = useState(isExpert);

  useEffect(() => {
    setGuideOpen(isExpert);
  }, [isExpert]);

  const { configuration } = useUserAi();
  const aiSummary = summarizeAiKeyStatus(configuration);
  const sessionPresence = useSessionKeyPresence();
  const hasAnySessionKey = sessionPresence.unsplash || sessionPresence.resend || sessionPresence.fal;
  const connectionStates = {
    ai: aiSummary.configuredConnections > 0,
    unsplash: sessionPresence.unsplash,
    resend: sessionPresence.resend,
    fal: sessionPresence.fal,
  };
  const hubSummary = summarizeHubConnections(connectionStates);
  const stateByGuideId: Readonly<Record<string, boolean>> = {
    "api-key-ai": connectionStates.ai,
    "api-key-unsplash": connectionStates.unsplash,
    "api-key-resend": connectionStates.resend,
    "api-key-fal": connectionStates.fal,
  };

  // 연결 상태 필터는 BYOK 그룹에만 적용한다. 발급 키는 연결 여부가 아니라
  // 발급 상태로 구분하므로 필터와 무관하게 자기 그룹에 남는다.
  const filteredGuideItems = KEY_GUIDE.filter((item) => item.group === "byok").filter((item) => {
    const connected = Boolean(stateByGuideId[item.id]);
    if (statusFilter === "connected") return connected;
    if (statusFilter === "unconnected") return !connected;
    return true;
  });
  const issuedGuideItems = KEY_GUIDE.filter((item) => item.group === "issued");

  const activeFilter = statusFilter === "all" ? null : KEY_FILTERS.find((item) => item.id === statusFilter);

  const clearAllSessionKeys = () => {
    saveStudioStockImageAccessKey(browserSessionStorage(), "");
    saveNewsletterResendApiKey(browserNewsletterSessionStorage(), "");
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "");
    window.dispatchEvent(new Event("storage"));
    setSessionClearedNotice(true);
  };

  return (
    <Container
      size="wide"
      data-testid="api-key-hub-root"
      data-ui-experience={level}
      className="py-4 sm:py-7 [word-break:keep-all]"
    >
      <IntegrationSceneHead
        scene="lock"
        size="strip"
        title={ko ? "API 키" : "API keys"}
        more={[
          ...KEY_FILTERS.map((item) => ({
            id: `filter-${item.id}`,
            label: ko ? item.ko : item.en,
            icon: ListFilter,
            active: statusFilter === item.id,
            onSelect: () => setStatusFilter(item.id),
          })),
          ...(hasAnySessionKey ? [{
            id: "clear-session",
            label: ko ? "현재 탭 키 모두 비우기" : "Clear this tab's keys",
            icon: Trash2,
            danger: true,
            onSelect: clearAllSessionKeys,
          }] : []),
        ]}
      />
      <PageExtra>
        <p>{ko ? "고급 도구" : "Advanced tool"}</p>
        <p>
          {ko
            ? "내가 연결하는 서비스 키(BYOK)와 ToonStudio가 발급하는 개발자 API 키를 구분해 관리해요."
            : "Service keys you connect (BYOK) and developer API keys issued by ToonStudio are managed separately."}
        </p>
        <p>
          {ko
            ? "필요한 서비스 키만 연결하세요(내 계정 청구 · 마스킹 표시)."
            : "Connect only the services you need (billed to your account · shown masked)."}
        </p>
        <p>
          {hubSummary.noneConfigured
            ? ko
              ? "아직 연결된 키가 없어요. 필요한 기능의 키만 골라 아래 카드에서 연결하면 돼요. 전부 연결할 필요는 없어요."
              : "No keys connected yet. Connect only the keys for features you need — there is no need to connect them all."
            : ko
              ? "연결한 서비스의 기능은 각 기능 화면에서 바로 사용할 수 있어요. 칩을 누르면 해당 키 카드로 이동해요."
              : "Connected services are available right away in their feature screens. Select a chip to jump to its key card."}
        </p>
      </PageExtra>

      {sessionClearedNotice ? (
        <p role="status" className="mb-3 text-sm font-medium text-accent">
          {ko ? "현재 탭에 저장된 세션 키를 모두 비웠어요." : "Cleared all session keys stored in this tab."}
        </p>
      ) : null}

      <section hidden={Boolean(selectedKey)} aria-label={ko ? "내 연결 상태" : "My connection status"}>
        <div className="mb-3 flex min-h-11 flex-wrap items-center gap-3">
          <p className="text-sm font-bold text-fg tabular-nums" role="status">
            {ko
              ? `내 서비스 키(BYOK) ${hubSummary.totalCount}개 중 ${hubSummary.configuredCount}개 연결됨`
              : `${hubSummary.configuredCount} of ${hubSummary.totalCount} BYOK service keys connected`}
          </p>
          {activeFilter ? (
            <button
              type="button"
              data-testid="api-key-hub-filter-reset"
              onClick={() => setStatusFilter("all")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-accent transition-colors duration-150 hover:bg-raised motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {ko ? activeFilter.ko : activeFilter.en}
              <X size={14} aria-hidden />
              <span className="sr-only">{ko ? "조건 지우기" : "Clear filter"}</span>
            </button>
          ) : null}
        </div>

        <h2 className="mb-1 text-base font-bold text-fg">
          {ko ? "내가 연결하는 서비스 키 (BYOK)" : "Service keys you connect (BYOK)"}
        </h2>
        <p className="mb-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {ko
            ? "외부 서비스에서 발급받은 키예요. 이 브라우저에만 보관되고 ToonStudio 서버에 저장되지 않아요."
            : "Keys issued by external services. They stay in this browser and are not stored on ToonStudio servers."}
        </p>
        {filteredGuideItems.length === 0 ? (
          <SceneEmpty
            scene="key"
            text={statusFilter === "connected"
              ? ko ? "현재 연결된 서비스 키가 없어요." : "No service keys are currently connected."
              : ko ? "모든 서비스 키가 연결돼 있어요." : "All service keys are connected."}
          />
        ) : (
          <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {filteredGuideItems.map((item) => {
              const connected = stateByGuideId[item.id];
              return (
                <li key={item.id} className="min-w-0">
                  <Link to={keyHref(item.id)} state={location.state} className="picture-tile" data-key-tile={item.id}>
                    <span className="picture-tile__art" data-ratio="photo">
                      <img src={item.art} alt="" width={480} height={480} decoding="async" className={`size-full object-cover ${THUMB_INSET_OUTLINE}`} />
                    </span>
                    <span className="picture-tile__label">
                      <span>{ko ? item.name.ko : item.name.en}</span>{" "}
                      <span className={`picture-tile__note inline-flex items-center gap-1.5 ${connected ? "text-good" : ""}`}>
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${connected ? "bg-good" : "border border-line-strong"}`} />
                        {connected ? (ko ? "연결됨" : "Connected") : ko ? "미연결" : "Not connected"}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <h2 className="mb-1 mt-6 text-base font-bold text-fg">
          {ko ? "ToonStudio가 발급하는 키" : "Keys issued by ToonStudio"}
        </h2>
        <p className="mb-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {ko
            ? "개발자 API 베타 키예요. 서버에는 해시만 보관되고 원문은 발급 때 한 번만 보여요. 운영자 활성화 전에는 발급되지 않아요."
            : "Developer API beta keys. Only a hash is stored on the server and the key itself is shown once at issuance. Issuance waits for operator activation."}
        </p>
        <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {issuedGuideItems.map((item) => (
            <li key={item.id} className="min-w-0">
              <Link to={keyHref(item.id)} state={location.state} className="picture-tile" data-key-tile={item.id}>
                <span className="picture-tile__art" data-ratio="photo">
                  <img src={item.art} alt="" width={480} height={480} decoding="async" className={`size-full object-cover ${THUMB_INSET_OUTLINE}`} />
                </span>
                <span className="picture-tile__label">
                  <span>{ko ? item.name.ko : item.name.en}</span>{" "}
                  <span className="picture-tile__note inline-flex items-center gap-1.5">
                    {ko ? "베타 · 발급 상태 확인" : "Beta · check issuance status"}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {selectedKey ? (
        <Link
          to={{ pathname: location.pathname, search: keyParams.toString(), hash: "" }}
          state={location.state}
          className="mb-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-bold text-accent transition-colors duration-150 hover:border-accent hover:bg-accent-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {ko ? "다른 서비스 선택" : "Choose another service"}
        </Link>
      ) : null}
      <section
        className="grid max-w-3xl gap-4"
        aria-label={ko ? "연동 키 목록" : "Integration keys"}
      >
        <div hidden={selectedKey !== "api-key-ai"}><AiKeyStatusCard /></div>
        <div hidden={selectedKey !== "api-key-unsplash"}><UnsplashKeyConnectCard /></div>
        <div hidden={selectedKey !== "api-key-resend"}><ResendKeyConnectCard /></div>
        <div hidden={selectedKey !== "api-key-fal"}><FalKeyConnectCard /></div>
      </section>

      <section
        className="mt-4 grid max-w-3xl gap-4"
        aria-label={ko ? "ToonStudio가 발급하는 개발자 API 키" : "Developer API keys issued by ToonStudio"}
        hidden={Boolean(selectedKey) && selectedKey !== "api-key-developer"}
      >
        <div id="api-key-developer">
          <DeveloperApiKeyCard />
        </div>
      </section>

      <PageExtra>
        <ApiKeyVaultVisualHud
          slots={[
            { id: "ai", shortLabel: "AI", connected: connectionStates.ai },
            { id: "unsplash", shortLabel: "Unsplash", connected: connectionStates.unsplash },
            { id: "resend", shortLabel: "Resend", connected: connectionStates.resend },
            { id: "fal", shortLabel: "fal.ai", connected: connectionStates.fal },
          ]}
        />
        <details
          data-testid="api-key-hub-guide-disclosure"
          open={guideOpen}
          onToggle={(event) => setGuideOpen(event.currentTarget.open)}
          className="group/api-key-guide mb-4 rounded-xl border border-line bg-card px-4 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] [&::-webkit-details-marker]:hidden">
            {ko ? "키별 용도·보관·전송 안내" : "Key use, storage and transmission"}
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-3 transition-transform duration-150 group-open/api-key-guide:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="space-y-6 border-t border-line/70 py-4">
            <section aria-label={ko ? "키별 용도 안내" : "What each key unlocks"}>
              <h2 className="font-bold text-fg">
                {ko ? "어떤 키가 무슨 기능을 켜나요?" : "What does each key unlock?"}
              </h2>
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {KEY_GUIDE.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.id} className="rounded-xl bg-panel/70 p-4">
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                          <Icon size={16} aria-hidden />
                        </span>
                        <h3 className="text-sm font-bold text-fg">{ko ? item.name.ko : item.name.en}</h3>
                        <span className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-fg-2">
                          {item.group === "byok"
                            ? ko ? "내가 연결 (BYOK)" : "You connect (BYOK)"
                            : ko ? "ToonStudio 발급" : "Issued by ToonStudio"}
                        </span>
                      </div>
                      <p className="mt-2.5 text-sm leading-6 text-fg-2">
                        {ko ? item.unlocks.ko : item.unlocks.en}
                      </p>
                      <Link
                        to={keyHref(item.id)}
                        state={location.state}
                        className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-accent transition-colors duration-150 hover:underline motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        {ko ? "키 카드로 이동" : "Go to the key card"}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section
              className="border-t border-line/70 pt-5"
              aria-label={ko ? "보안 안내" : "Security notice"}
            >
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                  <ShieldCheck size={18} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-fg">{ko ? "내 서비스 키(BYOK)는 내 브라우저에만" : "Your BYOK service keys stay in your browser"}</h2>
                  <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
                    {ko
                      ? "이 안내는 내가 연결하는 서비스 키(BYOK)에만 해당해요. AI 키는 메모리 전용 또는 암호화 보관함에, Unsplash·Resend·fal 키는 현재 탭 세션에만 저장돼요. 이 키들이 서버에 보관되지는 않지만, Resend 키는 뉴스레터 발송 순간에만 서버 릴레이로 한 번 전달되고, fal 키는 학습·생성 순간에 브라우저에서 fal로 직접 전송돼요. 키를 다른 사람과 공유하지 마세요."
                      : "This notice covers only the service keys you connect (BYOK). AI keys live in memory or an encrypted vault; the Unsplash, Resend and fal keys live in this tab's session only. Those keys are never stored on ToonStudio servers, though the Resend key is passed to the sending relay once, at the moment you send a newsletter, and the fal key is sent from your browser directly to fal when you train or generate. Never share your keys."}
                  </p>
                  <p
                    data-testid="api-key-hub-openrouter-notice"
                    className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]"
                  >
                    {ko
                      ? 'OpenRouter 개인 키(BYOK)는 ZDR · 학습 거부(data_collection: "deny") · 저장 안 함(store: false) · 자동 우회 차단(allow_fallbacks: false) 원칙을 지키며, 수동 동의 전에는 외부로 전송하지 않아요.'
                      : 'OpenRouter BYOK stays fail-closed with ZDR, data_collection: "deny", store: false, and allow_fallbacks: false. Nothing is sent externally before manual user consent.'}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                    {ko
                      ? "ToonStudio가 발급하는 개발자 API 키는 위 안내와 달라요. 서버에는 키 해시만 보관되고 원문은 발급 때 한 번만 보여요. 언제든 폐기할 수 있어요."
                      : "Developer API keys issued by ToonStudio differ: only a hash is stored on the server, the key itself is shown once at issuance, and it can be revoked anytime."}
                  </p>
                  <svg viewBox="0 0 600 56" className="mt-3 w-full max-w-2xl" aria-hidden="true">
                    <rect x="0" y="6" width="188" height="44" rx="10" fill="var(--color-card)" stroke="var(--color-good)" strokeOpacity="0.5" strokeWidth="1.2" />
                    <text x="94" y="24" textAnchor="middle" fill="var(--color-good)" fontSize="10" fontWeight="700">{ko ? "1. 메모리 전용" : "1. Memory Only"}</text>
                    <text x="94" y="39" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">{ko ? "새로고침 시 즉시 소멸" : "Cleared on reload"}</text>
                    <rect x="206" y="6" width="188" height="44" rx="10" fill="var(--color-card)" stroke="var(--color-accent)" strokeOpacity="0.5" strokeWidth="1.2" />
                    <text x="300" y="24" textAnchor="middle" fill="var(--color-accent)" fontSize="10" fontWeight="700">{ko ? "2. 현재 탭 세션" : "2. Tab Session"}</text>
                    <text x="300" y="39" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">{ko ? "탭 종료 시 자동 폐기" : "Cleared on tab close"}</text>
                    <rect x="412" y="6" width="188" height="44" rx="10" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
                    <text x="506" y="24" textAnchor="middle" fill="var(--color-fg)" fontSize="10" fontWeight="700">{ko ? "3. 암호화 보관함" : "3. Encrypted Vault"}</text>
                    <text x="506" y="39" textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5">{ko ? "서버 저장 없이 로컬 암복호" : "Client-side sealed vault"}</text>
                  </svg>
                </div>
              </div>
            </section>
          </div>
        </details>
      </PageExtra>

      <div className="mt-6">
        <AtelierPageVisualHero
          {...heroCopy}
          testId="api-key-hub-atelier-hero"
          disclosureCount={3}
        >
          <p className="m-0 [word-break:keep-all]">
            {ko
              ? "키를 저장하지 않아도 기본 무료 기능으로 작업할 수 있으며, 내가 연결한 서비스 키(BYOK)는 로컬 경계 안에서만 사용되고 언제든 지울 수 있어요."
              : "Built-in free features stay usable without keys; BYOK service keys you connect stay inside local browser boundaries and can be cleared anytime."}
          </p>
          <div className="flex flex-wrap gap-2">
            {API_KEY_VIDEO_OVERVIEW ? (
              <button
                type="button"
                data-testid="api-key-hub-video-brief-toggle"
                aria-pressed={videoOpen}
                onClick={() => setVideoOpen((open) => !open)}
                className={`${MEDIA_TOGGLE_CLASS} ${
                  videoOpen
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {videoOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <Film size={14} aria-hidden="true" />
                <span>
                  {videoOpen
                    ? ko
                      ? "동영상 개요 닫기"
                      : "Close video overview"
                    : ko
                      ? `동영상 개요 보기 (${API_KEY_VIDEO_OVERVIEW.durationLabel})`
                      : `Watch video overview (${API_KEY_VIDEO_OVERVIEW.durationLabel})`}
                </span>
              </button>
            ) : null}
            {API_KEY_AUDIO_GUIDE ? (
              <button
                type="button"
                data-testid="api-key-hub-audio-guide-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((open) => !open)}
                className={`${MEDIA_TOGGLE_CLASS} ${
                  audioOpen
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <Headphones size={14} aria-hidden="true" />
                <span>
                  {audioOpen
                    ? ko
                      ? "오디오 브리핑 닫기"
                      : "Close audio briefing"
                    : ko
                      ? "한국어 오디오 브리핑 듣기"
                      : "Listen to Korean audio briefing"}
                </span>
              </button>
            ) : null}
          </div>
          {videoOpen && API_KEY_VIDEO_OVERVIEW && API_KEY_AUDIO_GUIDE ? (
            <video
              data-testid="api-key-hub-video-brief-player"
              controls
              preload="none"
              playsInline
              poster={API_KEY_VIDEO_OVERVIEW.posterSrc}
              src={API_KEY_VIDEO_OVERVIEW.videoSrc}
              aria-label={ko ? API_KEY_VIDEO_OVERVIEW.titleKo : API_KEY_VIDEO_OVERVIEW.titleEn}
              className={`aspect-video w-full max-w-lg rounded-xl bg-card ${THUMB_INSET_OUTLINE}`}
            >
              <track
                kind="captions"
                src={API_KEY_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={ko ? "한국어 동영상 개요 자막" : "Korean video overview captions"}
                default
              />
            </video>
          ) : null}
          {audioOpen && API_KEY_AUDIO_GUIDE ? (
            <audio
              data-testid="api-key-hub-audio-guide-player"
              controls
              preload="none"
              src={API_KEY_AUDIO_GUIDE.src}
              aria-label={ko ? API_KEY_AUDIO_GUIDE.titleKo : API_KEY_AUDIO_GUIDE.titleEn}
              className="w-full"
            >
              <track
                kind="captions"
                src={API_KEY_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={ko ? "한국어 오디오 브리핑 자막" : "Korean audio briefing captions"}
                default
              />
            </audio>
          ) : null}
        </AtelierPageVisualHero>
      </div>

    </Container>
  );
}
