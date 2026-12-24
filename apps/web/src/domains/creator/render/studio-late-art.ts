/**
 * 캔버스의 노드가 그릴 것을 늦게 받는 중인 일. 컷의 배경 그림, 무늬 타일, 손그림 도형 엔진이 여기에 든다.
 *
 * 도착하기 전에는 배경 없는 컷, 단색으로 채운 면, 곧은 도형으로 그려지고 노드는 그 사실을 알리지 않는다. 무대를 그림으로 뜨는 쪽이 기다려야 한다.
 */
interface LateArt { readonly elementId: string | undefined }
const arriving = new Set<LateArt>();
const waiting = new Set<() => void>();

/**
 * 받기 시작했다고 알린다. 돌려준 함수는 받았거나, 받지 못했거나, 더 필요 없을 때 부른다.
 * `elementId`를 적으면 그 요소를 뜨는 쪽만 기다린다. 화면에 있는 다른 페이지의 그림 때문에 늦어지지 않는다.
 */
export function expectStudioLateArt(elementId?: string): () => void {
  const art: LateArt = { elementId };
  arriving.add(art);
  return () => {
    if (arriving.delete(art)) for (const check of [...waiting]) check();
  };
}

/** `elementIds`에 그릴 것이 모두 도착하기를 `limitMs`까지 기다린다. 기다렸으면 true다. 끝내 오지 않으면 그때 모습으로 뜬다. */
export async function waitForStudioLateArt(elementIds: ReadonlySet<string>, limitMs: number, signal: AbortSignal): Promise<boolean> {
  const isArriving = () => [...arriving].some(({ elementId }) => elementId === undefined || elementIds.has(elementId));
  if (signal.aborted || !isArriving()) return false;
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      waiting.delete(check);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const check = () => { if (!isArriving()) finish(); };
    const timer = setTimeout(finish, limitMs);
    waiting.add(check);
    signal.addEventListener("abort", finish, { once: true });
  });
  return true;
}
