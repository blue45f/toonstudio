/**
 * 한 문서의 녹화 조율 — 동시에 재생하는 영상은 하나, 붙어 있는 `<video>` 는 둘까지.
 * 셋째가 붙으려 하면 재생 중이 아닌 가장 오래된 것을 포스터로 되돌린다(누른 것은 늘 붙는다).
 */
interface FootageSlot {
  readonly id: string;
  readonly unmount: () => void;
  readonly pause: () => void;
}

export const FOOTAGE_MOUNT_LIMIT = 2;

const mounted: FootageSlot[] = [];
let playingId: string | null = null;

/** `<video>` 를 붙일 자리를 얻는다. 자리가 없으면 false(포스터 그대로). force 면 오래된 것을 내린다. */
export function requestFootageMount(slot: FootageSlot, force = false): boolean {
  if (mounted.some((entry) => entry.id === slot.id)) return true;
  if (mounted.length >= FOOTAGE_MOUNT_LIMIT) {
    const evictable = mounted.find((entry) => entry.id !== playingId);
    if (!force || !evictable) return false;
    releaseFootageMount(evictable.id);
    evictable.unmount();
  }
  mounted.push(slot);
  return true;
}

export function releaseFootageMount(id: string): void {
  const index = mounted.findIndex((entry) => entry.id === id);
  if (index >= 0) mounted.splice(index, 1);
  if (playingId === id) playingId = null;
}

/** 재생 자리를 가져온다. 다른 영상이 돌고 있으면 그것을 멈춘다. */
export function claimFootagePlayback(id: string): void {
  if (playingId && playingId !== id) mounted.find((entry) => entry.id === playingId)?.pause();
  playingId = id;
}

export function endFootagePlayback(id: string): void {
  if (playingId === id) playingId = null;
}

/** 시험용: 지금 붙어 있는 수와 재생 중인 것. */
export function footageCoordinatorSnapshot(): { readonly mounted: number; readonly playing: string | null } {
  return { mounted: mounted.length, playing: playingId };
}

/** 시험용: 처음으로 돌린다. */
export function resetFootageCoordinator(): void {
  mounted.splice(0, mounted.length);
  playingId = null;
}
