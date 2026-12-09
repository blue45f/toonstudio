import { generatedVideoJobSchema, type GeneratedVideoProviderJob } from "./generated-video-provider";

export interface GeneratedVideoReceiptReservation { readonly key: string; readonly token: symbol }
interface ReceiptSlot { readonly reservation: GeneratedVideoReceiptReservation; readonly scope: string; readonly id: string; job: GeneratedVideoProviderJob | null }
const slots = new Map<string, ReceiptSlot>();
const LIMIT = 64;
let guardWindow: Window | null = null;
const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
function updateGuard() {
  if (slots.size && !guardWindow && typeof window !== "undefined") { guardWindow = window; guardWindow.addEventListener("beforeunload", guard); }
  if (!slots.size && guardWindow) { guardWindow.removeEventListener("beforeunload", guard); guardWindow = null; }
}
/** 유료 호출 전에 자리부터 확보한다. 미저장 영수증은 자동 제거하거나 다른 계정에 공개하지 않는다. */
export function reserveGeneratedVideoReceipt(scope: string, id: string): GeneratedVideoReceiptReservation {
  const key = JSON.stringify([scope, id]);
  if (slots.has(key) || slots.size >= LIMIT) throw new Error("아직 기기에 기록하지 못한 영상 접수 영수증이 있어요. 저장을 복구한 뒤 새 생성을 시작해 주세요.");
  const reservation = { key, token: Symbol("video-receipt") };
  slots.set(key, { reservation, scope, id, job: null }); updateGuard(); return reservation;
}
export function retainGeneratedVideoReceipt(reservation: GeneratedVideoReceiptReservation, input: GeneratedVideoProviderJob): void {
  const job = generatedVideoJobSchema.parse(input); const slot = slots.get(reservation.key);
  if (!slot || slot.reservation.token !== reservation.token || slot.scope !== job.scope || slot.id !== job.id || !job.providerRequestId) throw new Error("영상 접수 영수증의 보관 범위가 달라졌습니다.");
  slot.job = job;
}
export function releaseGeneratedVideoReceipt(reservation: GeneratedVideoReceiptReservation): void {
  if (slots.get(reservation.key)?.reservation.token !== reservation.token) return;
  slots.delete(reservation.key); updateGuard();
}
export function pendingGeneratedVideoReceipts(scope: string): readonly { reservation: GeneratedVideoReceiptReservation; job: GeneratedVideoProviderJob }[] {
  return [...slots.values()].flatMap((slot) => slot.scope === scope && slot.job ? [{ reservation: slot.reservation, job: generatedVideoJobSchema.parse(slot.job) }] : []);
}
