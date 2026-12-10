/**
 * 모션 웹툰 자막 패널의 "기기 안 전사"(REA 15회차). API 키 없이 이 브라우저에서 Whisper base로 오디오를 전사해 대사로 넣는다.
 *
 * 설명·내려받기 크기·정확도·기기 상한 → 파일·오디오 언어·화자 → 언어 안내 → [실행]/[취소] → (메모리가 적은 기기의 확인)
 * → 진행(role=status, progress) → 결과(role=status) 또는 오류(role=alert). 상태와 동작은 useMotionWebtoonOnDeviceTranscription이
 * 맡고 이 컴포넌트는 그리기만 한다. 오디오 언어는 자동으로 알아내지 않으므로 처음에는 비워 두고 사용자가 고른다.
 */
import { useEffect, useState, type JSX } from "react";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS } from "../motion-webtoon-transcription";

import { MOTION_WEBTOON_ASR_LIMITS } from "./motion-webtoon-transcription-audio";
import {
  MOTION_WEBTOON_WHISPER_ENGINE_MB,
  MOTION_WEBTOON_WHISPER_MODEL_MB,
  type MotionWebtoonWhisperLanguage,
} from "./motion-webtoon-whisper-model";
import {
  MOTION_WEBTOON_ASR_ERROR_COPY,
  useMotionWebtoonOnDeviceTranscription,
  type MotionWebtoonAsrState,
} from "./useMotionWebtoonOnDeviceTranscription";

import type { MotionEpisode } from "../motion-webtoon-model";

import "./motion-webtoon-asr-i18n";

export interface MotionWebtoonOnDeviceTranscriptionProps {
  readonly episode: MotionEpisode;
  readonly onEpisodeChange: (episode: MotionEpisode) => void;
}

const ACCEPT = [...MOTION_WEBTOON_TRANSCRIPTION_AUDIO_EXTENSIONS].map((extension) => `.${extension}`).join(",");
const BYTES_PER_MB = 1024 * 1024;

type FailedState = Extract<MotionWebtoonAsrState, { readonly phase: "failed" }>;

/** 오류 문구 표의 (키, 기본 문구)와 자리표시 값. */
function failureCopy(state: FailedState): { readonly key: string; readonly ko: string; readonly values: Readonly<Record<string, string | number>> } {
  if (state.failure === "modelLoad" && state.status !== undefined) {
    const [key, ko] = MOTION_WEBTOON_ASR_ERROR_COPY.modelLoadStatus;
    return { key, ko, values: { status: state.status } };
  }
  const [key, ko] = MOTION_WEBTOON_ASR_ERROR_COPY[state.failure];
  const detail = state.detail ?? {};
  const values: Record<string, string | number> = {};
  if (detail.maxMb !== undefined) values.mb = detail.maxMb;
  if (detail.maxMinutes !== undefined) values.minutes = detail.maxMinutes;
  if (detail.actualMinutes !== undefined) values.actual = detail.actualMinutes;
  return { key, ko, values };
}

