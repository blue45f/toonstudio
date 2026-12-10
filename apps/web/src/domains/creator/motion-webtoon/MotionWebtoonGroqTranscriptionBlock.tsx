/**
 * 모션 웹툰 자막 패널의 "본인 Groq 키로 전사(선택)" 블록(REA 15회차에 전사 섹션에서 옮김).
 *
 * 통합 AI 설정에 등록한 본인 Groq 키로 브라우저에서 Groq Whisper를 직접 부른다(BYOK). 기본 경로는 키 없는 기기 안
 * 전사이므로 접힌 <details>로 둔다. 운영 CSP가 api.groq.com을 허용하지 않는 동안에는 섹션이 이 블록을 그리지 않는다
 * (GROQ_TRANSCRIPTION_UI_ALLOWED). 오디오 언어는 자동 감지에 맡기지 않고 사용자가 고른 값을 multipart language로 보낸다.
 * 전사 결과는 기존 대사를 지우지 않고 컷 타임라인에 대사 초안으로 들어간다.
 */

import type { JSX } from "react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CAPTION_UI_LABELS } from "./motion-webtoon-labels";
import type { MotionEpisode } from "./motion-webtoon-model";
import {
  applyTranscriptionSegments,
  GroqTranscriptionError,
  MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS,
  transcribeAudioFileWithGroq,
  type GroqTranscriptionErrorCode,
} from "./motion-webtoon-transcription";

export interface MotionWebtoonGroqTranscriptionBlockProps {
  readonly episode: MotionEpisode;
  readonly onEpisodeChange: (episode: MotionEpisode) => void;
}

const CL = CAPTION_UI_LABELS;
const ACCEPT = [...MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS].map((extension) => `.${extension}`).join(",");

type TranscriptionUiState =
  | { readonly kind: "idle" }
  | { readonly kind: "running" }
  | { readonly kind: "error"; readonly code: GroqTranscriptionErrorCode }
  | { readonly kind: "empty" }
  | { readonly kind: "done"; readonly applied: number; readonly skipped: number };

function errorLabel(code: GroqTranscriptionErrorCode) {
  switch (code) {
    case "authentication":
      return CL.transcriptionErrorAuth;
    case "quota-exhausted":
      return CL.transcriptionErrorQuota;
    case "unsupported-format":
      return CL.transcriptionErrorFormat;
    case "too-large":
      return CL.transcriptionErrorTooLarge;
    case "empty-file":
      return CL.transcriptionErrorEmptyFile;
    case "network":
      return CL.transcriptionErrorNetwork;
    default:
      return CL.transcriptionErrorGeneric;
  }
}

