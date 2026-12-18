import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";

import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import type { SpaceToastTone } from "./hud/use-space-toasts";

import {
  sanitizeStudioPresenceBubble,
  STUDIO_PRESENCE_BUBBLE_TTL_MS,
  type StudioVirtualSpacePresenceController,
  type StudioVirtualSpaceSnapshot,
} from "./studio-virtual-space-presence";
import {
  appendStudioChatMessage,
  maskStudioChatProfanity,
  studioChatBubbleDurationMs,
  type StudioVirtualSpaceChatBubble,
  type StudioVirtualSpaceChatMessage,
  type StudioVirtualSpaceChatScope,
} from "./studio-virtual-space-chat";

/**
 * 말풍선 채팅은 컨트롤러를 통해 상대에게 보낸다. 개인 공간에 한해서 내 말만 로컬에 남긴다.
 */
export function useStudioSpaceChat(input: {
  readonly snapshot: StudioVirtualSpaceSnapshot;
  readonly setSnapshot: Dispatch<SetStateAction<StudioVirtualSpaceSnapshot>>;
  readonly controllerRef: RefObject<StudioVirtualSpacePresenceController | null>;
  readonly nickname: string;
  readonly allowLocalEcho: boolean;
  readonly notify: (text: string, tone: SpaceToastTone) => void;
}) {
  const { snapshot, setSnapshot, controllerRef, nickname, allowLocalEcho, notify } = input;
  const [chatOpen, setChatOpen] = useState(false);
  // 개인 공간에서만 내 말이 로그와 말풍선에 남는다.
  const [localChatMessages, setLocalChatMessages] = useState<readonly StudioVirtualSpaceChatMessage[]>([]);
  const [localSelfChatBubble, setLocalSelfChatBubble] = useState<StudioVirtualSpaceChatBubble | null>(null);
  const localChatBubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localBubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (localChatBubbleTimerRef.current !== null) globalThis.clearTimeout(localChatBubbleTimerRef.current);
  }, []);
  useEffect(() => () => {
    if (localBubbleTimerRef.current !== null) globalThis.clearTimeout(localBubbleTimerRef.current);
  }, []);
  const chatSnapshot: StudioVirtualSpaceSnapshot = snapshot.direct ? snapshot : {
    ...snapshot,
    chatMessages: localChatMessages,
    chatBubbles: [],
    selfChatBubble: localSelfChatBubble,
    peerTyping: [],
  };
  const chatTypingNames = snapshot.peerTyping
    .map((typing) => snapshot.peers.find((peer) => peer.participant.sessionId === typing.sessionId)?.participant.displayName)
    .filter((name): name is string => Boolean(name));
  const onUnavailable = useCallback(() => {
    notify(frozenStatus2Text("studio.frozenStatus2.live.chatSendFailed", "채팅 메시지를 보내지 못했어요. 연결 상태를 확인해 주세요."), "warn");
  }, [notify]);
  const sendSpaceChat = useCallback((scope: StudioVirtualSpaceChatScope, text: string) => {
    const controller = controllerRef.current;
    if (controller) {
      const sent = controller.sendChat(scope, text, !allowLocalEcho);
      if (!sent && !allowLocalEcho) onUnavailable();
      return sent;
    }
    if (!allowLocalEcho) { onUnavailable(); return false; }
    const sanitized = sanitizeStudioPresenceBubble(text);
    if (!sanitized) return false;
    const masked = maskStudioChatProfanity(sanitized);
    const now = Date.now();
    const duration = studioChatBubbleDurationMs(masked);
    setLocalChatMessages((current) => appendStudioChatMessage(current, {
      id: `local:${now}`, sessionId: "self", displayName: nickname, scope, text: masked, at: now, self: true,
    }));
    setLocalSelfChatBubble({ sessionId: "self", text: masked, expiresAt: now + duration });
    if (localChatBubbleTimerRef.current !== null) globalThis.clearTimeout(localChatBubbleTimerRef.current);
    localChatBubbleTimerRef.current = globalThis.setTimeout(() => setLocalSelfChatBubble(null), duration);
    return true;
  }, [allowLocalEcho, controllerRef, nickname, onUnavailable]);
  const sendSpaceChatTyping = useCallback((scope: StudioVirtualSpaceChatScope, typing: boolean) => {
    controllerRef.current?.setChatTyping(scope, typing);
  }, [controllerRef]);
  // 말풍선 채팅: 컨트롤러가 있으면 presence로 보내고, 없으면(개인 공간)
  // 로컬 스냅샷에만 띄운 뒤 TTL이 지나면 지운다 — 리액션의 폴백 패턴과 같다.
  const sendChatMessage = useCallback((text: string) => {
    const controller = controllerRef.current;
    if (controller) {
      controller.setBubbleText(text);
      setSnapshot(controller.snapshot());
      return;
    }
    setSnapshot((current) => ({ ...current, self: Object.freeze({ ...current.self, bubble: text }) }));
    if (localBubbleTimerRef.current !== null) globalThis.clearTimeout(localBubbleTimerRef.current);
    localBubbleTimerRef.current = globalThis.setTimeout(() => {
      localBubbleTimerRef.current = null;
      if (!controllerRef.current) {
        setSnapshot((current) => ({ ...current, self: Object.freeze({ ...current.self, bubble: undefined }) }));
      }
    }, STUDIO_PRESENCE_BUBBLE_TTL_MS);
  }, [controllerRef, setSnapshot]);
  const setChatTyping = useCallback((typing: boolean) => {
    // 말풍선 입력의 타이핑 신호는 W-1 채팅 패킷 설계(setChatTyping, 근처 범위)를 그대로 쓴다.
    controllerRef.current?.setChatTyping("nearby", typing);
  }, [controllerRef]);

  return {
    chatOpen,
    setChatOpen,
    chatSnapshot,
    chatTypingNames,
    sendSpaceChat,
    sendSpaceChatTyping,
    sendChatMessage,
    setChatTyping,
  };
}
