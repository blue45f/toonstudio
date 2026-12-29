/**
 * 3D 뷰포트 프레임 시간(ms) 인스턴스별 외부 저장소.
 *
 * 모듈 전역 싱글턴 대신 편집기 세션마다 하나씩 생성해 동시 마운트된 BG3D 편집기나
 * StrictMode 재마운트가 서로의 계측값을 덮어쓰거나 초기화하지 않도록 격리한다.
 */
export type Bg3dFrameTimeListener = () => void;

export interface Bg3dFrameTimeStore {
  subscribe: (listener: Bg3dFrameTimeListener) => () => void;
  getSnapshot: () => number | null;
  setFrameTimeMs: (value: number | null) => void;
}

export function createBg3dFrameTimeStore(initial: number | null = null): Bg3dFrameTimeStore {
  let current: number | null = initial;
  const listeners = new Set<Bg3dFrameTimeListener>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return current;
    },
    setFrameTimeMs(value) {
      const normalized = value !== null && Number.isFinite(value) ? value : null;
      if (Object.is(current, normalized)) return;
      current = normalized;
      for (const listener of listeners) listener();
    },
  };
}
