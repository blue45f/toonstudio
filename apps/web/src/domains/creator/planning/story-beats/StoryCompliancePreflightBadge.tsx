/**
 * 웹툰·애니매틱 출고용 예상 연령 등급(전체/12세/15세/19세 주의) &
 * ITU-R BT.1702 광과민성 연속 점멸 안전 프리플라이트 배지 · 1클릭 자동 완화 ·
 * 글로벌 동시 연재(EN/JA/ES) 식자 팽창률 여유고 확보 & OASIS XLIFF 1.2(`.xlf`) 로컬라이제이션 출고 ·
 * C2PA / ISO 19566-5 JUMBF 이진 머클 창작 출처 증명서(`.jumbf`) ·
 * ISO 32000-1 PDF 1.4 스토리보드 피칭 북(`.pdf`) & ACBF 1.1/OPDS 2.0 디지털 코믹북(`.cbz`) 출고 컨트롤.
 */
import { AlertTriangle, BookOpen, Eye, FileText, Fingerprint, Globe2, Languages, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpisodeAuthorshipDisclosure,
  compileEpisodeC2paJumbfManifestBytes,
  triggerStoryJumbfDownload,
} from "./story-c2pa-jumbf-manifest-packager";
import {
  buildEpisodeComicBookCbzBytes,
  triggerStoryCbzDownload,
} from "./story-cbz-and-opds-catalog-exporter";
import {
  auditEpisodeColorblindAccessibility,
  daltonizeConfusableCharacterSwatches,
  exportCvdDichromacyProofSheetSvg,
} from "./story-colorblind-cvd-accessibility-auditor";
import {
  auditPublicPreviewSpoilerLeaks,
  exportPublicPreviewSpoilerAuditJson,
  shieldPublicPreviewSpoilerLeaks,
} from "./story-compliance-platform-badge-spoiler-auditor";
import {
  auditEpisodeIpChainOfTitle,
  exportEpisodeIpClearanceLedgerJson,
  stampFirstPartyIpChainOfTitle,
} from "./story-copyright-ip-bible-clearance-ledger";
import {
  auditGlobalSimulpubLocalization,
  compileGlobalSimulpubXliff12,
  prepareEpisodeGlobalSimulpubHeadroom,
} from "./story-global-localization-xliff-exporter";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  buildEpisodeStoryboardPdf14Bytes,
  triggerStoryPdfDownload,
} from "./story-pdf14-storyboard-exporter";
import {
  auditEpisodePlatformCompliance,
  sanitizeEpisodeBroadcastCompliance,
} from "./story-platform-compliance-auditor";
import {
  auditEpisodeBalloonApcaContrast,
  enforceBalloonWcagApcaContrast,
  exportBalloonApcaContrastJson,
} from "./story-wcag-apca-balloon-contrast-auditor";

export interface StoryCompliancePreflightBadgeProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCompliancePreflightBadge({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryCompliancePreflightBadgeProps) {
  const audit = useMemo(() => auditEpisodePlatformCompliance(storyDoc), [storyDoc]);
  const disclosure = useMemo(() => auditEpisodeAuthorshipDisclosure(storyDoc), [storyDoc]);
  const simulpub = useMemo(() => auditGlobalSimulpubLocalization(storyDoc), [storyDoc]);
  const cvd = useMemo(() => auditEpisodeColorblindAccessibility(storyDoc), [storyDoc]);
  const ipClearance = useMemo(() => auditEpisodeIpChainOfTitle(storyDoc), [storyDoc]);
  const apcaAudit = useMemo(() => auditEpisodeBalloonApcaContrast(storyDoc), [storyDoc]);
  const spoilerAudit = useMemo(() => auditPublicPreviewSpoilerLeaks(storyDoc), [storyDoc]);

  const hasSanitizableIssue =
    !audit.photosensitiveSafe ||
    audit.findings.some((f) => f.category === "trademark-quote");

  const safeBaseName = (storyDoc.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleSanitize = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => sanitizeEpisodeBroadcastCompliance(prev).nextDocument,
      "연속 플래시 광과민성 위험과 노출된 실존 상표 표기를 플랫폼 심의 안전 기준으로 완화했어요.",
    );
  };

  const handlePrepareSimulpubHeadroom = () => {
    if (disabled || simulpub.isSimulpubReady) return;
    onUpdateDocument(
      (prev) => prepareEpisodeGlobalSimulpubHeadroom(prev).nextDocument,
      "대사 원문은 그대로 보존한 채 영문·스페인어 1.78배 식자 팽창 시 넘침 위험이 있던 컷의 여백 비중을 확장했어요.",
    );
  };

  const handleExportSimulpubXliff = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const compiled = compileGlobalSimulpubXliff12(storyDoc);
    triggerStoryTextDownload(
      `${safeBaseName}-simulpub-ko-en-ja.xlf`,
      compiled.xliffXml,
      "application/xliff+xml;charset=utf-8",
    );
  };

  const handleExportC2paJumbf = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const compiled = compileEpisodeC2paJumbfManifestBytes(storyDoc);
    triggerStoryJumbfDownload(`${safeBaseName}-provenance.c2pa.jumbf`, compiled.jumbfBytes);
  };

  const handleExportStoryboardPdf = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const pdfBytes = buildEpisodeStoryboardPdf14Bytes(storyDoc);
    triggerStoryPdfDownload(`${safeBaseName}-storyboard-pitch.pdf`, pdfBytes);
  };

  const handleExportComicCbz = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const cbz = buildEpisodeComicBookCbzBytes(storyDoc);
    triggerStoryCbzDownload(`${safeBaseName}-digital-comic.cbz`, cbz.cbzBytes);
  };

  return (
    <div
      data-testid="story-compliance-preflight-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-testid="story-compliance-rating-badge"
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
            audit.predictedRating === "age-19-review" || !audit.photosensitiveSafe
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          {audit.photosensitiveSafe ? (
            <ShieldAlert className="size-3.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          )}
          <span>{audit.ratingLabelKo}</span>
        </span>
        <span
          data-testid="story-c2pa-authorship-badge"
          className="rounded border border-accent/40 bg-accent-soft px-2 py-0.5 font-semibold text-accent tabular-nums"
        >
          {disclosure.badgeLabelKo}
        </span>
        <span
          data-testid="story-simulpub-readiness-badge"
          className={`rounded border px-2 py-0.5 font-semibold tabular-nums ${
            simulpub.isSimulpubReady
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          글로벌 식자 {simulpub.readinessScore}점{simulpub.overflowCutNumbers.length > 0 ? ` (넘침 ${simulpub.overflowCutNumbers.length}컷)` : ""}
        </span>
        <span
          data-testid="story-cvd-accessibility-badge"
          className={`rounded border px-2 py-0.5 font-semibold tabular-nums ${
            cvd.isCvdAccessible
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {cvd.isCvdAccessible
            ? `색각 배리어프리 ${cvd.cvdAccessibilityScore}점`
            : `색약 혼동 ${cvd.confusablePairs.length}쌍`}
        </span>
        <span
          data-testid="story-ip-clearance-badge"
          className={`rounded border px-2 py-0.5 font-semibold tabular-nums ${
            ipClearance.isAllOsMuCleared
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {ipClearance.summaryKo}
        </span>
        <span
          data-testid="story-apca-contrast-badge"
          className={`rounded border px-2 py-0.5 font-semibold tabular-nums ${
            apcaAudit.isWcagApcaClean
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {apcaAudit.summaryKo}
        </span>
        <span
          data-testid="story-spoiler-shield-badge"
          className={`rounded border px-2 py-0.5 font-semibold tabular-nums ${
            spoilerAudit.isSpoilerFree
              ? "border-good/45 bg-good/10 text-good"
              : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {spoilerAudit.summaryKo}
        </span>
        <span className="text-fg-2 tabular-nums">{audit.summaryKo}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {hasSanitizableIssue ? (
          <button
            type="button"
            data-testid="story-compliance-sanitize-btn"
            disabled={disabled}
            onClick={handleSanitize}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>점멸·상표 심의 안전 자동 완화</span>
          </button>
        ) : null}

        {!simulpub.isSimulpubReady ? (
          <button
            type="button"
            data-testid="story-prepare-simulpub-headroom-btn"
            disabled={disabled}
            onClick={handlePrepareSimulpubHeadroom}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Languages className="size-3.5" aria-hidden="true" />
            <span>글로벌 식자 여백 확장</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-simulpub-xliff-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportSimulpubXliff}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Globe2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>다국어 XLIFF(.xlf)</span>
        </button>

        <button
          type="button"
          data-testid="story-export-c2pa-jumbf-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportC2paJumbf}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Fingerprint className="size-3.5 text-accent" aria-hidden="true" />
          <span>C2PA 출처 증명(.jumbf)</span>
        </button>

        <button
          type="button"
          data-testid="story-export-acbf-opds-cbz-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportComicCbz}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BookOpen className="size-3.5 text-accent" aria-hidden="true" />
          <span>디지털 코믹북(.cbz)</span>
        </button>

        {!cvd.isCvdAccessible ? (
          <button
            type="button"
            data-testid="story-daltonize-cvd-palette-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => daltonizeConfusableCharacterSwatches(prev).nextDocument,
                "적·녹·청색맹 독자도 모든 등장인물을 뚜렷이 구별할 수 있도록 명도 계단과 안전 색상각으로 분리했어요.",
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>색각 안전 명도·색상 분리</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-cvd-proof-svg-btn"
          disabled={disabled || storyDoc.assets.length === 0}
          onClick={() => {
            if (disabled || storyDoc.assets.length === 0) return;
            triggerStoryTextDownload(
              `${safeBaseName}-cvd-dichromacy-proof.cvd.svg`,
              exportCvdDichromacyProofSheetSvg(storyDoc),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>색각 시뮬레이션(.cvd.svg)</span>
        </button>

        {!ipClearance.isAllOsMuCleared ? (
          <button
            type="button"
            data-testid="story-stamp-ip-clearance-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => stampFirstPartyIpChainOfTitle(prev).nextDocument,
                "오리지널 에셋 외형·재질 명세와 스튜디오 자체 작화 귀속 서명을 일괄 보강해 OSMU 5대 판권 원장을 정합했어요.",
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Fingerprint className="size-3.5" aria-hidden="true" />
            <span>OSMU 판권 귀속 보강 ({ipClearance.pendingItemIds.length}건)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-ip-clearance-json-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeBaseName}-osmu-chain-of-title.ip-clearance.json`,
              exportEpisodeIpClearanceLedgerJson(storyDoc),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Fingerprint className="size-3.5 text-accent" aria-hidden="true" />
          <span>2차 판권 원장(.json)</span>
        </button>
        {!apcaAudit.isWcagApcaClean ? (
          <button
            type="button"
            data-testid="story-enforce-apca-contrast-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => enforceBalloonWcagApcaContrast(prev).nextDocument,
                `말풍선 바탕·자막 명도 대비가 부족하던 ${apcaAudit.findings.length}컷을 APCA·WCAG AA 가독 기준으로 보강했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>식자 명도 대비 보강 ({apcaAudit.findings.length}컷)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-apca-contrast-json-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeBaseName}-balloon-apca.apca-contrast.json`,
              exportBalloonApcaContrastJson(storyDoc),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Eye className="size-3.5 text-accent" aria-hidden="true" />
          <span>식자 대비 원장(.json)</span>
        </button>
        {!spoilerAudit.isSpoilerFree ? (
          <button
            type="button"
            data-testid="story-apply-spoiler-shield-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => shieldPublicPreviewSpoilerLeaks(prev).nextDocument,
                `대사 원문은 그대로 보존하고 공개 미리보기에 노출된 결말 스포일러 ${spoilerAudit.findings.length}건을 안전 티저로 가렸어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>미리보기 스포일러 가림 ({spoilerAudit.findings.length}건)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-spoiler-audit-json-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeBaseName}-preview-spoiler.spoiler-audit.json`,
              exportPublicPreviewSpoilerAuditJson(storyDoc),
              "application/json;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <ShieldAlert className="size-3.5 text-accent" aria-hidden="true" />
          <span>스포일러 점검(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-storyboard-pdf14-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportStoryboardPdf}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>스토리보드 연출 북(.pdf)</span>
        </button>
      </div>
    </div>
  );
}
