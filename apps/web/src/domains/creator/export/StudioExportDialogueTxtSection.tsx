import { FileText } from "lucide-react";

import { cx } from "@/shared/lib/cx";

interface StudioExportDialogueTxtSectionProps {
  readonly hasDialoguePages: boolean;
  readonly includeDialogueTxt: boolean;
  readonly onToggleIncludeDialogueTxt: (checked: boolean) => void;
  readonly onExportDialogueTxt: () => void;
  readonly canExport: boolean;
  readonly cueCount: number | null;
  readonly packageStatus: { readonly tone: "good" | "warn" | "info"; readonly text: string } | null;
}

/**
 * Renders dialogue TXT export controls inside the export package section.
 */
export function StudioExportDialogueTxtSection({
  hasDialoguePages,
  includeDialogueTxt,
  onToggleIncludeDialogueTxt,
  onExportDialogueTxt,
  canExport,
  cueCount,
  packageStatus,
}: StudioExportDialogueTxtSectionProps) {
  return (
    <div className="mt-2 space-y-1.5">
      {hasDialoguePages ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
          <input
            type="checkbox"
            checked={includeDialogueTxt}
            onChange={(event) => onToggleIncludeDialogueTxt(event.target.checked)}
            className="accent-accent"
          />
          대사 TXT 포함(범위 내 · 검수 필수 시 체크)
        </label>
      ) : null}
      <button
        type="button"
        onClick={onExportDialogueTxt}
        disabled={!hasDialoguePages || !canExport || cueCount === null}
        className="flex h-11 w-full items-center justify-center gap-1 rounded-lg border border-line bg-card text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
        title="선택한 페이지 범위의 대사를 TXT로 저장해요"
      >
        <FileText size={13} aria-hidden /> 대사 TXT 내보내기{cueCount !== null ? ` · ${cueCount}개` : ""}
      </button>
      {packageStatus ? (
        <p role="status" className={cx("rounded-md px-2 py-1.5 text-xs leading-snug", packageStatus.tone === "good" ? "bg-good/10 text-good" : "bg-warn/10 text-warn")}>
          {packageStatus.text}
        </p>
      ) : null}
    </div>
  );
}
