import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Check,
  Image,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { PreflightAssetLicense } from "./studio-commercial-preflight-gate";
import type { ExportFormat } from "./studio-export";
import type { StudioExportGeometryPresetId } from "./studio-export-package-preflight";
import {
  STUDIO_EXPORT_DESTINATIONS,
  evaluateStudioExportDestinationReadiness,
  inferStudioExportDestination,
  useStudioExportRightsGate,
  type StudioExportDestinationId,
} from "./studio-export-destinations";

interface StudioExportDestinationCardsProps {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportScale: number;
  readonly exportFormat: ExportFormat;
  readonly exportPresetId?: string | null;
  readonly geometryPresetId?: StudioExportGeometryPresetId | null;
  readonly geometryDpi?: number;
  readonly locked: boolean;
  readonly activePage?: object | null;
  readonly documentPages?: readonly object[] | null;
  readonly sourceWorkId?: string | null;
  readonly rightsAssets?: readonly PreflightAssetLicense[];
  readonly selectedDestination: StudioExportDestinationId | null;
  readonly onSelectDestination: (destinationId: StudioExportDestinationId) => void;
  readonly onOpenRightsFix?: () => void;
  readonly onNavigateToPublish?: (href: string) => void;
  readonly onRunWebtoonSlice?: () => void;
}

function DestinationIcon({ id }: { readonly id: StudioExportDestinationId }) {
  if (id === "webtoon") return <Smartphone size={16} aria-hidden="true" className="mt-0.5 shrink-0" />;
  if (id === "sns") return <Image size={16} aria-hidden="true" className="mt-0.5 shrink-0" />;
  return <BookOpen size={16} aria-hidden="true" className="mt-0.5 shrink-0" />;
}

/**
 * 첫 화면 투고처 원탭 출고 카드 3종(웹툰 연재 투고 · SNS 카드 · 단행본 인쇄)과
 * 인라인 Rights BOM · 프리플라이트 준비 상태.
 * 상업 권리 차단 시 fail-closed로 1줄 사유와 수정 이동 버튼/링크를 표시한다.
 */
export function StudioExportDestinationCards({
  canvasWidth,
  canvasHeight,
  exportScale,
  exportFormat,
  exportPresetId = null,
  geometryPresetId = null,
  geometryDpi,
  locked,
  activePage,
  documentPages,
  sourceWorkId = null,
  rightsAssets,
  selectedDestination,
  onSelectDestination,
  onOpenRightsFix,
  onNavigateToPublish,
  onRunWebtoonSlice,
}: StudioExportDestinationCardsProps) {
  const bt = useBilingual("StudioExportDestinationCards");
  // Subscribe to Workflow Pack runtime Rights BOM updates.
  useStudioExportRightsGate(documentPages, activePage, rightsAssets);

  const activeDestination =
    selectedDestination
    ?? inferStudioExportDestination({
      exportPresetId,
      exportFormat,
      geometryPresetId,
      geometryDpi,
    });

  const readiness = evaluateStudioExportDestinationReadiness({
    destinationId: activeDestination,
    canvasWidth,
    canvasHeight,
    exportScale,
    exportFormat,
    geometryDpi,
    documentPages,
    activePage,
    rightsAssets,
    sourceWorkId,
  });

  const fixLabel = bt("권리·프리플라이트 점검에서 해결하기", "Fix in Rights BOM & preflight");

  return (
    <div data-testid="studio-export-destinations" className="min-w-0 space-y-2 [word-break:keep-all]">
      <div
        role="group"
        aria-label={bt("투고처 선택", "Choose export destination")}
        className="grid min-w-0 grid-cols-1 gap-1.5"
      >
        {STUDIO_EXPORT_DESTINATIONS.map((destination) => {
          const isSelected = activeDestination === destination.id;
          return (
            <button
              key={destination.id}
              type="button"
              data-testid={`studio-export-destination-${destination.id}`}
              disabled={locked}
              aria-pressed={isSelected}
              onClick={() => {
                if (!locked) onSelectDestination(destination.id);
              }}
              className={cx(
                "flex min-h-11 w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                isSelected
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-card text-fg hover:bg-raised",
              )}
            >
              <DestinationIcon id={destination.id} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 text-xs font-bold leading-snug text-fg">
                  <span>{bt(destination.labelKo, destination.labelEn)}</span>
                  {isSelected ? <Check size={14} aria-hidden="true" className="shrink-0 text-accent" /> : null}
                </span>
                <span className="mt-0.5 block text-xs font-normal leading-snug tabular-nums text-fg-2">
                  {bt(destination.subtitleKo, destination.subtitleEn)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {readiness.commercialBlocked ? (
        <div
          role="alert"
          data-testid="studio-export-rights-block"
          className="rounded-xl border border-bad/45 bg-bad/10 px-3 py-2.5 text-xs [word-break:keep-all]"
        >
          <p className="flex items-start gap-2 font-semibold leading-snug text-bad">
            <ShieldAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              {bt(
                readiness.rightsReasonKo ?? "상업 출고 불가: 권리 확인이 필요해요.",
                readiness.rightsReasonEn ?? "Commercial export blocked: rights clearance required.",
              )}
            </span>
          </p>
          {onOpenRightsFix ? (
            <button
              type="button"
              data-testid="studio-export-rights-fix-action"
              onClick={onOpenRightsFix}
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-bad/40 bg-card px-3 text-xs font-bold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <span>{fixLabel}</span>
              <ArrowUpRight size={14} aria-hidden="true" className="shrink-0" />
            </button>
          ) : (
            <a
              href={readiness.rightsFixHref}
              data-testid="studio-export-rights-fix-action"
              onClick={(event) => {
                if (onNavigateToPublish) {
                  event.preventDefault();
                  onNavigateToPublish(readiness.rightsFixHref);
                }
              }}
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-bad/40 bg-card px-3 text-xs font-bold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <span>{fixLabel}</span>
              <ArrowUpRight size={14} aria-hidden="true" className="shrink-0" />
            </a>
          )}
        </div>
      ) : activeDestination ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="studio-export-destination-readiness"
          className={cx(
            "rounded-xl border px-3 py-2 text-xs [word-break:keep-all]",
            readiness.status === "warning"
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/35 bg-good/10 text-good",
          )}
        >
          <p className="flex items-start gap-2 font-semibold leading-snug tabular-nums">
            {readiness.status === "warning" ? (
              <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            ) : (
              <ShieldCheck size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            )}
            <span>{bt(readiness.readinessLineKo, readiness.readinessLineEn)}</span>
          </p>
          {activeDestination === "webtoon" && onRunWebtoonSlice ? (
            <button
              type="button"
              data-testid="studio-export-webtoon-slice-action"
              disabled={locked}
              onClick={onRunWebtoonSlice}
              className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
            >
              <Scissors size={14} aria-hidden="true" className="shrink-0" />
              <span>{bt("세로 분할로 바로 저장", "Export vertical slices now")}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
