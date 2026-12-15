import { STORY_COLOR_LIMITS, storyColorJobInputSources, storyColorResultReservation, storyColorSourcesBytes, type StoryColorJob, type StoryColorScope, type StoryColorSource } from "./story-color-model";
import { storyColorScopeKey } from "./story-color-storage";

interface Slot { readonly token: symbol; readonly key: string; readonly reservation: number; readonly sources: readonly StoryColorSource[]; active: boolean; job: StoryColorJob | null }
const slots = new Map<string, Slot>();
/** 먼저 예약하고 완료 원본은 저장 확인 전에 보관한다. 계정/프로젝트 전환으로 유료 결과를 잃지 않는다. */
export function reserveStoryColorRecovery(job: StoryColorJob, additionalBytes = 0): symbol {
  const id = job.snapshot.id; const known = slots.get(id); const key = storyColorScopeKey(job.snapshot.scope);
  if (known && known.key !== key) throw new Error("다른 계정의 채색 복구 슬롯이에요.");
  if (known?.active) throw new Error("다른 화면에서 같은 채색 작업을 처리하고 있어요.");
  const reservation = additionalBytes + (job.result ? job.result.bytes + (job.artifact?.blob.size ?? 0) : storyColorResultReservation(job.snapshot.source, job.snapshot.settings.mode, job.snapshot.settings.aiOutput) + (job.snapshot.settings.mode === "ai" ? STORY_COLOR_LIMITS.maxSourceBytes : 0));
  const other = [...slots].filter(([slotId]) => slotId !== id).map(([, slot]) => slot);
  if (other.length >= 4 || other.reduce((sum, slot) => sum + slot.reservation, 0) + reservation > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("다른 작업에 미저장 채색 결과가 있어요. 해당 계정·작품에서 저장 재시도나 다운로드를 먼저 완료해 주세요.");
  const allSources = [...other.flatMap(slot => slot.sources), ...storyColorJobInputSources(job.snapshot)];
  if (storyColorSourcesBytes(allSources) > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("미저장 결과의 원본 메모리 한도에 도달했어요. 기존 결과를 먼저 보관해 주세요.");
  const token = Symbol(id); slots.set(id, { token, key, reservation, sources: storyColorJobInputSources(job.snapshot), active: true, job: known?.job ?? null }); return token;
}
export function retainStoryColorRecovery(job: StoryColorJob, token: symbol): void {
  const slot = slots.get(job.snapshot.id); if (!slot || slot.token !== token) throw new Error("채색 원본의 복구 예약이 바뀌었어요.");
  if ((job.result?.bytes ?? 0) + (job.artifact?.blob.size ?? 0) > slot.reservation) throw new Error("채색 결과가 미리 예약한 보관 한도를 넘어요.");
  slot.job = { ...job, persisted: false };
}
export function savedStoryColorRecovery(job: StoryColorJob, token: symbol): void {
  const slot = slots.get(job.snapshot.id);
  if (slot?.token === token && slot.job?.artifact?.blob === job.artifact?.blob && slot.job?.result?.composite === job.result?.composite && slot.job?.result?.view?.composite === job.result?.view?.composite) slot.job = null;
}
export function releaseStoryColorRecovery(id: string, token: symbol): void { const slot = slots.get(id); if (slot?.token === token) { if (!slot.job) slots.delete(id); else slot.active = false; } }
export function readStoryColorRecovery(scope: StoryColorScope): readonly StoryColorJob[] { const key = storyColorScopeKey(scope); return [...slots.values()].flatMap(slot => slot.key === key && slot.job ? [slot.job] : []); }
export function discardStoryColorRecovery(scope: StoryColorScope, id: string, confirmed: boolean): void { const slot = slots.get(id); if (slot?.active) throw new Error("처리 중인 채색 복구 원본은 정리하지 않았어요."); if (confirmed && slot?.key === storyColorScopeKey(scope)) slots.delete(id); }
export function forgetVerifiedStoryColorRecovery(scope: StoryColorScope, job: StoryColorJob): void { const slot = slots.get(job.snapshot.id); if (!slot?.active && slot?.key === storyColorScopeKey(scope) && slot.job === job) slots.delete(job.snapshot.id); }
if (typeof window !== "undefined") window.addEventListener("beforeunload", event => { if ([...slots.values()].some(slot => slot.job)) { event.preventDefault(); event.returnValue = ""; } });