export function MotionWebtoonOnDeviceTranscription({ episode, onEpisodeChange }: MotionWebtoonOnDeviceTranscriptionProps): JSX.Element {
  const t = useT();
  const bilingual = useBilingual("motion-webtoon");
  const asr = useMotionWebtoonOnDeviceTranscription({ episode, onEpisodeChange });
  const { state, busy } = asr;
  const [file, setFile] = useState<File | null>(null);
  const [fileEpoch, setFileEpoch] = useState(0);
  const [language, setLanguage] = useState<MotionWebtoonWhisperLanguage | "">("");
  const [speakerId, setSpeakerId] = useState<string | null>(null);

  const characters = episode.characters;
  const effectiveSpeakerId = speakerId && characters.some((character) => character.id === speakerId)
    ? speakerId
    : characters[0]?.id ?? null;
  const limit = MOTION_WEBTOON_ASR_LIMITS[asr.deviceClass];
  const minutes = limit.maxSeconds / 60;
  const mb = Math.round(limit.maxBytes / BYTES_PER_MB);
  const progressLabel = t("studio.motionWebtoonAsr.progressLabel", "전사 진행률");

  // 전사한 대사를 넣었으면 같은 파일로 다시 넣지 않게 파일 입력을 비운다(기존 Groq 전사와 같은 동작).
  useEffect(() => {
    if (state.phase !== "done") return;
    setFile(null);
    setFileEpoch((epoch) => epoch + 1);
  }, [state]);

  const run = () => {
    if (!file || !language || !effectiveSpeakerId) return;
    asr.start({ file, language, speakerId: effectiveSpeakerId });
  };

  let stageLine: string | null = null;
  let progress: { readonly value?: number; readonly max?: number } | null = null;
  if (state.phase === "decode") {
    stageLine = t("studio.motionWebtoonAsr.stage.decode", "오디오를 읽는 중…");
    progress = {};
  } else if (state.phase === "download") {
    const percent = Math.floor(state.fraction * 100);
    stageLine = t("studio.motionWebtoonAsr.stage.download", { percent }, "음성 인식 모델을 내려받는 중… {percent}%");
    progress = { value: percent, max: 100 };
  } else if (state.phase === "session") {
    stageLine = t("studio.motionWebtoonAsr.stage.session", "음성 인식을 준비하는 중… 처음에는 실행 엔진을 받느라 더 걸릴 수 있어요.");
    progress = {};
  } else if (state.phase === "transcribe") {
    const { done, total } = state;
    stageLine = t("studio.motionWebtoonAsr.stage.transcribe", { done, total }, "음성을 글로 옮기는 중… {done}/{total} 구간");
    progress = { value: done, max: Math.max(1, total) };
  }

  let resultLine: string | null = null;
  if (state.phase === "done") {
    const { applied, skipped, filtered, seconds } = state;
    const parts = [
      applied > 0
        ? t("studio.motionWebtoonAsr.applied", { count: applied, seconds }, "전사한 대사 {count}개를 자막에 넣었어요({seconds}초). 틀린 곳이 있을 수 있으니 확인해 고쳐 주세요.")
        : t("studio.motionWebtoonAsr.appliedNone", "회차 길이 안에 넣을 대사가 없었어요. 회차 길이와 오디오 길이를 확인해 주세요."),
    ];
    if (skipped > 0) parts.push(t("studio.motionWebtoonAsr.skipped", { count: skipped }, "회차 길이를 벗어난 구간 {count}개는 넣지 않았어요."));
    if (filtered > 0) parts.push(t("studio.motionWebtoonAsr.filtered", { count: filtered }, "글자가 없거나 같은 말이 되풀이된 구간 {count}개는 넣지 않았어요."));
    resultLine = parts.join(" ");
  } else if (state.phase === "empty") {
    const { filtered } = state;
    const parts = [t("studio.motionWebtoonAsr.empty", "인식된 대사가 없어요. 말소리가 들어 있는지와 오디오 언어를 확인한 뒤 다시 시도해 주세요.")];
    if (filtered > 0) parts.push(t("studio.motionWebtoonAsr.filtered", { count: filtered }, "글자가 없거나 같은 말이 되풀이된 구간 {count}개는 넣지 않았어요."));
    resultLine = parts.join(" ");
  } else if (state.phase === "cancelled") {
    resultLine = t("studio.motionWebtoonAsr.cancelled", "전사를 취소했어요. 기존 대사는 그대로예요.");
  }

  const failure = state.phase === "failed" ? failureCopy(state) : null;

  return (
    <section className="mw-transcribe-ondevice">
      <p className="mw-empty-desc">
        {t("studio.motionWebtoonAsr.summary", "API 키 없이 이 브라우저에서 음성 인식 모델(Whisper base)을 돌려, 녹음한 나레이션·대사를 시간에 맞는 대사로 넣어요. 오디오는 기기를 떠나지 않아요.")}
      </p>
      <p className="mw-empty-hint">
        {t("studio.motionWebtoonAsr.download", { mb: MOTION_WEBTOON_WHISPER_MODEL_MB, engineMb: MOTION_WEBTOON_WHISPER_ENGINE_MB }, "처음 한 번 모델 약 {mb}MB와 실행 엔진 약 {engineMb}MB를 내려받아요. 보통 다음부터는 다시 받지 않아요.")}{" "}
        {t("studio.motionWebtoonAsr.accuracy", "공개 시험(FLEURS 한국어)에서 원본 모델의 단어 오류율은 약 28%예요. 이름·고유명사는 자주 틀리니 넣은 대사를 꼭 확인해 고쳐 주세요.")}{" "}
        {t("studio.motionWebtoonAsr.limits", { minutes, mb }, "이 기기에서는 한 번에 {minutes}분, {mb}MB까지 전사할 수 있어요. 기존 대사는 지우지 않고 새 대사를 더해요.")}
      </p>
      <div className="mw-fieldrow">
        <label className="mw-field">
          <span>{t("studio.motionWebtoonAsr.fileLabel", "오디오 파일")}</span>
          <input
            key={fileEpoch}
            type="file"
            accept={ACCEPT}
            disabled={busy}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              asr.reset();
            }}
          />
        </label>
        <label className="mw-field">
          <span>{t("studio.motionWebtoonAsr.languageLabel", "오디오 언어")}</span>
          <select
            value={language}
            disabled={busy}
            onChange={(event) => setLanguage(event.target.value === "en" ? "en" : event.target.value === "ko" ? "ko" : "")}
          >
            <option value="" disabled>
              {t("studio.motionWebtoonAsr.language.placeholder", "언어를 골라 주세요")}
            </option>
            <option value="ko">{t("studio.motionWebtoonAsr.language.ko", "한국어")}</option>
            <option value="en">{t("studio.motionWebtoonAsr.language.en", "영어")}</option>
          </select>
        </label>
        <label className="mw-field">
          <span>{t("studio.motionWebtoonAsr.speakerLabel", "전사 대사를 맡을 캐릭터")}</span>
          <select value={effectiveSpeakerId ?? ""} disabled={busy} onChange={(event) => setSpeakerId(event.target.value)}>
            {characters.map((character) => (
              <option key={character.id} value={character.id}>
                {bilingual(character.nameKo, character.nameEn)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mw-empty-hint">
        {t("studio.motionWebtoonAsr.languageHint", "언어를 자동으로 알아내지 않아요. 오디오에서 말하는 언어를 골라 주세요.")}
      </p>

      {state.phase === "confirm" ? (
        <>
          <p role="status" className="mw-empty-hint">
            {t("studio.motionWebtoonAsr.constrained", "이 기기는 메모리가 적어 전사가 느리거나 탭이 다시 열릴 수 있어요. 계속할까요?")}
          </p>
          <div className="mw-caption-actions">
            <button type="button" className="mw-btn mw-btn-small" onClick={asr.confirm}>
              {t("studio.motionWebtoonAsr.continue", "계속")}
            </button>
            <button type="button" className="mw-btn mw-btn-small" onClick={asr.cancel}>
              {t("studio.motionWebtoonAsr.cancel", "취소")}
            </button>
          </div>
        </>
      ) : (
        <div className="mw-caption-actions">
          {busy ? (
            <button type="button" className="mw-btn mw-btn-small" onClick={asr.cancel}>
              {t("studio.motionWebtoonAsr.cancel", "취소")}
            </button>
          ) : (
            <button
              type="button"
              className="mw-btn mw-btn-small"
              disabled={!file || !language || !effectiveSpeakerId}
              onClick={run}
            >
              {t("studio.motionWebtoonAsr.run", "이 기기에서 전사해 자막 만들기")}
            </button>
          )}
        </div>
      )}

      {stageLine !== null && progress !== null ? (
        <>
          <p role="status" aria-live="polite" className="mw-empty-hint">{stageLine}</p>
          <progress className="mw-export-progress" aria-label={progressLabel} value={progress.value} max={progress.max} />
        </>
      ) : null}
      {resultLine !== null ? <p role="status" className="mw-empty-hint">{resultLine}</p> : null}
      {failure ? <p role="alert" className="mw-empty-hint">{t(failure.key, failure.values, failure.ko)}</p> : null}
    </section>
  );
}
