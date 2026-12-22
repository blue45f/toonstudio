import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import {
  Braces,
  Check,
  Code2,
  Copy,
  Download,
  FileSpreadsheet,
  Headphones,
  KeyRound,
  Play,
  Rocket,
  Search,
  Webhook,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getApiErrorMessage } from "@/platform/api";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { IntegrationError, IntegrationLoading, IntegrationPage } from "./IntegrationUi";
import { DeveloperAccessPlanSection } from "./DeveloperAccessPlanSection";
import { DeveloperContractVisualHud } from "./DeveloperContractVisualHud";
import { buildDeveloperContractCsv } from "./developer-contract-csv";
import { integrationsStatusText } from "./integrations-status-i18n";
import { integrationPlatformClient } from "./integration-platform-client";
import { downloadIntegrationJson } from "./integration-platform-storage";
import type { DeveloperManifestResponse } from "./integration-platform-types";

const DEVELOPER_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["developer-platform"];
const DEVELOPER_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const AUDIO_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

function TokenList({ values, emptyLabel }: { values: readonly string[]; emptyLabel: string }) {
  if (values.length === 0) {
    return <p className="mt-3 text-xs text-fg-3">{emptyLabel}</p>;
  }
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {values.map((value) => (
        <code key={value} className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2">
          {value}
        </code>
      ))}
    </div>
  );
}

const START_STEPS = [
  {
    ko: ["어떤 API인가요", "공개 카탈로그 조회와 사용자 승인 프로젝트 기능을 REST API로 호출하고, 변경 알림은 서명 Webhook으로, 도구 연결은 MCP로 받아요."],
    en: ["What API is it", "Call the public catalog and user-authorized project features over REST, receive change notifications through signed webhooks, and connect tools through MCP."],
  },
  {
    ko: ["어떤 권한이 필요한가요", "접근 범위는 OAuth scope가 정해요. API 키 발급·OAuth 앱 심사·MCP 외부 공개는 운영자 활성화가 필요한 단계라, 그 전까지는 이 계약 공개가 시작점이에요."],
    en: ["Which grant applies", "OAuth scopes define the access boundary. API key issuance, OAuth app review and public MCP exposure are operator activation steps, so this published contract is the starting point until then."],
  },
  {
    ko: ["어디서 시작하나요", "첫 요청으로 계약을 불러와 버전을 고정하고, 아래 본문에서 scope·이벤트·액션을 확인하세요. 공급자별 연결 상태는 연동 센터에서 봐요."],
    en: ["Where to start", "Load the contract with the first request, pin its version, then check the scopes, events and actions below. Per-provider connection state lives in the integration center."],
  },
] as const;

const START_LINKS = [
  { href: "/about/technology/references", ko: "기술 참고 자료", en: "Engineering references" },
  { href: "/about/technology/playbook", ko: "엔지니어링 플레이북", en: "Engineering playbook" },
  { href: "/settings/api-keys", ko: "API 키 화면", en: "API key settings" },
  { href: "/settings/integrations", ko: "연동 센터", en: "Integration center" },
] as const;

