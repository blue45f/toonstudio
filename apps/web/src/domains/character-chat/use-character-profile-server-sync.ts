/**
 * 로그인한 계정의 캐릭터 프로필을 서버에서 불러와 병합하는 진입 훅.
 *
 * 관리 화면뿐 아니라 목록·대화 화면으로 바로 들어와도 서버 프로필이
 * 보이게, 캐릭터 챗 화면들이 공통으로 쓴다. 계정당 한 번만 실행하고
 * 계정이 바뀌면 다시 실행한다.
 */
import { useEffect, useRef } from "react";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";

import {
  useCharacterChatHydrated,
  useCharacterChatStore,
} from "./character-chat-store";

export function useCharacterProfileServerSync(): void {
  const actorId = useAuthActorId();
  const hydrated = useCharacterChatHydrated();
  const syncProfilesFromServer = useCharacterChatStore(
    (state) => state.syncProfilesFromServer,
  );
  const syncedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!hydrated || !actorId) return;
    if (syncedForRef.current === actorId) return;
    syncedForRef.current = actorId;
    void syncProfilesFromServer();
  }, [actorId, hydrated, syncProfilesFromServer]);
}
