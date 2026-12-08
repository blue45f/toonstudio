import { z } from "zod";
import { CommunityParticipationWithdrawalSchema, type CommunityParticipationReceipt, type CommunityParticipationInput } from "@toonstudio/contracts/community-participation";

const RECEIPT_KEY = "toonstudio.community.participation.receipts";
const MAX_RECEIPTS = 20;
const MAX_RECEIPT_FILE_BYTES = 4_096;
const LocalReceiptSchema = CommunityParticipationWithdrawalSchema.extend({
  format: z.literal("toonstudio-participation-receipt"),
  receiptId: z.string().uuid(),
  role: z.enum(["reader", "creator", "updates"]),
  status: z.enum(["pending", "accepted"]),
  savedAt: z.string().datetime(),
}).strict().refine((value) => value.receiptId === value.submissionId, "철회증의 요청 번호가 일치해야 해요.");
const ReceiptListSchema = z.array(LocalReceiptSchema).max(MAX_RECEIPTS);
export type ParticipationLocalReceipt = z.infer<typeof LocalReceiptSchema>;

export function makePendingParticipationReceipt(input: CommunityParticipationInput): ParticipationLocalReceipt {
  return LocalReceiptSchema.parse({
    format: "toonstudio-participation-receipt", submissionId: input.submissionId,
    receiptId: input.submissionId, withdrawalToken: input.withdrawalToken, role: input.role,
    status: "pending", savedAt: new Date().toISOString(),
  });
}

export function makeParticipationReceipt(input: CommunityParticipationInput, receipt: CommunityParticipationReceipt): ParticipationLocalReceipt {
  return LocalReceiptSchema.parse({ ...makePendingParticipationReceipt(input), receiptId: receipt.receiptId, status: "accepted" });
}

export function readParticipationReceipts(): { receipts: readonly ParticipationLocalReceipt[]; failed: boolean } {
  try {
    const raw = window.sessionStorage.getItem(RECEIPT_KEY);
    if (!raw) return { receipts: [], failed: false };
    if (raw.length > MAX_RECEIPTS * MAX_RECEIPT_FILE_BYTES) return { receipts: [], failed: true };
    const parsed = ReceiptListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? { receipts: parsed.data, failed: false } : { receipts: [], failed: true };
  } catch { return { receipts: [], failed: true }; }
}

/** 답변·이메일은 저장하지 않는다. 철회 권한은 공유 기기에 남기지 않도록 현재 탭 범위에 둔다. */
export function saveParticipationReceipts(receipts: readonly ParticipationLocalReceipt[]): boolean {
  try {
    window.sessionStorage.setItem(RECEIPT_KEY, JSON.stringify(ReceiptListSchema.parse(receipts)));
    return true;
  } catch { return false; }
}

export function appendParticipationReceipt(receipts: readonly ParticipationLocalReceipt[], next: ParticipationLocalReceipt): readonly ParticipationLocalReceipt[] {
  return [...receipts.filter((item) => item.submissionId !== next.submissionId), next];
}

export function exportParticipationReceipt(receipt: ParticipationLocalReceipt): string {
  return JSON.stringify(LocalReceiptSchema.parse(receipt), null, 2);
}

export function importParticipationReceipt(raw: string): ParticipationLocalReceipt | null {
  if (new TextEncoder().encode(raw).byteLength > MAX_RECEIPT_FILE_BYTES) return null;
  try {
    const parsed = LocalReceiptSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

/** true는 다운로드 요청 시작만 뜻한다. 브라우저의 저장 완료나 사용자의 취소를 확인할 수 없다. */
export function downloadParticipationReceipt(receipt: ParticipationLocalReceipt): boolean {
  let url: string | null = null;
  try {
    url = URL.createObjectURL(new Blob([exportParticipationReceipt(receipt)], { type: "application/json;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "toonstudio-participation-receipt.json";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    const objectUrl = url;
    globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    return true;
  } catch {
    if (url) URL.revokeObjectURL(url);
    return false;
  }
}
