import { installStudioUnloadGuard, type StudioUnloadGuardTarget } from "../workspace/unsaved-work-guard";
import type { MotionDialogueScope, MotionDialogueWaveResult } from "./motion-dialogue-device-store";

interface RecoveryReservation { readonly scope: MotionDialogueScope; readonly fingerprint: string; readonly token: symbol }
interface RecoverySlot extends RecoveryReservation { readonly result: MotionDialogueWaveResult | null }
const MAX_RECOVERY_SLOTS = 4;

/** 현재 탭의 마지막 안전망. 회차당 1건·전체 4건이며 미저장 유료 결과를 자동 퇴출하지 않는다. */
export function createMotionDialogueRecoveryStore(target: StudioUnloadGuardTarget | null = null) {
  const slots = new Map<string, RecoverySlot>();
  const listeners = new Set<() => void>();
  let revision = 0;
  let removeGuard: (() => void) | null = null;
  const key = (scope: MotionDialogueScope) => JSON.stringify([scope.ownerId, scope.episodeId]);
  const changed = () => {
    const pending = [...slots.values()].some((slot) => slot.result !== null);
    if (target && pending && !removeGuard) removeGuard = installStudioUnloadGuard({ target, hasUnsavedWork: () => [...slots.values()].some((slot) => slot.result !== null) });
    if (!pending && removeGuard) { removeGuard(); removeGuard = null; }
    revision += 1;
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getRevision: () => revision,
    read: (scope: MotionDialogueScope) => slots.get(key(scope)) ?? null,
    hasCapacity: () => slots.size < MAX_RECOVERY_SLOTS,
    reserve(scope: MotionDialogueScope, fingerprint: string): RecoveryReservation | null {
      if (slots.has(key(scope)) || slots.size >= MAX_RECOVERY_SLOTS) return null;
      const reservation = { scope: { ...scope }, fingerprint, token: Symbol("dialogue-recovery") };
      slots.set(key(scope), { ...reservation, result: null }); changed(); return reservation;
    },
    retain(reservation: RecoveryReservation, result: MotionDialogueWaveResult): void {
      const slot = slots.get(key(reservation.scope));
      if (!slot || slot.token !== reservation.token || slot.fingerprint !== result.fingerprint) throw new Error("Dialogue recovery reservation is missing");
      // 이미 인코딩된 WAV만 유지한다. 회차마다 큰 Float32 PCM 사본을 붙잡지 않는다.
      slots.set(key(reservation.scope), { ...slot, result: { fingerprint: result.fingerprint, blob: result.blob,
        generatedClipCount: result.generatedClipCount, overrunClipIds: result.overrunClipIds } }); changed();
    },
    releaseReservation(reservation: RecoveryReservation): void {
      const slot = slots.get(key(reservation.scope));
      if (slot?.token === reservation.token && slot.result === null) { slots.delete(key(reservation.scope)); changed(); }
    },
    clear(scope: MotionDialogueScope, fingerprint: string, expectedBlob: Blob): void {
      const slot = slots.get(key(scope));
      // 이전 저장 재시도가 늦게 완료돼도 같은 지문의 새 유료 결과·예약을 지우지 않는다.
      if (slot?.fingerprint === fingerprint && slot.result?.blob === expectedBlob) { slots.delete(key(scope)); changed(); }
    },
  };
}
export const motionDialogueRecoveryStore = createMotionDialogueRecoveryStore(typeof window === "undefined" ? null : window);
