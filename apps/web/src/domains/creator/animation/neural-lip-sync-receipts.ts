import { neuralLipSyncJobSchema, type NeuralLipSyncJob } from "./neural-lip-sync-repository";
import { neuralLipSyncText as t } from "./neural-lip-sync-input";

export interface NeuralLipSyncReceiptReservation { readonly key: string; readonly token: symbol }
const receipts = new Map<string, { reservation: NeuralLipSyncReceiptReservation; scope: string; job?: NeuralLipSyncJob }>();
const guard = (event: BeforeUnloadEvent) => { if (receipts.size) { event.preventDefault(); event.returnValue = ""; } };
let listening = false;
function synchronizeGuard() {
  if (typeof window === "undefined") return;
  if (receipts.size && !listening) { window.addEventListener("beforeunload", guard); listening = true; }
  if (!receipts.size && listening) { window.removeEventListener("beforeunload", guard); listening = false; }
}
/** 유료 접수 전에 공간을 예약한다. 저장되지 않은 요청 ID를 다른 요청 때문에 퇴거시키지 않는다. */
export function reserveNeuralLipSyncReceipt(scope: string, id: string): NeuralLipSyncReceiptReservation {
  const key = JSON.stringify([scope, id]);
  if (receipts.has(key) || receipts.size >= 64) throw new Error(t("저장 대기 중인 접수 기록을 먼저 복구해 주세요. 새 요청은 보내지 않았어요.", "Recover pending submission receipts first. No new request was sent."));
  const reservation = { key, token: Symbol() }; receipts.set(key, { reservation, scope }); synchronizeGuard(); return reservation;
}
export function retainNeuralLipSyncReceipt(reservation: NeuralLipSyncReceiptReservation, input: NeuralLipSyncJob): void {
  const slot = receipts.get(reservation.key); const job = neuralLipSyncJobSchema.parse(input);
  if (!slot || slot.reservation.token !== reservation.token || reservation.key !== JSON.stringify([job.scope, job.id]) || !job.providerRequestId) throw new Error("립싱크 접수 기록의 예약 범위가 다릅니다.");
  slot.job = job;
}
export function releaseNeuralLipSyncReceipt(reservation: NeuralLipSyncReceiptReservation): void {
  if (receipts.get(reservation.key)?.reservation.token !== reservation.token) return;
  receipts.delete(reservation.key); synchronizeGuard();
}
export function pendingNeuralLipSyncReceipts(scope: string) {
  return [...receipts.values()].flatMap((slot) => slot.scope === scope && slot.job ? [{ reservation: slot.reservation, job: slot.job }] : []);
}
