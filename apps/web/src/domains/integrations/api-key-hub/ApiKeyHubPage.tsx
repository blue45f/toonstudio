import { Film, Headphones, Images, KeyRound, Layers, Mail, Play, ShieldCheck, Trash2, X } from "lucide-react";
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
import { useUserAi } from "@/shared/ai/user-ai-store";
import {
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";

import { AiKeyStatusCard } from "./AiKeyStatusCard";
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

const KEY_GUIDE = [
  {
    id: "api-key-ai",
    icon: KeyRound,
    name: { ko: "AI API 키", en: "AI API keys" },
    unlocks: {
      ko: "글·이미지·영상 생성을 내 AI 계정으로 실행해요. 키가 없어도 기본 무료 AI가 먼저 동작하고, 연결하면 모델 선택과 한도가 내 계정 기준으로 넓어져요.",
      en: "Runs text, image and video generation on your own AI account. The built-in free AI works without a key; connecting one widens model choice and limits to your account.",
    },
  },
  {
    id: "api-key-unsplash",
    icon: Images,
    name: { ko: "Unsplash 키", en: "Unsplash key" },
    unlocks: {
      ko: "소재 찾기에서 실제 사진을 검색해 원고에 넣을 수 있게 해요. 키가 없으면 사진 검색이 비활성화돼요.",
      en: "Enables real photo search in the asset finder. Without a key, photo search stays off.",
    },
  },
  {
    id: "api-key-resend",
    icon: Mail,
    name: { ko: "Resend 키", en: "Resend key" },
    unlocks: {
      ko: "작가 뉴스레터를 실제로 발송해요. 키가 없으면 발송 대신 발송 기록만 남아요.",
      en: "Sends author newsletters for real. Without a key, sends are only recorded locally.",
    },
  },
  {
    id: "api-key-fal",
    icon: Layers,
    name: { ko: "fal.ai 키", en: "fal.ai key" },
    unlocks: {
      ko: "캐릭터·화풍 LoRA 학습과 생성을 내 fal 계정으로 실행해요. 키가 없으면 학습·생성이 비활성화돼요.",
      en: "Runs character and style LoRA training and generation on your fal account. Without a key, training and generation stay off.",
    },
  },
] as const;

export function ApiKeyHubPage() {
  const location = useLocation();
  const keyParams = new URLSearchParams(location.search);
  const selectedKey = KEY_GUIDE.find((item) => item.id === (keyParams.get("service") ?? location.hash.slice(1)))?.id;
  keyParams.delete("service");
  const keyHref = (id: string) => {
    const params = new URLSearchParams(location.search);
    params.set("service", id);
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

  const filteredGuideItems = KEY_GUIDE.filter((item) => {
    const connected = Boolean(stateByGuideId[item.id]);
    if (statusFilter === "connected") return connected;
    if (statusFilter === "unconnected") return !connected;
    return true;
  });

  const clearAllSessionKeys = () => {
    saveStudioStockImageAccessKey(browserSessionStorage(), "");
    saveNewsletterResendApiKey(browserNewsletterSessionStorage(), "");
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "");
    window.dispatchEvent(new Event("storage"));
    setSessionClearedNotice(true);
  };

  return (
    <Container size="wide" className="py-8 sm:py-12">
      <Link
        to="/settings/integrations"
        className="inline-flex min-h-11 items-center text-sm font-bold text-accent"
      >
        ← {ko ? "연동 센터" : "Integration center"}
      </Link>

      <header className="mb-7 mt-3" data-site-page-header-size="default">
        <div className="max-w-3xl">
            <p className="eyebrow flex items-center gap-1.5 text-accent">
              <KeyRound size={14} aria-hidden /> {ko ? "외부 서비스 키 관리" : "API KEY HUB"}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <h1 className="text-[length:var(--site-task-heading-size)] font-bold leading-[1.2] tracking-[-0.025em] text-fg">
                {ko ? "API 키 허브" : "API key hub"}
              </h1>
              <span className="inline-flex items-center rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-bold text-fg-2">
                {ko ? "고급 도구" : "Advanced tool"}
              </span>
            </div>
            <p className="mt-3 text-sm leading-7 text-fg-2">
              {ko
                ? "필요한 서비스 키만 연결하세요(내 계정 청구 · 마스킹 표시)."
                : "Connect only the services you need (billed to your account · shown masked)."}
            </p>
        </div>
      </header>

      <div className="mb-6">
        <AtelierPageVisualHero
          {...heroCopy}
          testId="api-key-hub-atelier-hero"
          disclosureCount={3}
        >
          <p className="m-0">
            {ko
              ? "키를 저장하지 않아도 기본 무료 기능으로 작업할 수 있으며, 등록한 키는 로컬 경계 안에서만 사용되고 언제든 지울 수 있어요."
              : "Built-in free features stay usable without keys; any saved key stays inside local browser boundaries and can be cleared anytime."}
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
                    ? "border-accent bg-accent text-on-accent"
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
                    ? "border-accent bg-accent text-on-accent"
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
              className="aspect-video w-full max-w-lg rounded-xl border border-line bg-card"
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

      <section
        className="mb-6 rounded-2xl border border-line bg-panel/50 p-4"
        hidden={Boolean(selectedKey)}
        aria-label={ko ? "내 연결 상태" : "My connection status"}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-fg">{ko ? "내 연결 상태" : "My connection status"}</h2>
          <p className="text-sm font-bold text-fg" role="status">
            {ko
              ? `${hubSummary.totalCount}개 중 ${hubSummary.configuredCount}개 연결됨`
              : `${hubSummary.configuredCount} of ${hubSummary.totalCount} connected`}
          </p>
        </div>

        <ApiKeyVaultVisualHud
          slots={[
            { id: "ai", shortLabel: "AI", connected: connectionStates.ai },
            { id: "unsplash", shortLabel: "Unsplash", connected: connectionStates.unsplash },
            { id: "resend", shortLabel: "Resend", connected: connectionStates.resend },
            { id: "fal", shortLabel: "fal.ai", connected: connectionStates.fal },
          ]}
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label={ko ? "연결 상태 필터" : "Connection status filter"}
            className="flex flex-wrap gap-1.5"
          >
            {([
              { id: "all", koLabel: "전체", enLabel: "All" },
              { id: "connected", koLabel: "연결됨만", enLabel: "Connected" },
              { id: "unconnected", koLabel: "미연결만", enLabel: "Not connected" },
            ] as const).map((filterItem) => {
              const active = statusFilter === filterItem.id;
              return (
                <button
                  key={filterItem.id}
                  type="button"
                  data-testid={`api-key-hub-filter-${filterItem.id}`}
                  aria-pressed={active}
                  onClick={() => setStatusFilter(filterItem.id)}
                  className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {ko ? filterItem.koLabel : filterItem.enLabel}
                </button>
              );
            })}
          </div>
          {hasAnySessionKey ? (
            <button
              type="button"
              data-testid="api-key-hub-clear-session-keys"
              onClick={clearAllSessionKeys}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-bad/50 hover:text-bad"
            >
              <Trash2 size={13} aria-hidden />
              {ko ? "현재 탭 세션 키 모두 비우기" : "Clear tab session keys"}
            </button>
          ) : null}
        </div>

        {sessionClearedNotice ? (
          <p role="status" className="mt-2 text-xs font-medium text-accent">
            {ko
              ? "현재 탭에 저장된 세션 키를 모두 비웠어요."
              : "Cleared all session keys stored in this tab."}
          </p>
        ) : null}

        {filteredGuideItems.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-card/40 px-3.5 py-3 text-xs text-fg-3">
            {statusFilter === "connected"
              ? ko
                ? "현재 연결된 서비스 키가 없어요."
                : "No service keys are currently connected."
              : ko
                ? "모든 서비스 키가 연결돼 있어요."
                : "All service keys are connected."}
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {filteredGuideItems.map((item) => {
              const connected = stateByGuideId[item.id];
              return (
                <li key={item.id}>
                  <Link
                    to={keyHref(item.id)} state={location.state}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-3.5 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
                  >
                    <span
                      aria-hidden
                      className={`size-2 shrink-0 rounded-full ${connected ? "bg-good" : "bg-fg-3/40"}`}
                    />
                    {ko ? item.name.ko : item.name.en}
                    <span className={connected ? "text-good" : "text-fg-3"}>
                      {connected ? (ko ? "연결됨" : "Connected") : ko ? "미연결" : "Not connected"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-xs leading-5 text-fg-3">
          {hubSummary.noneConfigured
            ? ko
              ? "아직 연결된 키가 없어요. 필요한 기능의 키만 골라 아래 카드에서 연결하면 돼요. 전부 연결할 필요는 없어요."
              : "No keys connected yet. Connect only the keys for features you need — there is no need to connect them all."
            : ko
              ? "연결한 서비스의 기능은 각 기능 화면에서 바로 사용할 수 있어요. 칩을 누르면 해당 키 카드로 이동해요."
              : "Connected services are available right away in their feature screens. Select a chip to jump to its key card."}
        </p>
      </section>

      {selectedKey ? <Link to={{ pathname: location.pathname, search: keyParams.toString(), hash: "" }} state={location.state} className="mb-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-sm font-bold text-accent">{ko ? "다른 서비스 선택" : "Choose another service"}</Link> : null}
      <details className="mb-4 rounded-xl border border-line bg-panel px-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-fg-2">{ko ? "키별 용도·보관·전송 안내" : "Key use, storage and transmission"}</summary>
      <section
        className="mb-6 rounded-2xl border border-line bg-panel/50 p-4 sm:p-5"
        aria-label={ko ? "키별 용도 안내" : "What each key unlocks"}
      >
        <h2 className="font-bold text-fg">
          {ko ? "어떤 키가 무슨 기능을 켜나요?" : "What does each key unlock?"}
        </h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {KEY_GUIDE.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.id} className="rounded-xl border border-line bg-card/60 p-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                    <Icon size={16} aria-hidden />
                  </span>
                  <h3 className="text-sm font-bold text-fg">{ko ? item.name.ko : item.name.en}</h3>
                </div>
                <p className="mt-2.5 text-sm leading-6 text-fg-2">
                  {ko ? item.unlocks.ko : item.unlocks.en}
                </p>
                <Link
                  to={keyHref(item.id)} state={location.state}
                  className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-accent"
                >
                  {ko ? "키 카드로 이동" : "Go to the key card"}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        className="mb-6 rounded-2xl border border-line bg-panel/50 p-4"
        aria-label={ko ? "보안 안내" : "Security notice"}
      >
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <ShieldCheck size={18} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-fg">{ko ? "키는 내 브라우저에만" : "Keys stay in your browser"}</h2>
            <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {ko
                ? "AI 키는 메모리 전용 또는 암호화 보관함에, Unsplash·Resend·fal 키는 현재 탭 세션에만 저장돼요. 키가 서버에 보관되지는 않지만, Resend 키는 뉴스레터 발송 순간에만 서버 릴레이로 한 번 전달되고, fal 키는 학습·생성 순간에 브라우저에서 fal로 직접 전송돼요. 키를 다른 사람과 공유하지 마세요."
                : "AI keys live in memory or an encrypted vault; the Unsplash, Resend and fal keys live in this tab's session only. Keys are never stored on ToonStudio servers, though the Resend key is passed to the sending relay once, at the moment you send a newsletter, and the fal key is sent from your browser directly to fal when you train or generate. Never share your keys."}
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
      </details>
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
        className="mt-6 rounded-2xl border border-dashed border-line bg-card/50 p-6"
        aria-label={ko ? "추가 연동 안내" : "More integrations"}
      >
        <h2 className="font-bold text-fg">
          {ko ? "더 많은 연동이 필요하신가요?" : "Need more integrations?"}
        </h2>
        <p className="mt-2 text-sm leading-7 text-fg-2">
          {ko
            ? "저장소·알림·게시·결제 공급자는 연동 센터에서 확인하세요."
            : "Inspect storage, notification, publishing, and payment providers in the integration center."}
        </p>
        <Link
          to="/settings/integrations"
          className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
        >
          {ko ? "연동 센터 열기" : "Open integration center"}
        </Link>
      </section>
    </Container>
  );
}
