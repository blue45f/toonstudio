/**
 * 내 화면에서만 숨긴 레이어(«나만 숨기기», «이 레이어만 보기»)를 뺀 채, 지금 보이는 대로 뜨는 중인지.
 *
 * 둘은 내 화면만 바꾸고 원고에는 남지 않는다. 그래서 내보내기와 저장은 따로 정하지 않아도 원고대로 그리고, 보이는 대로 떠야 하는 일만 여기에 적는다.
 */
let taking = 0;
const listeners = new Set<() => void>();
const announce = (): void => { for (const listener of listeners) listener(); };

export function subscribeStudioAsSeenPicture(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const isTakingStudioAsSeenPicture = (): boolean => taking > 0;

/** 보이는 대로 떠야 하는 일을 감싼다. */
export async function takeStudioPictureAsSeen<Result>(take: () => Promise<Result>): Promise<Result> {
  taking += 1;
  announce();
  try {
    return await take();
  } finally {
    taking -= 1;
    announce();
  }
}
