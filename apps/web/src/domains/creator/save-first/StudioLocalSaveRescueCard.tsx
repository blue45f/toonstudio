import {
  AlertTriangle,
  Archive,
  Download,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const RESCUE_BACKUP_IMAGE_SRC = "/brand/atelier-editorial/atelier-spot-rescue-backup.webp";

interface StudioLocalSaveRescueCardProps {
  readonly channel: "save" | "storage";
  readonly level: "degraded" | "failed";
  readonly position: CSSProperties | null;
  readonly canExportBackup: boolean;
  readonly canRetrySave: boolean;
  readonly exportUnavailableReason?: string;
  readonly retryUnavailableReason?: string;
  readonly feedbackMessage?: string | null;
  readonly onExportBackup: () => void;
  readonly onRetrySave: () => void;
  readonly onDismiss: () => void;
}

/**
 * 저장 오류·보관 확인 상태에서 기술 오류문 대신 차분한 삽화와 1줄 안내,
 * 실제 JSON 백업 내려받기·다시 저장 시도 버튼을 보여 주는 자가 복구 카드.
 */
export function StudioLocalSaveRescueCard({
  channel,
  level,
  position,
  canExportBackup,
  canRetrySave,
  exportUnavailableReason,
  retryUnavailableReason,
  feedbackMessage = null,
  onExportBackup,
  onRetrySave,
  onDismiss,
}: StudioLocalSaveRescueCardProps) {
  const bt = useBilingual("studio.localSaveRescue");
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onDismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  const isFailed = level === "failed";
  const title = channel === "storage"
    ? isFailed
      ? bt("기기 저장 공간 확인 필요", "Device storage needs attention")
      : bt("기기 저장 공간 여유 확인", "Check device storage space")
    : isFailed
      ? bt("원고 보관 확인 필요", "Draft save needs attention")
      : bt("저장 상태가 지연되고 있어요", "Save status is delayed");

  const guidance = channel === "storage"
    ? isFailed
      ? bt(
          "지금 이 기기에 남기기 어려워요. 백업 파일로 먼저 받아 두세요.",
          "Storage on this device is full or unavailable. Download a backup file first.",
        )
      : bt(
          "저장 공간이 부족해질 수 있어요. 백업 파일을 미리 챙겨 두세요.",
          "Storage space may be running low. Keep a backup file ready.",
        )
    : isFailed
      ? bt(
          "저장을 마무리하지 못했어요. 백업을 받아 두고 다시 저장해 주세요.",
          "Saving did not finish. Download a backup and try saving again.",
        )
      : bt(
          "저장이 늦어지고 있어요. 백업을 받아 두고 다시 시도해 보세요.",
          "Saving is taking longer than usual. Download a backup or retry now.",
        );

  const unavailableHint = !canExportBackup && exportUnavailableReason
    ? exportUnavailableReason
    : !canRetrySave && retryUnavailableReason
      ? retryUnavailableReason
      : null;

  return (
    <aside
      role="alertdialog"
      aria-live="assertive"
      aria-label={title}
      data-testid="studio-local-save-rescue-card"
      data-rescue-channel={channel}
      data-rescue-level={level}
      style={position ?? undefined}
      className={cn(
        "fixed z-[75] w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border bg-panel text-fg shadow-xl",
        !position && "top-12 right-2",
        isFailed ? "border-bad/45" : "border-warn/45",
      )}
    >
      <div className={cn("h-1 w-full", isFailed ? "bg-bad" : "bg-warn")} aria-hidden="true" />
      <div className="relative bg-raised">
        {imageFailed ? (
          <div
            data-testid="studio-local-save-rescue-fallback"
            className="flex h-28 w-full flex-col items-center justify-center gap-1.5 text-fg-2"
          >
            <Archive size={28} aria-hidden="true" />
            <span className="text-xs font-semibold [word-break:keep-all]">
              {bt("원고 보관함", "Manuscript archive")}
            </span>
          </div>
        ) : (
          <img
            src={RESCUE_BACKUP_IMAGE_SRC}
            width={1280}
            height={720}
            alt={bt("책상 위 나무 보관함과 끈으로 묶은 원고 묶음 삽화", "Editorial illustration of a wooden keepsake box and tied manuscript pages")}
            className="block h-28 w-full object-cover"
            onLoad={(event) => {
              if (event.currentTarget.naturalWidth === 0) setImageFailed(true);
            }}
            onError={() => setImageFailed(true)}
          />
        )}
      </div>

      <div className="space-y-3 p-3.5">
        <div className="flex items-start gap-2.5">
          <span
            className={cn(
              "mt-0.5 shrink-0",
              isFailed ? "text-bad" : "text-warn",
            )}
            aria-hidden="true"
          >
            {isFailed ? <XCircle size={18} /> : <AlertTriangle size={18} />}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold leading-snug text-fg [word-break:keep-all]">
              {title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {guidance}
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={bt("보관 안내 닫기", "Dismiss save notice")}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors duration-150 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            data-testid="studio-local-save-rescue-backup"
            disabled={!canExportBackup}
            title={!canExportBackup ? exportUnavailableReason : undefined}
            onClick={onExportBackup}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-accent px-2.5 text-center text-xs font-bold leading-tight text-on-accent [word-break:keep-all] transition-colors duration-150 hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          >
            <Download size={15} className="shrink-0" aria-hidden="true" />
            <span>{bt("JSON 백업 내려받기", "Download JSON backup")}</span>
          </button>
          <button
            type="button"
            data-testid="studio-local-save-rescue-retry"
            disabled={!canRetrySave}
            title={!canRetrySave ? retryUnavailableReason : undefined}
            onClick={onRetrySave}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-2.5 text-center text-xs font-bold leading-tight text-fg [word-break:keep-all] transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          >
            <RefreshCw size={15} className="shrink-0" aria-hidden="true" />
            <span>{bt("다시 저장 시도", "Try saving again")}</span>
          </button>
        </div>

        {feedbackMessage ? (
          <p role="status" className="text-xs font-semibold text-good [word-break:keep-all]">
            {feedbackMessage}
          </p>
        ) : null}

        {unavailableHint ? (
          <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {unavailableHint}
          </p>
        ) : null}
      </div>
    </aside>
  );
}
