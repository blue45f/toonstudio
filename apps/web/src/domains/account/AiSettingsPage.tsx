import { ArrowUpRight, Check, FileSpreadsheet, Headphones, Link2, Play, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { UnifiedAiSettings } from "@/shared/ai/UnifiedAiSettings";
import { AssistConnectionCard } from "@/shared/ai/assist/AssistConnectionCard";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./ai-settings-page.css";
import "./account-workspace.css";
import { type AiSettingsSectionId, buildAiSettingsChecklistCsv } from "./ai-settings-checklist-csv";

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
  return raw === "assist" ? "assist" : "unified";
}

function focusAiSection(section: AiSettingsSectionId) {
  const target = document.getElementById(`ai-${section}-section`);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView?.({ block: "start" });
}

// Run after the controls actually mount, including direct links opened during Suspense.
function AiSettingsSections({ section }: { section: AiSettingsSectionId }) {
  const t = useBilingual("AiSettingsPage");
  const previous = useRef<AiSettingsSectionId>("unified");
  useEffect(() => {
    if (section !== previous.current) focusAiSection(section);
    previous.current = section;
  }, [section]);

  return (
    <>
      <section id="ai-unified-section" className="scroll-mt-20" tabIndex={-1}
        aria-label={t("모델과 API 키 관리", "Manage models and API keys")}>
        <UnifiedAiSettings />
      </section>
      <section id="ai-assist-section" className="scroll-mt-20" tabIndex={-1}
        aria-label={t("어시스턴트 연결 관리", "Manage assistant connection")}>
        <AssistConnectionCard />
      </section>
    </>
  );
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
  const copiedLink = copyState === "copied";
  const isKo = t("ko", "en") !== "en";
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);

  const backHref = source === "inference"
    ? "/studio/ai-runtime"
    : source === "studio"
      ? "/studio"
      : "/settings";
  const backLabel = source === "inference"
    ? t("AI 런타임", "AI runtime")
    : source === "studio"
      ? "ToonStudio"
      : t("설정", "Settings");

  const jumpToSection = useCallback(
    (section: AiSettingsSectionId) => {
      const next = new URLSearchParams(searchParams);
      if (section === "unified") next.delete("section");
      else next.set("section", section);
      if (section === activeSection) focusAiSection(section);
      setSearchParams(next, { replace: true, preventScrollReset: true });
    },
    [activeSection, searchParams, setSearchParams],
  );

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
      <div
        data-own-control-size=""
        className="account-ai-heading mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={backHref}
            className="inline-flex min-h-11 min-w-11 items-center rounded-lg px-2 text-sm font-semibold text-accent transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            ← {backLabel}
          </Link>
          <h1 className="text-lg font-bold tracking-tight text-fg sm:text-xl [word-break:keep-all]">
            {t("AI 설정", "AI settings")}
          </h1>
        </div>
        <div className="account-ai-tools flex flex-wrap items-center gap-1.5" role="group"
          aria-label={t("AI 설정 바로가기", "AI settings shortcuts")}>
          <button
            type="button"
            data-testid="ai-settings-jump-unified"
            aria-controls="ai-unified-section"
            aria-pressed={activeSection === "unified"}
            onClick={() => jumpToSection("unified")}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors [word-break:keep-all] ${
              activeSection === "unified"
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            {t("모델·API 키", "Models & API keys")}
          </button>
          <button
            type="button"
            data-testid="ai-settings-jump-assist"
            aria-controls="ai-assist-section"
            aria-pressed={activeSection === "assist"}
            onClick={() => jumpToSection("assist")}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition-colors [word-break:keep-all] ${
              activeSection === "assist"
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            {t("어시스턴트 연결", "Assistant bridge")}
          </button>
          <button
            type="button"
            data-testid="ai-settings-copy-link"
            aria-live="polite"
            onClick={handleCopyLink}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]"
          >
            {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copiedLink ? t("주소 복사됨", "Link copied") : t("화면 주소 복사", "Copy view link")}
          </button>
          <button
            type="button"
            data-testid="ai-settings-export-csv"
            onClick={handleExportCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            {t("연결 점검표 CSV", "Checklist CSV")}
          </button>
          {copyState === "failed" && (
            <p role="status" className="account-copy-error">
              {t("주소를 복사할 수 없어요. 브라우저 주소창에서 복사해 주세요.", "Copy failed. Copy the link from your address bar.")}
            </p>
          )}
        </div>
      </div>
      <div className="account-ai-intro">
        <p>
          {t(
            "자동 무료 AI와 내 API 키, 기능별 사용 순서를 한곳에서 연결하고 관리해요.",
            "Connect and manage automatic free AI, your API keys, and per-feature usage order in one place.",
          )}
        </p>
        <div>
          <Link to="/settings/integrations?view=guide">
            {t("웹 구독과 API 요금 안내", "Web subscriptions and API pricing")}
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        </div>
      </div>
      <div className="mb-3">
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
          <p className="m-0">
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
                <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {t(AI_GUARDRAIL_ART.tagKo, AI_GUARDRAIL_ART.tagEn)}
                </span>
                <strong className="text-xs font-semibold text-fg">
                  {t(AI_GUARDRAIL_ART.titleKo, AI_GUARDRAIL_ART.titleEn)}
                </strong>
              </div>
            </div>
          ) : null}
          {AI_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-fg">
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
      <SurfaceTelemetryAudioHud
        testId="ai-settings-telemetry-hud"
        audioButtonTestId="ai-settings-audio-btn"
        locale={t("ko", "en") === "en" ? "en" : "ko"}
        className="mb-3"
        title={t("AI 설정 구역 현황", "AI configuration focus")}
        summaryBadge={activeSection === "assist" ? t("어시스턴트", "Assistant") : t("모델·키", "Models & keys")}
        segments={[
          { id: "unified", label: t("모델·키 구역", "Models & keys"), value: activeSection === "unified" ? 1 : 0, tone: "good" },
          { id: "assist", label: t("어시스턴트 구역", "Assistant bridge"), value: activeSection === "assist" ? 1 : 0, tone: "accent" },
          { id: "return", label: t("복귀 연결", "Return target"), value: 1, tone: "cool" },
        ]}
      />
      <Suspense
        fallback={
          <LoadingState
            variant="cards"
            cardCount={6}
            label={t("AI 설정을 불러오는 중", "Loading AI settings")}
          />
        }
      >
        <AiSettingsSections section={activeSection} />
      </Suspense>
    </Container>
  );
}
