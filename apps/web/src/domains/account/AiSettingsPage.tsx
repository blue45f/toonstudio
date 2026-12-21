import { ArrowUpRight, Check, FileSpreadsheet, Link2 } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { UnifiedAiSettings } from "@/shared/ai/UnifiedAiSettings";
import { AssistConnectionCard } from "@/shared/ai/assist/AssistConnectionCard";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./ai-settings-page.css";
import "./account-workspace.css";
import { type AiSettingsSectionId, buildAiSettingsChecklistCsv } from "./ai-settings-checklist-csv";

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
  const copiedLink = copyState === "copied";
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
          <p>{t("웹 구독과 API 사용료는 별도로 청구될 수 있어요.", "API usage may be billed separately from a web subscription.")}</p>
        </div>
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
