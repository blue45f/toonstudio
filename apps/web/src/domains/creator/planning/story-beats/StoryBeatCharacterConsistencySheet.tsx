/**
 * 캐릭터 일관성 바이블 시트 · 드리프트 자동 감지 · 원클릭 동기화 ·
 * 3각도 턴어라운드 & 4표정 모델 시트 잠금 · 참조 PNG 3색 추출 & 황금각 보색 분리 ·
 * Adobe Swatch Exchange(`.ase`) 바이너리 팔레트 & 등신대 신장 비교표(`.svg`) 출고 패널.
 */
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Palette,
  RefreshCw,
  Ruler,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { StoryCharacterBibleCardItem } from "./StoryCharacterBibleCardItem";
import { StorySheetImageExport } from "./StorySheetImageExport";
import {
  PLOTR_EXPRESSION_LOCK_META,
  syncCharacterConsistencyAcrossCuts,
  updateCharacterBibleOnAsset,
  type PlotrCharacterConsistencyAudit,
} from "./story-beat-character-sheet-model";
import type {
  PlotrCharacterPalette,
  PlotrDocumentState,
  PlotrExpressionLockId,
} from "./story-beat-types";
import { buildVisualContiSummaryText } from "./story-beat-visual-canvas-export";
import {
  buildCastHeightProportionLineupSvg,
  encodeCastPaletteAdobeAseBytes,
  triggerStoryAseDownload,
} from "./story-character-ase-and-proportion";
import {
  lockCharacterTurnaroundOnAsset,
  renderCharacterTurnaroundSheetPng,
  type RenderedCharacterTurnaroundSheet,
} from "./story-character-turnaround-sheet";
import {
  auditCharacterWardrobeAndPropContinuity,
  exportCastWardrobeContinuityMatrixSvg,
  lockWardrobeAndPropContinuityAcrossCuts,
} from "./story-character-wardrobe-continuity-matrix";
import {
  auditCastCvdAccessibility,
  harmonizeCastPaletteForColorBlindness,
} from "./story-cvd-accessibility-proofer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditCastColorSeparation,
  extractCharacterPaletteFromPngDataUrl,
  harmonizeCastColorSeparation,
} from "./story-oklch-palette-harmony";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface PlotrCharacterConsistencySheetProps {
  readonly document: PlotrDocumentState;
  readonly audit: PlotrCharacterConsistencyAudit;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrCharacterConsistencySheet({
  document,
  audit,
  onUpdateDocument,
}: PlotrCharacterConsistencySheetProps) {
  const [sheetNoticeKo, setSheetNoticeKo] = useState<string | null>(null);
  const safeBaseName = (document.title.trim() || "cast-bible").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");

  const handleSyncAllCuts = () => {
    const synced = syncCharacterConsistencyAcrossCuts(document);
    const notice =
      synced.fixedIssueCount > 0 ||
      synced.addedCharacterCount > 0 ||
      synced.linkedCutCount > 0
        ? `전 컷 일관성을 동기화했어요 (불일치 ${synced.fixedIssueCount}건 해소 · 참조 연결 ${synced.linkedCutCount}컷 · 일관성 ${synced.auditAfter.consistencyScore}%).`
        : "모든 컷의 인물 이름과 참조가 이미 100% 일치해요.";
    onUpdateDocument(() => synced.nextDocument, notice);
    setSheetNoticeKo(notice);
  };

  const handleCopyContiSummary = async () => {
    const summary = buildVisualContiSummaryText(document, audit);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setSheetNoticeKo("비주얼 콘티 & 캐릭터 바이블 요약을 클립보드에 복사했어요.");
        return;
      }
    } catch {
      // 클립보드 권한이 제한된 환경에서도 실패 없이 안내한다.
    }
    setSheetNoticeKo(
      `콘티 요약 ${summary.split("\n").length}줄을 준비했어요. 브라우저 클립보드 권한을 허용하면 바로 복사돼요.`,
    );
  };

  const handleSelectPalette = (assetId: string, palette: PlotrCharacterPalette) => {
    onUpdateDocument(
      (prev) => ({
        ...prev,
        assets: updateCharacterBibleOnAsset(prev.assets, assetId, { palette }),
      }),
      resolveJosa(`인물 대표 3색 팔레트를 '${palette.presetLabelKo}'(으)로 잠갔어요.`),
    );
  };

  const handleSelectExpression = (assetId: string, expressionLock: PlotrExpressionLockId) => {
    const label = PLOTR_EXPRESSION_LOCK_META[expressionLock].labelKo;
    onUpdateDocument(
      (prev) => ({
        ...prev,
        assets: updateCharacterBibleOnAsset(prev.assets, assetId, { expressionLock }),
      }),
      `표정 락을 '${label}' 상태로 전환해 비주얼 컷에 반영했어요.`,
    );
  };

  const handleLockTurnaroundSheet = (assetId: string): RenderedCharacterTurnaroundSheet | null => {
    const profile = audit.profiles.find((p) => p.assetId === assetId);
    if (!profile) return null;
    const preview = renderCharacterTurnaroundSheetPng(profile);
    const notice = `'${profile.name}'의 3각도 턴어라운드·4표정 모델 시트 PNG를 생성해 일관성 참조 이미지로 잠갔어요.`;
    onUpdateDocument((prev) => lockCharacterTurnaroundOnAsset(prev, assetId).nextDocument, notice);
    setSheetNoticeKo(notice);
    return preview;
  };

  const hasIssues = audit.issues.length > 0;
  const assetById = new Map(document.assets.map((a) => [a.id, a]));
  const castColorReport = auditCastColorSeparation(document.assets);
  const cvdReport = auditCastCvdAccessibility(document.assets);
  const wardrobeReport = auditCharacterWardrobeAndPropContinuity(document);

  const handleLockWardrobeContinuity = () => {
    const res = lockWardrobeAndPropContinuityAcrossCuts(document);
    const notice =
      res.lockedCutCount > 0
        ? `전 컷 의상·회상 복식·소품 휴대 연속성을 잠갔어요 (보정 ${res.lockedCutCount}컷 · 소품 참조 복원 ${res.restoredPropRefCount}건 · 연속성 ${res.afterReport.continuityScore}%).`
        : "모든 컷의 의상 상태와 소품 휴대가 이미 100% 연속성을 유지하고 있어요.";
    if (res.lockedCutCount > 0) onUpdateDocument(() => res.nextDocument, notice);
    setSheetNoticeKo(notice);
  };

  const handleExportWardrobeMatrixSvg = () => {
    const svg = exportCastWardrobeContinuityMatrixSvg(document.title, wardrobeReport);
    if (triggerStoryTextDownload(`${safeBaseName}-wardrobe-continuity.svg`, svg, "image/svg+xml;charset=utf-8")) {
      setSheetNoticeKo("등장인물 × 컷 의상·소품 연속성 매트릭스 차트(.svg)를 내려받았어요.");
    }
  };

  const handleExtractPaletteFromImage = (assetId: string) => {
    const asset = assetById.get(assetId);
    const extracted = extractCharacterPaletteFromPngDataUrl(
      asset?.referenceImageDataUrl,
      asset?.name ?? "인물",
    );
    if (!extracted) {
      setSheetNoticeKo("유효한 참조 PNG 이미지를 먼저 연결하거나 턴어라운드 시트를 잠가 주세요.");
      return;
    }
    const notice = `'${asset?.name ?? "인물"}' 참조 PNG 픽셀에서 OKLab 대표 3색 팔레트를 추출해 잠갔어요.`;
    onUpdateDocument(
      (prev) => ({
        ...prev,
        assets: updateCharacterBibleOnAsset(prev.assets, assetId, { palette: extracted }),
      }),
      notice,
    );
    setSheetNoticeKo(notice);
  };

  const handleHarmonizeCastColors = () => {
    const res = harmonizeCastColorSeparation(document);
    const notice =
      res.adjustedAssetCount > 0
        ? `인물·배경 색채 충돌 ${res.beforeReport.collisionCount}쌍을 황금각 보색 대비로 분리했어요 (최소 ΔE_OK ${res.afterReport.minDeltaE.toFixed(2)}).`
        : `모든 인물·배경 대표 색상이 이미 충분히 분리되어 있어요 (최소 ΔE_OK ${res.afterReport.minDeltaE.toFixed(2)}).`;
    if (res.adjustedAssetCount > 0) onUpdateDocument(() => res.nextDocument, notice);
    setSheetNoticeKo(notice);
  };

  const handleHarmonizeCvdSafe = () => {
    const res = harmonizeCastPaletteForColorBlindness(document);
    const notice =
      res.adjustedCount > 0
        ? `적색맹·녹색맹·청황색맹 독자도 헷갈리지 않도록 Okabe-Ito 안전 색상 축으로 보정했어요 (최소 ΔE_OK ${res.afterReport.worstOverallDeltaE.toFixed(2)}).`
        : `이미 모든 시야에서 인물·배경 색상이 명확히 구분돼요 (최소 ΔE_OK ${res.afterReport.worstOverallDeltaE.toFixed(2)}).`;
    if (res.adjustedCount > 0) onUpdateDocument(() => res.nextDocument, notice);
    setSheetNoticeKo(notice);
  };

  const handleExportAdobeAse = () => {
    const aseBytes = encodeCastPaletteAdobeAseBytes(document);
    if (triggerStoryAseDownload(`${safeBaseName}-palette.ase`, aseBytes)) {
      setSheetNoticeKo(
        `포토샵·클립스튜디오 호환 ASEF 바이너리 스워치 팔레트(.ase · ${aseBytes.byteLength.toLocaleString()}B)를 내려받았어요.`,
      );
    }
  };

  const handleExportHeightLineupSvg = () => {
    const svg = buildCastHeightProportionLineupSvg(document);
    if (triggerStoryTextDownload(`${safeBaseName}-height-lineup.svg`, svg, "image/svg+xml;charset=utf-8")) {
      setSheetNoticeKo("등장인물 신장(cm) 눈금자와 등신대 해부학 분할선이 담긴 비교표(.svg)를 내려받았어요.");
    }
  };

  return (
    <section
      aria-label="캐릭터 일관성 바이블 시트"
      data-testid="plotr-character-consistency-sheet"
      className="space-y-3 rounded-xl border border-line bg-panel p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
              <span>캐릭터 일관성 바이블 &amp; 드리프트 감사</span>
            </h3>
            <span
              data-testid="plotr-consistency-score"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                hasIssues ? "border-warn/50 bg-warn/10 text-warn" : "border-good/50 bg-good/10 text-good"
              }`}
            >
              {hasIssues ? <AlertTriangle className="size-3" aria-hidden="true" /> : <CheckCircle2 className="size-3" aria-hidden="true" />}
              <span>일관성 {audit.consistencyScore}%</span>
            </span>
            <span
              data-testid="plotr-cvd-safety-badge"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                cvdReport.isUniversalSafe ? "border-good/45 bg-good/10 text-good" : "border-warn/45 bg-warn/10 text-warn"
              }`}
            >
              {cvdReport.isUniversalSafe
                ? `색각 안전 ΔE ${cvdReport.worstOverallDeltaE.toFixed(2)}`
                : `색각 주의 ${cvdReport.collisions.length}쌍`}
            </span>
            <span
              data-testid="plotr-wardrobe-continuity-badge"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                wardrobeReport.anomalies.length === 0 ? "border-good/45 bg-good/10 text-good" : "border-warn/45 bg-warn/10 text-warn"
              }`}
            >
              {wardrobeReport.anomalies.length === 0
                ? `의상·소품 연속성 ${wardrobeReport.continuityScore}%`
                : `의상·소품 주의 ${wardrobeReport.anomalies.length}건`}
            </span>
          </div>
          <p className="text-xs text-fg-2 [word-break:keep-all]">{audit.summaryKo}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="plotr-sync-character-consistency-btn"
            disabled={document.cuts.length === 0 && audit.profiles.length === 0}
            title={document.cuts.length === 0 && audit.profiles.length === 0 ? "먼저 아이디어나 샘플로 컷을 만들어 주세요" : undefined}
            onClick={handleSyncAllCuts}
            className={`${BTN} ${hasIssues ? "plotr-spectrum-cta" : "border-accent/50 bg-accent-soft text-accent"} disabled:opacity-40`}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>전 컷 일관성 동기화</span>
          </button>

          <button
            type="button"
            data-testid="plotr-harmonize-cast-colors-btn"
            disabled={document.assets.length < 2}
            title={document.assets.length < 2 ? "비교할 인물·배경 소재가 2개 이상 필요해요" : undefined}
            onClick={handleHarmonizeCastColors}
            className={`${BTN} ${
              castColorReport.collisionCount > 0 ? "border-warn/50 bg-warn/10 text-warn" : "border-line bg-card text-fg hover:bg-raised"
            } disabled:opacity-40`}
          >
            <Palette className="size-3.5" aria-hidden="true" />
            <span>인물·배경 보색 분리{castColorReport.collisionCount > 0 ? ` (${castColorReport.collisionCount}쌍 겹침)` : ""}</span>
          </button>

          <button
            type="button"
            data-testid="plotr-harmonize-cvd-safe-btn"
            disabled={document.assets.length < 2}
            onClick={handleHarmonizeCvdSafe}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Palette className="size-3.5 text-accent" aria-hidden="true" />
            <span>색각 이상 안전 보정</span>
          </button>

          <button
            type="button"
            data-testid="plotr-export-adobe-ase-btn"
            disabled={document.assets.length === 0}
            onClick={handleExportAdobeAse}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>어도비·클튜 팔레트(.ase)</span>
          </button>

          <button
            type="button"
            data-testid="plotr-export-height-lineup-svg-btn"
            disabled={document.assets.length === 0}
            onClick={handleExportHeightLineupSvg}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Ruler className="size-3.5 text-accent" aria-hidden="true" />
            <span>등신대 신장 비교표(.svg)</span>
          </button>

          <button
            type="button"
            data-testid="plotr-lock-wardrobe-continuity-btn"
            disabled={document.cuts.length === 0 || document.assets.length === 0}
            onClick={handleLockWardrobeContinuity}
            className={`${BTN} ${
              wardrobeReport.anomalies.length > 0 ? "border-warn/50 bg-warn/10 text-warn" : "border-line bg-card text-fg hover:bg-raised"
            } disabled:opacity-40`}
          >
            <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
            <span>의상·소품 연속성 잠금</span>
          </button>

          <button
            type="button"
            data-testid="plotr-export-wardrobe-matrix-svg-btn"
            disabled={document.cuts.length === 0 || document.assets.length === 0}
            onClick={handleExportWardrobeMatrixSvg}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>의상 연속성 매트릭스(.svg)</span>
          </button>

          <button
            type="button"
            data-testid="plotr-copy-conti-summary-btn"
            disabled={document.cuts.length === 0}
            title={document.cuts.length === 0 ? "먼저 컷을 만들어 주세요" : undefined}
            onClick={() => void handleCopyContiSummary()}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
          >
            <ClipboardCopy className="size-3.5" aria-hidden="true" />
            <span>콘티 시트 복사</span>
          </button>

          <StorySheetImageExport document={document} />
        </div>
      </div>

      <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-card">
        <div
          className="plotr-meter-fill h-full rounded-full"
          style={{
            width: `${audit.consistencyScore}%`,
            backgroundColor: hasIssues ? "var(--color-warn)" : "var(--color-good)",
          }}
        />
      </div>

      {sheetNoticeKo ? (
        <p role="status" aria-live="polite" data-testid="plotr-consistency-sheet-notice" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg">
          {sheetNoticeKo}
        </p>
      ) : null}

      {hasIssues ? (
        <div role="alert" data-testid="plotr-consistency-drift-panel" className="space-y-1.5 rounded-xl border border-warn/45 bg-warn/10 p-3 text-xs text-warn">
          <p className="font-bold tabular-nums">자동 감지된 캐릭터 일관성 드리프트 ({audit.issues.length}건)</p>
          <ul className="space-y-1">
            {audit.issues.slice(0, 5).map((issue) => (
              <li key={issue.id} className="leading-relaxed [word-break:keep-all]">· {issue.messageKo}</li>
            ))}
          </ul>
          {audit.issues.length > 5 ? (
            <p className="text-xs tabular-nums">외 {audit.issues.length - 5}건 더 있음: ‘전 컷 일관성 동기화’로 한 번에 해결할 수 있어요.</p>
          ) : null}
        </div>
      ) : null}

      {audit.profiles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-card px-4 py-5 text-center text-xs text-fg-2">
          등록된 인물 바이블이 아직 없어요. 위 1문장 아이디어 생성기나 장르 샘플을 누르면 인물 3색 팔레트·표정 락이 자동 구성돼요.
        </p>
      ) : (
        <div data-testid="plotr-character-bible-grid" className="grid gap-3 md:grid-cols-2">
          {audit.profiles.map((profile, idx) => (
            <StoryCharacterBibleCardItem
              key={profile.assetId}
              profile={profile}
              index={idx}
              lockedReferenceUrl={assetById.get(profile.assetId)?.referenceImageDataUrl}
              onSelectPalette={handleSelectPalette}
              onSelectExpression={handleSelectExpression}
              onChangeProp={(assetId, signatureProp) =>
                onUpdateDocument((prev) => ({
                  ...prev,
                  assets: updateCharacterBibleOnAsset(prev.assets, assetId, { signatureProp }),
                }))
              }
              onChangeSilhouette={(assetId, silhouetteRule) =>
                onUpdateDocument((prev) => ({
                  ...prev,
                  assets: updateCharacterBibleOnAsset(prev.assets, assetId, { silhouetteRule }),
                }))
              }
              onLockTurnaroundSheet={handleLockTurnaroundSheet}
              onExtractPaletteFromImage={handleExtractPaletteFromImage}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export default PlotrCharacterConsistencySheet;
