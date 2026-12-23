import { LoaderCircle } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export type StudioImportProgressNoticeProps = Pick<
  StudioCuttoonEditorViewSession,
  "pendingInterchangeImport" | "interchangeImportBusy" | "interchangeImportStatus" | "psdImportBusy" | "psdImportStatus" | "dismissPendingInterchangeImport"
>;

/**
 * 문서를 읽고 바꾸는 동안 지금 하는 일과 취소 단추를 캔버스 위에 보여 준다. 여러 쪽짜리 작품은 1분을 넘기기도 한다. 손실을 확인하는 창이 열리면
 * 그 창이 진행을 보여 주므로 사라진다.
 */
export function StudioImportProgressNotice({
  pendingInterchangeImport,
  interchangeImportBusy,
  interchangeImportStatus,
  psdImportBusy,
  psdImportStatus,
  dismissPendingInterchangeImport,
}: StudioImportProgressNoticeProps) {
  const bt = useBilingual("StudioImportProgressNotice");
  const status = interchangeImportBusy ? interchangeImportStatus : psdImportBusy ? psdImportStatus : null;
  if (pendingInterchangeImport !== null || status === null) return null;
  return (
    <div className="mx-3 mt-2 flex shrink-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-medium text-fg">
      <LoaderCircle size={15} className="shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />
      <span role="status" className="min-w-0 flex-1">{status.text}</span>
      <button
        type="button"
        onClick={dismissPendingInterchangeImport}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
      >
        {bt("가져오기 취소", "Cancel import")}
      </button>
    </div>
  );
}
