import { FileImage, RotateCcw } from "lucide-react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioExportTargetProfile } from "../export/export-preflight";
import type { StudioExportDraftInput } from "../project/project-export-snapshot";

/** 파일 형식 고르기, 지금 크기 한 줄, 권장값 복원. */
export function StudioExportFormatFold({
  className, profile, draft, recommendedDraft, hasCustomSpec, isAtActualManuscriptSize,
  estimatedMb, plannedSliceCount, extraSpec, onFormatChange, onReset,
}: {
  readonly className?: string;
  readonly profile: StudioExportTargetProfile;
  readonly draft: StudioExportDraftInput;
  readonly recommendedDraft: StudioExportDraftInput;
  readonly hasCustomSpec: boolean;
  readonly isAtActualManuscriptSize: boolean;
  readonly estimatedMb: number;
  readonly plannedSliceCount: number;
  readonly extraSpec: { readonly psdGroupCount: number; readonly webmMime: string };
  readonly onFormatChange: (format: string) => void;
  readonly onReset: () => void;
}) {
  const bt = useBilingual("StudioExportPanel");
  const recommended = profile.exactWidth !== undefined
    ? bt(
        `플랫폼 권장 폭 ${profile.exactWidth}px${profile.maxSegmentHeight ? ` · 분할 상한 ${profile.maxSegmentHeight}px` : ""}`,
        `Recommended width ${profile.exactWidth}px${profile.maxSegmentHeight ? ` · slice cap ${profile.maxSegmentHeight}px` : ""}`,
      )
    : profile.maxWidth !== undefined
      ? bt(`플랫폼 최대 폭 ${profile.maxWidth}px`, `Max width ${profile.maxWidth}px`)
      : bt(
          `권장 ${recommendedDraft.width} × ${recommendedDraft.height}px`,
          `Recommended ${recommendedDraft.width} × ${recommendedDraft.height}px`,
        );
  return (
    <SiteDisclosure
      className={className}
      title={bt("파일 형식", "File format")}
      icon={FileImage}
      badge={<span className="text-sm font-semibold text-fg-2">{draft.format.toUpperCase()}</span>}
      bodyClassName="space-y-3"
    >
      <select
        aria-label={bt("형식", "Format")}
        value={draft.format}
        onChange={(event) => onFormatChange(event.target.value)}
        className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:max-w-56"
      >
        {profile.allowedFormats.map((format) => (
          <option key={format} value={format}>{format.toUpperCase()}</option>
        ))}
      </select>
      <div data-testid="studio-export-preset-summary" className="flex min-w-0 flex-wrap items-center justify-between gap-3 text-xs text-fg-2">
        <div className="min-w-0">
          <strong className="break-keep font-bold text-fg">
            {bt(profile.labelKo, profile.labelEn)}{" "}
            {hasCustomSpec
              ? isAtActualManuscriptSize
                ? bt("현재 원고 크기 기준", "current manuscript size")
                : bt("직접 조정한 규격", "custom spec")
              : bt("권장 규격", "recommended spec")}
          </strong>
          <p className="mt-0.5 break-words text-fg-3">
            {`${draft.width} × ${draft.height} px · ${draft.colorSpace.toUpperCase()}${draft.dpi ? ` · ${draft.dpi} DPI` : ""} · ${bt(`추정 약 ${estimatedMb} MB`, `Est. ~${estimatedMb} MB`)}${plannedSliceCount > 1 ? ` · ${bt(`스마트 컷 분할 ${plannedSliceCount}조각`, `${plannedSliceCount} smart slices`)}` : ""}`}
            {hasCustomSpec ? ` (${recommended})` : ""}
          </p>
        </div>
        {hasCustomSpec ? (
          <button
            type="button"
            data-testid="studio-export-reset-recommended"
            onClick={onReset}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
          >
            <RotateCcw size={14} aria-hidden="true" />
            {bt("권장값으로 복원", "Restore recommended")}
          </button>
        ) : (
          <span className="font-bold text-accent">{bt("자동 맞춤 적용됨", "Auto-matched")}</span>
        )}
      </div>
      <p data-testid="studio-export-psd-timelapse-spec" className="break-words border-t border-line/60 pt-3 text-xs text-fg-3">
        {bt(
          `비파괴 PSD ${extraSpec.psdGroupCount}계층 그룹 · 과정 타임랩스(${extraSpec.webmMime}, 0.5×~4×) 출고 지원`,
          `Non-destructive ${extraSpec.psdGroupCount}-group PSD & timelapse (${extraSpec.webmMime}, 0.5×–4×) ready`,
        )}
      </p>
    </SiteDisclosure>
  );
}
