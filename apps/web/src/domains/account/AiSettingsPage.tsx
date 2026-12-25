import { ArrowLeft, Bot, Check, Coins, FileSpreadsheet, Headphones, KeyRound, Link2, Play, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { UnifiedAiSettings } from "@/shared/ai/UnifiedAiSettings";
import { useUnifiedAiSettingsViews } from "@/shared/ai/UnifiedAiSettingsViews";
import { AssistConnectionCard } from "@/shared/ai/assist/AssistConnectionCard";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./ai-settings-page.css";
import { AI_SETTINGS_SECTIONS, type AiSettingsSectionId, buildAiSettingsChecklistCsv } from "./ai-settings-checklist-csv";

const AI_SETTINGS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["ai-settings"];
const AI_GUARDRAIL_ART = ATELIER_ECOSYSTEM_SHOWCASE_8.find(
  (item) => item.id === "ecosystem-ai-guardrail",
);
const AI_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (item) => item.id === "guide-automation-developer-api",
);
const AUDIO_TOGGLE_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

function parseAiSection(raw: string | null): AiSettingsSectionId {
  return AI_SETTINGS_SECTIONS.find((section) => section === raw) ?? "unified";
}

export function AiSettingsPage() {
  const t = useBilingual("AiSettingsPage");
  useDocumentTitle(t("AI 설정 · ToonStudio", "AI settings · ToonStudio"));
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const source = searchParams.get("source");
  const activeSection = parseAiSection(searchParams.get("section"));
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [audioOpen, setAudioOpen] = useState(false);
  const isKo = t("ko", "en") !== "en";
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  const backHref = source === "inference"
    ? "/studio/ai-runtime"
    : source === "studio"
      ? "/studio"
      : "/settings";
  const backLabel = source === "inference"
    ? t("영상·3D 만들기", "Video and 3D")
    : source === "studio"
      ? t("스튜디오", "Studio")
      : t("설정", "Settings");

  const showSection = useCallback(
    (section: AiSettingsSectionId) => {
      const next = new URLSearchParams(searchParams);
      if (section === "unified") next.delete("section");
      else next.set("section", section);
      setSearchParams(next, { replace: true, preventScrollReset: true });
    },
    [searchParams, setSearchParams],
  );
  const viewItems = useUnifiedAiSettingsViews();
  const activeView = activeSection === "unified" || activeSection === "assist" ? "home" : activeSection;

  const handleCopyLink = useCallback(async () => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(shareUrl);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    } finally {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 4500);
    }
  }, [location.hash, location.pathname, location.search]);

  const handleExportCsv = useCallback(() => {
    const nowIso = new Date().toISOString();
    const csv = buildAiSettingsChecklistCsv({
      exportedAt: nowIso,
      entrySource: source ?? "default",
      returnHref: backHref,
      activeSection,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-ai-settings-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [activeSection, backHref, source]);

  return (
    <Container size="wide" className="ai-settings-page py-2 sm:py-3">
      <SceneHead
        scene="keysmith"
        size="strip"
        title={t("AI 설정", "AI settings")}
        corner={
          <SceneSwitch
            label={t("AI 설정 화면", "AI settings screens")}
            items={[
              ...viewItems.map((item) => {
                const section: AiSettingsSectionId = item.id === "home" ? "unified" : item.id;
                return { ...item, active: activeSection === section, onSelect: () => showSection(section) };
              }),
              { id: "assist", label: t("어시스턴트 연결", "Assistant connection"), icon: Bot, active: activeSection === "assist", onSelect: () => showSection("assist") },
            ]}
          />
        }
        {...(activeSection === "unified" ? { action: { label: t("내 키 넣기", "Add my key"), icon: KeyRound, onSelect: () => showSection("keys") } } : {})}
        more={[
          { id: "back", label: backLabel, icon: ArrowLeft, to: backHref },
          { id: "pricing", label: t("구독과 요금 안내", "Subscriptions and pricing"), icon: Coins, to: "/settings/integrations?view=guide" },
          { id: "copy", label: t("화면 주소 복사", "Copy view link"), icon: Link2, onSelect: () => void handleCopyLink() },
          { id: "csv", label: t("연결 점검표 CSV", "Checklist CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv },
        ]}
      />
      {copyState === "idle" ? null : (
        <p role="status" className="my-2 flex items-center gap-1.5 text-sm font-semibold text-fg-2 [word-break:keep-all]">
          {copyState === "copied" ? <Check size={16} className="text-good" aria-hidden="true" /> : null}
          {copyState === "copied"
            ? t("주소 복사됨", "Link copied")
            : t("주소를 복사할 수 없어요. 브라우저 주소창에서 복사해 주세요.", "Copy failed. Copy the link from your address bar.")}
        </p>
      )}
      <div className="empty:hidden">
        <AtelierPageVisualHero
          testId="ai-settings-atelier-visual-hero"
          imageSrc={AI_SETTINGS_HERO.src}
          imageAlt={t(AI_SETTINGS_HERO.altKo, AI_SETTINGS_HERO.altEn)}
          eyebrow={t(AI_SETTINGS_HERO.eyebrowKo, AI_SETTINGS_HERO.eyebrowEn)}
          title={t(AI_SETTINGS_HERO.titleKo, AI_SETTINGS_HERO.titleEn)}
          subtitle={t(AI_SETTINGS_HERO.subtitleKo, AI_SETTINGS_HERO.subtitleEn)}
          chips={AI_SETTINGS_HERO.chips.map((chip, index) => ({
            label: t(chip.labelKo, chip.labelEn),
            value: index === 0 ? t("무료 기본 우선", chip.valueEn) : t(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={t("요금 경계 · 가드레일 미리보기 · 오디오 가이드", "Billing boundary, guardrail preview & audio guide")}
          disclosureCount={3}
        >
          <p className="m-0 [word-break:keep-all]">
            {t("웹 구독과 API 사용료는 별도로 청구될 수 있어요.", "API usage may be billed separately from a web subscription.")}
          </p>
          {AI_GUARDRAIL_ART ? (
            <div className="grid items-center gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
              <div className="overflow-hidden rounded-lg border border-line bg-panel">
                <img
                  src={AI_GUARDRAIL_ART.src}
                  alt={t(AI_GUARDRAIL_ART.titleKo, AI_GUARDRAIL_ART.titleEn)}
                  width={AI_GUARDRAIL_ART.width}
                  height={AI_GUARDRAIL_ART.height}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
              <div className="grid gap-1">
                <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">
                  {t(AI_GUARDRAIL_ART.tagKo, AI_GUARDRAIL_ART.tagEn)}
                </span>
                <strong className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {t(AI_GUARDRAIL_ART.titleKo, AI_GUARDRAIL_ART.titleEn)}
                </strong>
              </div>
            </div>
          ) : null}
          {AI_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-fg [word-break:keep-all]">
                  {t(AI_AUDIO_GUIDE.titleKo, AI_AUDIO_GUIDE.titleEn)}
                </span>
                <button
                  type="button"
                  data-testid="ai-settings-guide-audio-toggle"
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
                  <span>{audioOpen ? t("오디오 닫기", "Close audio") : t("오디오 가이드 듣기", "Listen to audio guide")}</span>
                </button>
              </div>
              {audioOpen ? (
                <audio
                  data-testid="ai-settings-guide-audio-player"
                  controls
                  preload="none"
                  src={AI_AUDIO_GUIDE.src}
                  aria-label={t(AI_AUDIO_GUIDE.titleKo, AI_AUDIO_GUIDE.titleEn)}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={AI_AUDIO_GUIDE.captionsSrc}
                    srcLang={isKo ? "ko" : "en"}
                    label={t("오디오 가이드 자막", "Audio guide captions")}
                    default
                  />
                </audio>
              ) : null}
            </div>
          ) : null}
        </AtelierPageVisualHero>
      </div>
      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="ai-settings-telemetry-hud"
        audioButtonTestId="ai-settings-audio-btn"
        locale={t("ko", "en") === "en" ? "en" : "ko"}
        className="mb-3"
        title={t("AI 설정 구역 현황", "AI configuration focus")}
        summaryBadge={activeSection === "assist" ? t("어시스턴트", "Assistant") : t("모델·키", "Models & keys")}
        segments={[
          { id: "unified", label: t("모델·키 구역", "Models & keys"), value: activeSection === "assist" ? 0 : 1, tone: "good" },
          { id: "assist", label: t("어시스턴트 구역", "Assistant bridge"), value: activeSection === "assist" ? 1 : 0, tone: "accent" },
          { id: "return", label: t("복귀 연결", "Return target"), value: 1, tone: "cool" },
        ]}
      />
      </PageExtra>
      <Suspense
        fallback={
          <LoadingState
            variant="cards"
            cardCount={6}
            label={t("AI 설정을 불러오는 중", "Loading AI settings")}
          />
        }
      >
        <section id="ai-unified-section" className="mt-6" hidden={activeSection === "assist"}
          aria-label={t("모델과 API 키 관리", "Manage models and API keys")}>
          <UnifiedAiSettings view={activeView} onViewChange={(view) => showSection(view === "home" ? "unified" : view)} />
        </section>
        <section id="ai-assist-section" hidden={activeSection !== "assist"}
          aria-label={t("어시스턴트 연결 관리", "Manage assistant connection")}>
          <AssistConnectionCard />
        </section>
      </Suspense>
    </Container>
  );
}
