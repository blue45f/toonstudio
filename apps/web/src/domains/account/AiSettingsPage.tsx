import { Check, FileSpreadsheet, Link2 } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { UnifiedAiSettings } from "@/shared/ai/UnifiedAiSettings";
import { AssistConnectionCard } from "@/shared/ai/assist/AssistConnectionCard";
import { LoadingState } from "@/shared/components/LoadingState";
import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./ai-settings-page.css";

export type AiSettingsSectionId = "unified" | "assist";

export interface AiSettingsChecklistCsvInput {
  exportedAt: string;
  entrySource: string;
  returnHref: string;
  activeSection: AiSettingsSectionId;
}

export function escapeAiSettingsCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildAiSettingsChecklistCsv(input: AiSettingsChecklistCsvInput): string {
  const rows: string[][] = [
    ["category", "key", "value", "note"],
    ["meta", "exportedAt", input.exportedAt, "ISO-8601"],
    ["context", "entrySource", input.entrySource || "default", "URL source parameter"],
    ["context", "returnHref", input.returnHref, "Back navigation target"],
    ["context", "activeSection", input.activeSection, "Selected section"],
    ["checklist", "freeTierProvider", "enabled-by-default", "Automatic free AI connection"],
    ["checklist", "byokKeys", "browser-or-account-vault", "Per-provider API key storage"],
    ["checklist", "assistBridge", "optional-local-bridge", "External assistant connection"],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeAiSettingsCsvCell).join(",")).join("\r\n")}`;
}

function parseAiSection(raw: string | null): AiSettingsSectionId {
  return raw === "assist" ? "assist" : "unified";
}

export function AiSettingsPage() {
  const t = useBilingual("AiSettingsPage");
  useDocumentTitle(t("AI 설정 · ToonStudio", "AI settings · ToonStudio"));
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const source = searchParams.get("source");
  const activeSection = parseAiSection(searchParams.get("section"));
  const [copiedLink, setCopiedLink] = useState(false);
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
      setSearchParams(next, { replace: true });
      const targetId = section === "assist" ? "ai-assist-section" : "ai-unified-section";
      document.getElementById(targetId)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    },
    [searchParams, setSearchParams],
  );

  const handleCopyLink = useCallback(() => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    void navigator.clipboard?.writeText?.(shareUrl);
    setCopiedLink(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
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
        className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2.5"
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
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="ai-settings-jump-unified"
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
        </div>
      </div>
      <p className="mb-3 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {t(
          "자동 무료 AI와 내 API 키, 기능별 사용 순서를 한곳에서 연결하고 관리해요.",
          "Connect and manage automatic free AI, your API keys, and per-feature usage order in one place.",
        )}
      </p>
      <Suspense
        fallback={
          <LoadingState
            variant="cards"
            cardCount={6}
            label={t("AI 설정을 불러오는 중", "Loading AI settings")}
          />
        }
      >
        <div id="ai-unified-section" className="scroll-mt-20">
          <UnifiedAiSettings />
        </div>
        <div id="ai-assist-section" className="scroll-mt-20">
          <AssistConnectionCard />
        </div>
      </Suspense>
    </Container>
  );
}
