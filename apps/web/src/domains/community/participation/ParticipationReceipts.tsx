import { useEffect, useRef, useState } from "react";
import { Download, RotateCcw, Upload } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { withdrawParticipation } from "./participation-api";
import { downloadParticipationReceipt, importParticipationReceipt, type ParticipationLocalReceipt } from "./participation-receipts";
import { PARTICIPATION_BUTTON } from "./ParticipationQuestion";

interface ReceiptsProps {
  readonly receipts: readonly ParticipationLocalReceipt[];
  readonly storageFailed: boolean;
  readonly onImport: (receipt: ParticipationLocalReceipt) => void;
  readonly onWithdrawn: (submissionId: string) => void;
  readonly onBackupConfirmation: (submissionId: string, confirmed: boolean) => void;
}

export function ParticipationReceipts({ receipts, storageFailed, onImport, onWithdrawn, onBackupConfirmation }: ReceiptsProps) {
  const t = useBilingual("community.participation.receipts");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<"withdrawn" | "restored" | null>(null);
  const [error, setError] = useState<"withdraw" | "file" | "download" | null>(null);
  const [backupProgress, setBackupProgress] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const request = useRef<AbortController | null>(null);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (confirm) confirmationHeading.current?.focus(); }, [confirm]);

  const withdraw = async (receipt: ParticipationLocalReceipt) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(receipt.submissionId); setError(null); setNotice(null);
    try {
      await withdrawParticipation({ submissionId: receipt.submissionId, withdrawalToken: receipt.withdrawalToken }, controller.signal);
      if (controller.signal.aborted) return;
      onWithdrawn(receipt.submissionId);
      setConfirm(null); setNotice("withdrawn");
    } catch {
      if (!controller.signal.aborted) setError("withdraw");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  };

  return <section className="mt-8 rounded-2xl border border-line bg-card p-4 sm:p-6" aria-labelledby="participation-receipts-title">
    <h2 id="participation-receipts-title" className="text-lg font-semibold">{t("내 접수·철회증", "My receipts and withdrawal")}</h2>
    <p className="mt-2 text-sm leading-6 text-fg-2">{t(
      "접수증에는 답변·이메일이 없고 철회 권한이 담겨 있어요. 이 탭에만 보관되므로 닫기 전에 내려받아 주세요. 파일을 가진 사람은 참여를 철회할 수 있으니 공개하지 마세요.",
      "Receipts contain no answers or email address, but they include withdrawal credentials. They are kept only in this tab, so download them before closing it. Keep the file private: anyone with it can withdraw your participation.",
    )}</p>
    {storageFailed && <p role="alert" className="mt-3 rounded-xl bg-raised p-3 text-sm">{t("이 탭에 철회증을 보관하지 못했어요. 표시된 철회증을 지금 내려받아 주세요.", "This tab could not save the receipt. Download any displayed receipt now.")}</p>}
    {receipts.length === 0 && <p className="mt-4 text-sm text-fg-2">{t("이 탭에 보관된 철회증이 없어요. 이전 파일을 불러올 수 있어요.", "There are no saved receipts in this tab. You can restore a previously downloaded file.")}</p>}
    <ul className="mt-4 space-y-3">
      {receipts.map((receipt) => <li key={receipt.submissionId} className="rounded-xl border border-line p-4">
        <p className="text-sm font-semibold">{receipt.role === "reader" ? t("독자 참여", "Reader participation") : receipt.role === "creator" ? t("작가 참여", "Creator participation") : t("소식 신청", "Updates signup")} · <span className="font-mono">{receipt.receiptId.slice(0, 8)}</span></p>
        <p className="mt-2 text-sm font-medium">{receipt.status === "pending" ? t("접수 여부 미확인", "Submission not confirmed") : t("서버 접수 확인", "Server receipt confirmed")}</p>
        {receipt.status === "pending" && <p className="mt-2 text-sm leading-6 text-fg-2">{t("전송 전에 만든 철회증이에요. 접수 완료를 뜻하지 않아요. ‘같은 내용으로 재시도’ 버튼이 보이면 동일 요청을 다시 보낼 수 있어요. 내용을 수정해 보내면 새 접수예요. 이 철회증으로 서버에 철회를 요청할 수 있어요.", "This withdrawal receipt was created before sending. It does not confirm acceptance. The ‘Retry the same submission’ button resends that request. Sending edited answers creates a new submission. You can use this receipt to request withdrawal.")}</p>}
        <p className="mt-1 text-xs text-fg-2">{t("철회증 보관일", "Receipt saved on")} <time dateTime={receipt.savedAt}>{receipt.savedAt.slice(0, 10)}</time></p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={PARTICIPATION_BUTTON} onClick={() => {
            const started = downloadParticipationReceipt(receipt);
            if (started) setBackupProgress((previous) => new Map(previous).set(receipt.submissionId, previous.get(receipt.submissionId) ?? false));
            setError(started ? null : "download");
          }}><Download size={16} aria-hidden="true" />{t("철회증 내려받기", "Download receipt")}</button>
          <button type="button" disabled={busy !== null} className={PARTICIPATION_BUTTON} onClick={() => {
            setConfirm(receipt.submissionId); setError(null); setNotice(null);
          }}><RotateCcw size={16} aria-hidden="true" />{t("참여 철회", "Withdraw participation")}</button>
        </div>
        {storageFailed && receipt.status === "pending" && backupProgress.has(receipt.submissionId) && <div className="mt-4 rounded-xl bg-raised p-4">
          <p className="text-sm leading-6 text-fg-2">{t(
            "다운로드를 요청했어요. 브라우저의 다운로드 목록에서 철회증 파일이 실제로 저장됐는지 확인해 주세요. 저장을 취소했거나 다운로드가 차단됐다면 다시 내려받아 주세요. 파일 보관을 확인하기 전에는 다음 전송·재시도를 진행하지 않아요.",
            "The download was requested. Check your browser’s downloads list to confirm that the receipt file was saved. If you cancelled or the download was blocked, download it again. Further sends or retries stay blocked until you confirm that you have the file.",
          )}</p>
          <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm leading-6">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={backupProgress.get(receipt.submissionId) === true}
              onChange={(event) => {
                const confirmed = event.currentTarget.checked;
                setBackupProgress((previous) => new Map(previous).set(receipt.submissionId, confirmed));
                onBackupConfirmation(receipt.submissionId, confirmed);
              }} />
            <span>{t("철회증 파일을 보관했어요", "I have saved the withdrawal receipt file")}</span>
          </label>
        </div>}
        {confirm === receipt.submissionId && <div className="mt-4 rounded-xl bg-raised p-4">
          <h3 ref={confirmationHeading} tabIndex={-1} className="font-semibold outline-none">{t("이 참여를 철회할까요?", "Withdraw this participation?")}</h3>
          <p className="mt-2 text-sm leading-6 text-fg-2">{t("서버에 보관된 응답과 연락 동의를 철회합니다. 처리 후에는 되돌릴 수 없어요.", "This withdraws the stored response and contact consent. It cannot be undone once processed.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={PARTICIPATION_BUTTON} disabled={busy !== null} onClick={() => void withdraw(receipt)}>
              {busy === receipt.submissionId ? t("철회 확인 중…", "Confirming withdrawal…") : error === "withdraw" ? t("철회 다시 요청", "Retry withdrawal") : t("확인하고 철회", "Confirm withdrawal")}
            </button>
            <button type="button" className={PARTICIPATION_BUTTON} disabled={busy !== null} onClick={() => { setConfirm(null); setError(null); }}>{t("취소", "Cancel")}</button>
          </div>
        </div>}
      </li>)}
    </ul>
    <div className="mt-4">
      <label className={`${PARTICIPATION_BUTTON} relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent`}>
        <Upload size={16} aria-hidden="true" />{t("철회증 파일 불러오기", "Restore receipt file")}
        <input type="file" accept="application/json,.json" aria-label={t("철회증 파일 불러오기", "Restore receipt file")}
          className="absolute inset-0 w-full cursor-pointer opacity-0" onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            setError(null); setNotice(null);
            try {
              if (file.size > 4_096) { setError("file"); return; }
              const receipt = importParticipationReceipt(await file.text());
              const existing = receipt ? receipts.find((item) => item.submissionId === receipt.submissionId) : undefined;
              if (!receipt || (existing && existing.withdrawalToken !== receipt.withdrawalToken)) { setError("file"); return; }
              onImport(existing ?? { ...receipt, status: "pending" }); setNotice("restored");
            } catch { setError("file"); }
          }} />
      </label>
    </div>
    {error && <p role="alert" className="mt-3 rounded-xl bg-raised p-3 text-sm leading-6">{error === "withdraw" ? t("서버에서 철회 완료를 확인하지 못했어요. 철회증은 유지돼요. 연결을 확인한 뒤 다시 요청해 주세요.", "The server has not confirmed withdrawal. Your receipt is still here. Check your connection and try again.") : error === "file" ? t("올바른 철회증 파일이 아니거나 기존 철회 권한과 다릅니다. 원본 파일을 확인해 주세요.", "This is not a valid receipt, or its credentials differ from the saved receipt. Check the original file.") : t("철회증을 내려받지 못했어요. 브라우저의 다운로드 허용 여부를 확인해 주세요.", "The receipt could not be downloaded. Check your browser’s download permissions.")}</p>}
    {notice && <p role="status" className="mt-3 text-sm leading-6">{notice === "withdrawn" ? t("서버가 참여 철회를 확인했어요.", "The server confirmed your withdrawal.") : t("파일을 불러왔어요. 실제 접수 상태는 서버에 철회를 요청할 때 확인해요.", "The file has been restored. The server will verify the submission when you request withdrawal.")}</p>}
  </section>;
}
