/** DEV 전용 화면. 검증 상태와 초기화는 runtime helper가 소유하고 이 모듈은 컴포넌트만 내보낸다. */
import { useSyncExternalStore } from "react";
import { MemoryRouter } from "react-router-dom";

import { getAuthSession, getAuthUserId, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";

import { StudioCharacterQuickControls } from "../StudioCharacterQuickControls";
import {
  createCharacterImageEditBrowserHost, getCharacterImageEditBrowserSnapshot, subscribeCharacterImageEditBrowserFixture,
} from "./character-image-edit-browser-runtime";

const subscribeAuth = (listener: () => void) => {
  const onSession = () => listener(); authListeners.add(onSession);
  return () => { authListeners.delete(onSession); };
};

export function CharacterImageEditBrowserFixture() {
  const state = useSyncExternalStore(subscribeCharacterImageEditBrowserFixture, getCharacterImageEditBrowserSnapshot);
  const currentSession = useSyncExternalStore(subscribeAuth, getAuthSession);
  const host = createCharacterImageEditBrowserHost(state);
  const selected = host.selected;
  const auth: SessionContextValue = currentSession
    ? { data: currentSession, ready: true, status: "authenticated", update: async () => getAuthSession() }
    : { data: null, ready: true, status: "unauthenticated", update: async () => getAuthSession() };
  return <SessionContext.Provider value={auth}><MemoryRouter initialEntries={["/studio/canvas"]}>
    <main data-testid="character-image-edit-fixture" className="mx-auto min-h-screen w-full min-w-0 max-w-4xl space-y-4 bg-canvas p-3 text-fg [word-break:keep-all]">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">캐릭터 그림 수정 브라우저 검증</h1>
        <p className="text-sm leading-6 text-fg-2">실제 수정 UI와 픽셀 처리 · 고정 PNG 응답 · 문서 적용 수신 경계 검증</p>
        <p className="text-xs leading-5 text-fg-2">전체 Studio 저장소·Undo 및 외부 AI 생성 품질은 이 화면의 검증 범위에 포함되지 않아요.</p>
      </header>
      <section aria-label="캐릭터 수정 컨트롤" className="min-w-0"><StudioCharacterQuickControls host={host} /></section>
      <section aria-label="적용된 문서 이미지" className="grid min-w-0 gap-4 sm:grid-cols-2">
        {selected?.type === "image" ? <figure className="min-w-0 space-y-2">
          <figcaption className="text-sm font-semibold">현재 그림</figcaption>
          <img src={selected.src} alt="문서에 적용된 검증 캐릭터" className="h-[270px] w-full rounded-xl border border-line bg-card object-contain" />
        </figure> : null}
        {state.elements.filter((element) => element.type === "image" && element.id !== selected?.id).map((element) => element.type === "image"
          ? <figure key={element.id} className="min-w-0 space-y-2"><figcaption className="text-sm font-semibold">원본 백업 확인</figcaption>
            <img src={element.src} alt="숨김 백업에 보존된 원본 캐릭터" className="h-[270px] w-full rounded-xl border border-line bg-card object-contain" /></figure> : null)}
      </section>
      <p role="status" className="text-sm text-fg-2">적용 수신 {state.commitPages.length}회 · {getAuthUserId() === host.studioAuthUserId ? "처음 계정" : "변경된 계정"}</p>
    </main>
  </MemoryRouter></SessionContext.Provider>;
}