function DeveloperStartGuide({ ko }: { ko: boolean }) {
  return (
    <section aria-labelledby="developer-start-title" className="mb-6">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-5">
          <h2 id="developer-start-title" className="flex items-center gap-2 text-lg font-bold text-fg">
            <Rocket size={18} aria-hidden /> {ko ? "시작하기" : "Start here"}
          </h2>
          <ol className="mt-4 space-y-4">
            {START_STEPS.map((step, index) => {
              const [title, body] = ko ? step.ko : step.en;
              return (
                <li key={title} className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-fg">{title}</h3>
                    <p className="mt-1 text-sm leading-6 text-fg-2">{body}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <figure className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
          <figcaption className="flex items-center justify-between border-b border-line px-5 py-3">
            <span className="text-xs font-bold uppercase tracking-[0.08em] text-fg-2">
              {ko ? "첫 요청 · 계약 불러오기" : "First request · load the contract"}
            </span>
            <Code2 size={14} aria-hidden />
          </figcaption>
          <div className="flex flex-1 flex-col justify-center p-5">
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
            <pre tabIndex={0} role="region" aria-label={ko ? "첫 요청 코드" : "First request code"} className="overflow-x-auto rounded-xl border border-line bg-canvas p-4 text-xs leading-6 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <code>GET /api/integrations/developer-manifest</code>
            </pre>
            <p className="mt-3 text-sm leading-6 text-fg-2">
              {ko
                ? "이 화면이 실제로 호출하는 주소예요. 응답의 schema·scopes·events·actions·webhook·safety가 아래 본문 그대로 그려져요."
                : "This is the exact endpoint this page calls. Its schema, scopes, events, actions, webhook and safety fields are rendered verbatim below."}
            </p>
          </div>
        </figure>
      </div>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label={ko ? "개발자 자료와 설정" : "Developer resources and settings"}>
        {START_LINKS.map((link) => (
          <Link key={link.href} to={link.href} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-sm font-semibold text-fg hover:text-accent">
            {ko ? link.ko : link.en}
          </Link>
        ))}
      </nav>
      <p className="mt-3 text-xs leading-5 text-fg-3">
        {ko
          ? "창작 기능에 연결하는 외부 서비스 키는 설정의 API 키 화면에서 관리해요. 이 페이지의 개발자 계약과는 별개의 키예요."
          : "External service keys connected to creation features are managed on the API key settings screen — separate from the developer contract on this page."}
      </p>
    </section>
  );
}

type WebhookEventId = "episode-published-hmac" | "asset-bundle-verified" | "crdt-snapshot-sealed";
type SandboxScopeId = "readonly-canvas-ast" | "layer-filter-worker" | "signed-export-webhook";

const WEBHOOK_EVENT_OPTIONS: readonly {
  readonly id: WebhookEventId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "episode-published-hmac",
    ko: "회차 발행 HMAC 서명 웹훅",
    en: "Episode Published HMAC",
    detailKo: "새 회차 패키지를 발행하면 X-ToonStudio-Signature-256 헤더로 서명한 이벤트를 보내요.",
    detailEn: "Dispatches X-ToonStudio-Signature-256 signed payloads when an episode package is published.",
  },
  {
    id: "asset-bundle-verified",
    ko: "소재 번들 무결성 검증",
    en: "Asset Bundle Verified",
    detailKo: "3D 배경과 브러시 번들의 SHA-256 해시, 라이선스 메타데이터 검증이 끝나면 알려요.",
    detailEn: "Emits SHA-256 digest and license verification events for 3D and brush asset bundles.",
  },
  {
    id: "crdt-snapshot-sealed",
    ko: "CRDT 캔버스 스냅샷 봉인",
    en: "CRDT Snapshot Sealed",
    detailKo: "공동 작업 캔버스의 리비전 스냅샷이 바꿀 수 없는 체크포인트로 봉인되면 실행돼요.",
    detailEn: "Triggers when a collaborative canvas CRDT revision is sealed as an immutable checkpoint.",
  },
];

const SANDBOX_SCOPE_OPTIONS: readonly {
  readonly id: SandboxScopeId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "readonly-canvas-ast",
    ko: "읽기 전용 캔버스 AST",
    en: "Read-Only Canvas AST",
    detailKo: "원본 비트맵 반출 없이 컷·말풍선·레이어 트리 구조만 읽는 최소 권한 샌드박스",
    detailEn: "Least-privilege sandbox reading panel, balloon, and layer AST nodes without raw bitmaps",
  },
  {
    id: "layer-filter-worker",
    ko: "레이어 필터 WebWorker",
    en: "Layer Filter Worker",
    detailKo: "격리된 WebWorker에서 선택 레이어에 톤·하프톤·색보정 필터만 실행하는 플러그인 범위",
    detailEn: "Isolated WebWorker scope applying screentone and color grading filters to active layers",
  },
  {
    id: "signed-export-webhook",
    ko: "서명된 내보내기 웹훅",
    en: "Signed Export Webhook",
    detailKo: "사용자 명시 승인 후 생성된 배포 매니페스트 URL만 외부 CI/CD 파이프라인에 전달",
    detailEn: "Delivers signed export manifest URLs to external CI/CD pipelines after explicit user consent",
  },
];

export function DeveloperPlatformPage() {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const ko = isKo;
  const [searchParams, setSearchParams] = useSearchParams();
  const tokenQuery = searchParams.get("q") ?? "";
  const { activeScreen } = useTaskScreen({ ids: ["contract", "start", "sandbox"], defaultScreen: "contract" });
  useDocumentTitle(ko ? "개발자 플랫폼 · ToonStudio" : "Developer platform · ToonStudio");
  const [manifest, setManifest] = useState<DeveloperManifestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [curlCopied, setCurlCopied] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [webhookEvent, setWebhookEvent] = useState<WebhookEventId>("episode-published-hmac");
  const [sandboxScope, setSandboxScope] = useState<SandboxScopeId>("readonly-canvas-ast");

  const activeEvent = WEBHOOK_EVENT_OPTIONS.find((item) => item.id === webhookEvent) ?? WEBHOOK_EVENT_OPTIONS[0];
  const activeScope = SANDBOX_SCOPE_OPTIONS.find((item) => item.id === sandboxScope) ?? SANDBOX_SCOPE_OPTIONS[0];

  useEffect(() => {
    let cancelled = false;
    void integrationPlatformClient
      .developerManifest()
      .then((response) => {
        if (!cancelled) {
          setManifest(response);
          setError(null);
        }
      })
      .catch(async (reason: unknown) => {
        if (!cancelled) {
          setError(
            await getApiErrorMessage(
              reason,
              integrationsStatusText("integrations.status.developer.loadFailed", "개발자 계약을 불러오지 못했어요."),
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]);

  const updateTokenQuery = (nextQ: string) => {
    const next = new URLSearchParams(searchParams);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const filteredContract = useMemo(() => {
    if (!manifest) return null;
    const needle = tokenQuery.trim().toLowerCase();
    if (!needle) {
      return {
        scopes: manifest.scopes,
        events: manifest.events,
        actions: manifest.actions,
        safety: Object.entries(manifest.safety),
      };
    }
    return {
      scopes: manifest.scopes.filter((item) => item.toLowerCase().includes(needle)),
      events: manifest.events.filter((item) => item.toLowerCase().includes(needle)),
      actions: manifest.actions.filter((item) => item.toLowerCase().includes(needle)),
      safety: Object.entries(manifest.safety).filter(([k, v]) => `${k} ${String(v)}`.toLowerCase().includes(needle)),
    };
  }, [manifest, tokenQuery]);

  const copyCurlCommand = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://www.toonstudio.cloud";
    try {
      await navigator.clipboard?.writeText(`curl -fsSL ${origin}/api/integrations/developer-manifest`);
      setCurlCopied(true);
      window.setTimeout(() => setCurlCopied(false), 1800);
    } catch {
      setCurlCopied(false);
    }
  };

  const exportCsv = () => {
    if (!manifest) return;
    const csv = buildDeveloperContractCsv(manifest, ko);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-developer-contract-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const retry = () => {
    setError(null);
    setReloadCount((count) => count + 1);
  };

  return (
    <IntegrationPage
      eyebrow={ko ? "API · Webhook · MCP" : "API · Webhook · MCP"}
      title={ko ? "개발자 플랫폼" : "Developer platform"}
      description={
        ko
          ? "공개 카탈로그와 승인된 프로젝트 기능을 REST API·서명 Webhook·MCP 도구로 연결하는 권한 계약이에요."
          : "Scoped permission contract for public catalog, user-authorized REST APIs, signed webhooks, and MCP tools."
      }
    >
      <TaskScreenNavigation
        label={ko ? "개발자 작업 선택" : "Developer tasks"}
        activeScreen={activeScreen}
        defaultScreen="contract"
        items={[
          { id: "contract", label: ko ? "API 계약·다운로드" : "API contract" },
          { id: "start", label: ko ? "시작 안내" : "Getting started" },
          { id: "sandbox", label: ko ? "연결 미리보기" : "Connection preview" },
        ]}
      />
      <div hidden={activeScreen !== "start"}>
        <figure className="relative mb-6 overflow-hidden rounded-[1.75rem] border border-line">
          <img
            src="/brand/hero/developers-hero.webp"
            srcSet="/brand/hero/developers-hero-960.webp 960w, /brand/hero/developers-hero.webp 1680w"
            sizes="(max-width: 1280px) 100vw, 1216px"
            width={1680}
            height={560}
            alt={ko ? "만화 칸으로 나뉜 개발자 작업실 — 모니터 속 노드 그래프와 벨·플러그 홀로그램" : "Comic-panel developer studio with node graphs and webhook holograms"}
            fetchPriority="high"
            decoding="async"
            className="block aspect-[3/1] w-full object-cover motion-safe:animate-fade-up"
          />
          <figcaption className="absolute bottom-3 left-3 rounded-full border border-line bg-canvas/95 px-2.5 py-1 text-xs font-semibold text-fg">
            {ko ? "개발자 SDK·웹훅 연동 아틀리에 일러스트" : "Developer SDK and webhook illustration"}
          </figcaption>
        </figure>
        <DeveloperStartGuide ko={ko} />
      </div>
      <div hidden={activeScreen !== "sandbox"}>
        <section
          data-testid="developer-platform-webhook-bar"
          aria-label={pickLang("개발자 웹훅·플러그인 샌드박스 워크벤치", "Developer webhook and plugin sandbox workbench")}
          className="mb-5 rounded-2xl border border-line bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-accent">
              {pickLang("웹훅·플러그인 연결 미리보기", "Preview webhook and plugin connections")}
            </span>
            <span className="min-h-11 rounded-lg border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg-3">
              {pickLang("선택 예시 · 실제 전송·권한 변경 없음", "Selection preview · No requests or permission changes")}
            </span>
          </div>
          <div
            className="mt-3 flex flex-wrap items-center gap-2"
            role="group"
            aria-label={pickLang("서명 웹훅 이벤트", "Signed webhook event")}
          >
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("웹훅 이벤트", "Webhook Event")}
            </span>
            {WEBHOOK_EVENT_OPTIONS.map((item) => {
              const active = item.id === webhookEvent;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`dev-platform-event-${item.id}`}
                  aria-pressed={active}
                  onClick={() => setWebhookEvent(item.id)}
                  className={
                    active
                      ? "min-h-11 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent"
                      : "min-h-11 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2"
                  }
                >
                  {pickLang(item.ko, item.en)}
                </button>
              );
            })}
          </div>
          <div
            className="mt-2 flex flex-wrap items-center gap-2"
            role="group"
            aria-label={pickLang("샌드박스 권한 범위", "Sandbox permission scope")}
          >
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("권한 범위", "Sandbox Scope")}
            </span>
            {SANDBOX_SCOPE_OPTIONS.map((item) => {
              const active = item.id === sandboxScope;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`dev-platform-scope-${item.id}`}
                  aria-pressed={active}
                  onClick={() => setSandboxScope(item.id)}
                  className={
                    active
                      ? "min-h-11 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent"
                      : "min-h-11 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2"
                  }
                >
                  {pickLang(item.ko, item.en)}
                </button>
              );
            })}
          </div>
          <details className="mt-3 rounded-xl border border-line bg-panel px-3 py-2">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-fg-2">
              {pickLang("개발자 상세 (선택한 연결의 기술 정보)", "Developer details (Selected connection tech spec)")}
            </summary>
            <p
              data-testid="developer-platform-status"
              aria-live="polite"
              className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg"
            >
              {pickLang(
                `${activeEvent.ko} + ${activeScope.ko} · ${activeEvent.detailKo} (${activeScope.detailKo})`,
                `${activeEvent.en} + ${activeScope.en} · ${activeEvent.detailEn} (${activeScope.detailEn})`,
              )}
            </p>
          </details>
        </section>
      </div>
      <div hidden={activeScreen !== "contract"}>
        <div className="mb-6">
          <AtelierPageVisualHero
            testId="developer-platform-atelier-visual-hero"
            imageSrc={DEVELOPER_HERO.src}
            imageAlt={pickLang(DEVELOPER_HERO.altKo, DEVELOPER_HERO.altEn)}
            eyebrow={pickLang(DEVELOPER_HERO.eyebrowKo, DEVELOPER_HERO.eyebrowEn)}
            title={pickLang(DEVELOPER_HERO.titleKo, DEVELOPER_HERO.titleEn)}
            subtitle={pickLang(DEVELOPER_HERO.subtitleKo, DEVELOPER_HERO.subtitleEn)}
            chips={DEVELOPER_HERO.chips.map((chip) => ({
              label: pickLang(chip.labelKo, chip.labelEn),
              value: pickLang(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={pickLang("운영자 활성화 범위 · 오디오 가이드", "Operator activation scope & audio guide")}
            disclosureCount={2}
          >
            <p className="m-0">
              {pickLang(
                "API 키 발급·OAuth 앱 심사·MCP 외부 공개는 운영자 활성화가 필요한 별도 단계예요. 이 화면은 현재 구현된 범위와 권한 계약을 숨기지 않고 공개해요.",
                "API key issuance, OAuth app review and public MCP exposure remain explicit operator activation steps. This surface exposes the implemented contract without implying activation.",
              )}
            </p>
            {DEVELOPER_AUDIO_GUIDE ? (
              <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg">
                    {pickLang(DEVELOPER_AUDIO_GUIDE.titleKo, DEVELOPER_AUDIO_GUIDE.titleEn)}
                  </span>
                  <button
                    type="button"
                    data-testid="developer-platform-guide-audio-toggle"
                    aria-pressed={audioOpen}
                    onClick={() => setAudioOpen((open) => !open)}
                    className={`${AUDIO_TOGGLE_BTN_CLASS} ${
                      audioOpen
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    {audioOpen ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                    <Headphones size={14} aria-hidden="true" />
                    <span>{audioOpen ? pickLang("오디오 닫기", "Close audio") : pickLang("오디오 가이드 듣기", "Listen to audio guide")}</span>
                  </button>
                </div>
                {audioOpen ? (
                  <audio
                    data-testid="developer-platform-guide-audio-player"
                    controls
                    preload="none"
                    src={DEVELOPER_AUDIO_GUIDE.src}
                    aria-label={pickLang(DEVELOPER_AUDIO_GUIDE.titleKo, DEVELOPER_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={DEVELOPER_AUDIO_GUIDE.captionsSrc}
                      srcLang={isKo ? "ko" : "en"}
                      label={pickLang("오디오 가이드 자막", "Audio guide captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            ) : null}
          </AtelierPageVisualHero>
        </div>
        {!manifest && !error ? (
          <IntegrationLoading message={ko ? "개발자 계약을 불러오고 있어요." : "Loading developer contract."} />
        ) : null}
        {error ? <IntegrationError message={error} onRetry={retry} /> : null}
        {manifest && filteredContract ? (
          <>
            <div className="mb-6 space-y-3 rounded-2xl border border-line bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-fg">
                    {ko ? `${manifest.providers}개 공급자 연동 계약` : `${manifest.providers} provider contracts`}
                  </p>
                  <details className="mt-1.5">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-3 [word-break:keep-all]">
                      {ko ? "개발자 상세 (계약 스키마 ID)" : "Developer details (Schema ID)"}
                    </summary>
                    <p className="mt-1 font-mono text-xs text-fg-3">{manifest.schema}</p>
                  </details>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="developer-copy-curl"
                    onClick={() => void copyCurlCommand()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-semibold text-fg-2 hover:text-fg"
                  >
                    {curlCopied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                    {curlCopied ? (ko ? "cURL 복사됨" : "cURL copied") : (ko ? "cURL 명령 복사" : "Copy cURL")}
                  </button>
                  <button
                    type="button"
                    data-testid="developer-export-csv"
                    onClick={exportCsv}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-semibold text-fg-2 hover:text-fg"
                  >
                    <FileSpreadsheet size={14} aria-hidden />
                    {ko ? "계약 표 CSV" : "Export CSV"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadIntegrationJson("toonstudio-developer-manifest.json", manifest)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-fg"
                  >
                    <Download size={15} aria-hidden /> {ko ? "Manifest 다운로드" : "Download manifest"}
                  </button>
                </div>
              </div>
              <label className="relative block max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden />
                <input
                  type="search"
                  data-testid="developer-contract-search"
                  value={tokenQuery}
                  onChange={(event) => updateTokenQuery(event.target.value)}
                  placeholder={ko ? "Scope·이벤트·액션·안전 규칙 검색" : "Search scopes, events, actions, or safety"}
                  aria-label={ko ? "Scope·이벤트·액션·안전 규칙 검색" : "Search scopes, events, actions, or safety"}
                  className="min-h-11 w-full rounded-xl border border-line bg-canvas pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
                />
              </label>
            </div>

            <DeveloperContractVisualHud
              providersCount={manifest.providers}
              scopesCount={filteredContract.scopes.length}
              eventsCount={filteredContract.events.length}
              actionsCount={filteredContract.actions.length}
              safetyEnabledCount={filteredContract.safety.filter(([, v]) => v).length}
              safetyTotalCount={filteredContract.safety.length}
            />

            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-line bg-card p-5">
                <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
                  <KeyRound size={18} aria-hidden /> {ko ? "계정 연결 권한 범위 (OAuth)" : "OAuth scopes"}
                </h2>
                <TokenList values={filteredContract.scopes} emptyLabel={ko ? "일치하는 권한 범위 없음" : "No matching scopes"} />
              </section>
              <section className="rounded-2xl border border-line bg-card p-5">
                <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
                  <Webhook size={18} aria-hidden /> {ko ? "서명 웹훅 연동 규격" : "Webhook contract"}
                </h2>
                <details className="mt-3 rounded-xl border border-line bg-panel/50 px-3 py-2">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-2 [word-break:keep-all]">
                    {ko ? "개발자 상세 (웹훅 계약 JSON)" : "Developer details (Webhook contract JSON)"}
                  </summary>
                  <figure className="mt-2 overflow-hidden rounded-xl border border-line bg-canvas">
                    <figcaption className="flex items-center justify-between border-b border-line px-4 py-2.5">
                      <span className="text-xs font-bold uppercase tracking-[0.08em] text-fg-2">
                        {ko ? "웹훅 계약 JSON" : "Webhook contract JSON"}
                      </span>
                      <Code2 size={14} aria-hidden />
                    </figcaption>
                    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장 */}
                    <pre tabIndex={0} role="region" aria-label={ko ? "웹훅 계약 JSON" : "Webhook contract JSON"} className="overflow-x-auto p-4 text-xs leading-6 text-fg-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <code>{JSON.stringify(manifest.webhook, null, 2)}</code>
                    </pre>
                  </figure>
                </details>
              </section>
              <section className="rounded-2xl border border-line bg-card p-5">
                <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
                  <Braces size={18} aria-hidden /> {ko ? "이벤트" : "Events"}
                </h2>
                <TokenList values={filteredContract.events} emptyLabel={ko ? "일치하는 이벤트 없음" : "No matching events"} />
              </section>
              <section className="rounded-2xl border border-line bg-card p-5">
                <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
                  <Braces size={18} aria-hidden /> {ko ? "액션" : "Actions"}
                </h2>
                <TokenList values={filteredContract.actions} emptyLabel={ko ? "일치하는 액션 없음" : "No matching actions"} />
              </section>
            </div>

            <section className="mt-5 rounded-2xl border border-line bg-panel/50 p-5">
              <h2 className="font-bold text-fg">{ko ? "기본 안전 규칙" : "Default safety rules"}</h2>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filteredContract.safety.map(([key, value]) => (
                  <div key={key} className="rounded-xl border border-line bg-card p-3">
                    <dt className="break-all text-xs text-fg-3">{key}</dt>
                    <dd className={`mt-1 font-bold ${value ? "text-good" : "text-fg"}`}>
                      {value ? (ko ? "적용됨 (예)" : "Enabled (Yes)") : (ko ? "비활성 (아니오)" : "Disabled (No)")}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        ) : null}
        <DeveloperAccessPlanSection />
      </div>
    </IntegrationPage>
  );
}
