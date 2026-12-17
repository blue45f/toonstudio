import { useEffect, useState } from "react";

import { readStudioRecentWork, type StudioRecentServerWork } from "../offline/studio-recent-owner-work";

/** 계정 전환이나 재연결 때마다 현재 편집 권한을 다시 확인한 링크만 반환한다. */
export function useStudioRecentOwnerWork(actorId: string | null): StudioRecentServerWork | null {
  const [confirmed, setConfirmed] = useState<{ actorId: string; recent: StudioRecentServerWork } | null>(null);
  useEffect(() => {
    if (!actorId) {
      setConfirmed(null);
      return;
    }
    let request: AbortController | undefined;
    const refresh = () => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      // 재확인 중에는 같은 계정의 기존 확인 결과를 유지한다. 탭 복귀마다 비우면
      // 서버 원고만 있는 사용자의 홈이 첫 방문 화면으로 깜빡인다. 응답이 실제로
      // 비어 있으면 그때 지우고, 계정이 바뀌면 반환부에서 걸러진다.
      void readStudioRecentWork(actorId, signal).then(recent => {
        if (signal.aborted) return;
        setConfirmed(recent ? { actorId, recent } : null);
      }).catch(() => { /* 기기 이력이나 현재 편집 권한을 확인할 수 없으면 링크를 숨긴다. */ });
    };
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      request?.abort();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [actorId]);
  return confirmed && confirmed.actorId === actorId ? confirmed.recent : null;
}
