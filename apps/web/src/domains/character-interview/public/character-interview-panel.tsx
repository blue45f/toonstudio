/**
 * 캐릭터 인터뷰 공개 진입 표면.
 *
 * character-chat 공개 경계(`useCharacterChatEngine`)와 인터뷰 어댑터
 * (`createCharacterInterviewEngine`)를 결합해 다른 도메인이 단일 lazy import로
 * 캐릭터 인터뷰 패널을 장착할 수 있게 한다.
 */
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { useCharacterChatEngine } from "@/domains/character-chat/public/character-chat-engine";
import type { StudioStoryBible } from "@/domains/creator/public/story-bible";
import type { StudioStoryBibleNarrative } from "@/domains/creator/public/story-character-profile";

import { CharacterInterviewPanel } from "../CharacterInterviewPanel";
import { createCharacterInterviewEngine } from "../character-interview-engine";

export { CharacterInterviewPanel } from "../CharacterInterviewPanel";

export interface ConnectedCharacterInterviewPanelProps {
  readonly bible: StudioStoryBible;
  readonly narrative: StudioStoryBibleNarrative;
  readonly initialCharacterId?: string;
  readonly onOpenCanonSheet?: (characterId: string) => void;
}

export function ConnectedCharacterInterviewPanel({
  bible,
  narrative,
  initialCharacterId,
  onOpenCanonSheet,
}: ConnectedCharacterInterviewPanelProps) {
  const navigate = useNavigate();
  const { engine: chatEngine, ready } = useCharacterChatEngine();
  const interviewEngine = useMemo(
    () => createCharacterInterviewEngine(chatEngine),
    [chatEngine],
  );

  return (
    <CharacterInterviewPanel
      bible={bible}
      narrative={narrative}
      engine={interviewEngine}
      ready={ready}
      initialCharacterId={initialCharacterId}
      onOpenCanonSheet={onOpenCanonSheet}
      onOpenAiSettings={() => navigate("/settings/ai")}
    />
  );
}