export function MotionWebtoonGroqTranscriptionBlock(
  props: MotionWebtoonGroqTranscriptionBlockProps,
): JSX.Element {
  const t = useBilingual("motion-webtoon");
  const [file, setFile] = useState<File | null>(null);
  const [fileEpoch, setFileEpoch] = useState(0);
  const [language, setLanguage] = useState<"ko" | "en" | "">("");
  const [speakerId, setSpeakerId] = useState<string | null>(null);
  const [ui, setUi] = useState<TranscriptionUiState>({ kind: "idle" });

  const characters = props.episode.characters;
  const effectiveSpeakerId =
    speakerId && characters.some((character) => character.id === speakerId)
      ? speakerId
      : characters[0]?.id ?? null;
  const running = ui.kind === "running";

  const handleRun = async () => {
    if (!file || !language || !effectiveSpeakerId || running) return;
    setUi({ kind: "running" });
    try {
      const result = await transcribeAudioFileWithGroq(file, { language });
      if (result.segments.length === 0) {
        setUi({ kind: "empty" });
        return;
      }
      const applied = applyTranscriptionSegments(props.episode, result.segments, effectiveSpeakerId);
      if (applied.appliedCount > 0) {
        props.onEpisodeChange(applied.episode);
      }
      setUi({ kind: "done", applied: applied.appliedCount, skipped: applied.skippedCount });
      setFile(null);
      setFileEpoch((epoch) => epoch + 1);
    } catch (error) {
      if (error instanceof GroqTranscriptionError) {
        // 사용자가 취소한 경우만 조용히 대기 상태로 돌아간다.
        if (error.code === "aborted") {
          setUi({ kind: "idle" });
          return;
        }
        setUi({ kind: "error", code: error.code });
        return;
      }
      setUi({ kind: "error", code: "http-error" });
    }
  };

  return (
    <details className="mw-transcribe-groq">
      <summary className="min-h-11 cursor-pointer py-2.5">
        {t(CL.transcriptionGroqSummary.titleKo, CL.transcriptionGroqSummary.titleEn)}
      </summary>
      <p className="mw-empty-desc">{t(CL.transcriptionDesc.titleKo, CL.transcriptionDesc.titleEn)}</p>
      <div className="mw-fieldrow">
        <label className="mw-field">
          <span>{t(CL.transcriptionFileLabel.titleKo, CL.transcriptionFileLabel.titleEn)}</span>
          <input
            key={fileEpoch}
            type="file"
            accept={ACCEPT}
            disabled={running}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setUi({ kind: "idle" });
            }}
          />
        </label>
        <label className="mw-field">
          <span>{t(CL.transcriptionLanguageLabel.titleKo, CL.transcriptionLanguageLabel.titleEn)}</span>
          <select
            value={language}
            disabled={running}
            onChange={(event) => setLanguage(event.target.value === "en" ? "en" : event.target.value === "ko" ? "ko" : "")}
          >
            <option value="" disabled>
              {t(CL.transcriptionLanguagePlaceholder.titleKo, CL.transcriptionLanguagePlaceholder.titleEn)}
            </option>
            <option value="ko">{t(CL.transcriptionLanguageKo.titleKo, CL.transcriptionLanguageKo.titleEn)}</option>
            <option value="en">{t(CL.transcriptionLanguageEn.titleKo, CL.transcriptionLanguageEn.titleEn)}</option>
          </select>
        </label>
        <label className="mw-field">
          <span>
            {t(CL.transcriptionSpeakerLabel.titleKo, CL.transcriptionSpeakerLabel.titleEn)}
          </span>
          <select
            value={effectiveSpeakerId ?? ""}
            disabled={running}
            onChange={(event) => setSpeakerId(event.target.value)}
          >
            {characters.map((character) => (
              <option key={character.id} value={character.id}>
                {t(character.nameKo, character.nameEn)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mw-caption-actions">
        <button
          type="button"
          className="mw-btn mw-btn-small"
          disabled={!file || !language || !effectiveSpeakerId || running}
          onClick={() => void handleRun()}
        >
          {running
            ? t(CL.transcriptionRunning.titleKo, CL.transcriptionRunning.titleEn)
            : t(CL.transcriptionRun.titleKo, CL.transcriptionRun.titleEn)}
        </button>
      </div>

      {ui.kind === "running" ? (
        <p role="status" className="mw-empty-hint">
          {t(CL.transcriptionRunning.titleKo, CL.transcriptionRunning.titleEn)}
        </p>
      ) : null}
      {ui.kind === "error" ? (
        <p role="alert" className="mw-empty-hint">
          {t(errorLabel(ui.code).titleKo, errorLabel(ui.code).titleEn)}
        </p>
      ) : null}
      {ui.kind === "empty" ? (
        <p role="status" className="mw-empty-hint">
          {t(CL.transcriptionEmpty.titleKo, CL.transcriptionEmpty.titleEn)}
        </p>
      ) : null}
      {ui.kind === "done" ? (
        <p role="status" className="mw-empty-hint">
          {ui.applied > 0
            ? t(
                CL.transcriptionApplied.titleKo.replace("{count}", String(ui.applied)),
                CL.transcriptionApplied.titleEn.replace("{count}", String(ui.applied)),
              )
            : null}
          {ui.skipped > 0
            ? ` ${t(
                CL.transcriptionSkippedPart.titleKo.replace("{count}", String(ui.skipped)),
                CL.transcriptionSkippedPart.titleEn.replace("{count}", String(ui.skipped)),
              )}`
            : null}
        </p>
      ) : null}
    </details>
  );
}
