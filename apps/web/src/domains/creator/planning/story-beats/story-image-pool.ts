/**
 * 원본 해독과 렌더 버퍼가 겹치는 동안 메모리 여유가 작은 기기에서는 새 요청을 줄인다.
 * 지원하지 않는 브라우저는 기존 상한을 사용한다. 메모리 정보는 보관하거나 전송하지 않는다.
 */
export function storyImageParallelism(memoryGiB: unknown): number {
  if (typeof memoryGiB !== "number" || !Number.isFinite(memoryGiB) || memoryGiB <= 0) return 3;
  if (memoryGiB <= 2) return 1;
  return memoryGiB <= 4 ? 2 : 3;
}

export async function runStoryImagePool<T>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const memory = typeof navigator !== "undefined" && "deviceMemory" in navigator
    ? navigator.deviceMemory : undefined;
  let index = 0;
  const workers = Math.min(storyImageParallelism(memory), items.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (!signal.aborted && index < items.length) {
      const item = items[index++];
      if (item !== undefined) await work(item);
    }
  }));
}
