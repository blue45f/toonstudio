/**
 * 모션 웹툰 자막 패널의 오디오 전사 섹션.
 *
 * 기본 경로는 API 키 없이 이 브라우저에서 도는 기기 안 전사(REA 15회차, on-device-asr)다. 본인 Groq 키 전사는 운영 CSP가
 * api.groq.com을 허용할 때만(GROQ_TRANSCRIPTION_UI_ALLOWED) 키가 있으면 접힌 선택 블록으로 함께 보인다.
 * 어느 쪽이든 전사 결과는 기존 대사를 지우지 않고 컷 타임라인에 대사 초안으로 들어간다.
 */

import type { JSX } from "react";
import { useMemo } from "react";

import { useUserAi } from "@/shared/ai/user-ai-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CAPTION_UI_LABELS } from "./motion-webtoon-labels";
import type { MotionEpisode } from "./motion-webtoon-model";
import {
  GROQ_TRANSCRIPTION_UI_ALLOWED,
  resolveGroqTranscriptionRoute,
} from "./motion-webtoon-transcription";
import { MotionWebtoonGroqTranscriptionBlock } from "./MotionWebtoonGroqTranscriptionBlock";
import { MotionWebtoonOnDeviceTranscription } from "./on-device-asr/MotionWebtoonOnDeviceTranscription";

export interface MotionWebtoonTranscriptionSectionProps {
  readonly episode: MotionEpisode;
  readonly onEpisodeChange: (episode: MotionEpisode) => void;
}

const CL = CAPTION_UI_LABELS;

export function MotionWebtoonTranscriptionSection(
  props: MotionWebtoonTranscriptionSectionProps,
): JSX.Element {
  const t = useBilingual("motion-webtoon");
  // 훅 규칙: Groq 블록을 보이지 않을 때도 설정 구독은 늘 한다.
  const snapshot = useUserAi();
  const route = useMemo(
    () => (GROQ_TRANSCRIPTION_UI_ALLOWED ? resolveGroqTranscriptionRoute(snapshot.configuration) : null),
    [snapshot.configuration],
  );
  const characters = props.episode.characters;

  return (
    <div className="mw-transcribe">
      <h3>{t(CL.transcriptionTitle.titleKo, CL.transcriptionTitle.titleEn)}</h3>
      {characters.length === 0 ? (
        <p className="mw-empty-hint">
          {t(CL.transcriptionNoCharacters.titleKo, CL.transcriptionNoCharacters.titleEn)}
        </p>
      ) : (
        <>
          <MotionWebtoonOnDeviceTranscription
            episode={props.episode}
            onEpisodeChange={props.onEpisodeChange}
          />
          {route ? (
            <MotionWebtoonGroqTranscriptionBlock
              episode={props.episode}
              onEpisodeChange={props.onEpisodeChange}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
