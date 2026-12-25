/**
 * Speaker roster and pronunciation dictionary sections for `PromoVoiceDirector.tsx`.
 * Contains zero status-i18n keys; all `studio.frozenStatus4.*` calls stay in `PromoVoiceDirector.tsx`.
 */

import { Mic } from "lucide-react";

import { naturalSpeechVoiceKey } from "../../../shared/lib/natural-browser-speech";
import { PROMO_VOICE_PRESETS } from "./promo-voice-director";

import type {
  PromoPronunciation,
  PromoVoiceGender,
  PromoVoicePresetId,
  PromoVoiceSpeaker,
  PromoVoiceStudio,
} from "./promo-voice-studio-model";

const GENDER_LABELS: Record<PromoVoiceGender, string> = {
  female: "여성 음색 우선",
  male: "남성 음색 우선",
  neutral: "자동 선택",
};

export function PromoVoiceSpeakersSection({
  studio,
  disabled,
  selectableVoices,
  onlineVoiceCount,
  allowOnlineVoices,
  onAllowOnlineVoicesChange,
  onAddSpeaker,
  onUpdateSpeaker,
  onRemoveSpeaker,
}: {
  studio: PromoVoiceStudio;
  disabled: boolean;
  selectableVoices: readonly SpeechSynthesisVoice[];
  onlineVoiceCount: number;
  allowOnlineVoices: boolean;
  onAllowOnlineVoicesChange: (checked: boolean) => void;
  onAddSpeaker: () => void;
  onUpdateSpeaker: (
    speakerId: string,
    patch: Partial<PromoVoiceSpeaker>,
    field?: keyof PromoVoiceSpeaker,
  ) => void;
  onRemoveSpeaker: (speakerId: string) => void;
}) {
  return (
    <>
      <div className="promo-voice-subhead">
        <h4 className="inline-flex items-center gap-1.5"><Mic size={14} aria-hidden />화자</h4>
        <button type="button" disabled={disabled || studio.speakers.length >= 12} onClick={onAddSpeaker}>화자 추가</button>
      </div>
      <div className="promo-voice-speakers">
        {studio.speakers.map((speaker, index) => (
          <fieldset className="promo-voice-speaker" key={speaker.id} disabled={disabled}>
            <legend>화자 {index + 1}</legend>
            <div className="promo-inline-grid">
              <label htmlFor={`promo-speaker-name-${speaker.id}`}>
                이름
                <input
                  id={`promo-speaker-name-${speaker.id}`}
                  value={speaker.name}
                  maxLength={50}
                  onChange={(event) => onUpdateSpeaker(speaker.id, {
                    name: event.target.value,
                  }, "name")}
                />
              </label>
              <label htmlFor={`promo-speaker-gender-${speaker.id}`}>
                음색 방향
                <select
                  id={`promo-speaker-gender-${speaker.id}`}
                  value={speaker.gender}
                  onChange={(event) => onUpdateSpeaker(speaker.id, {
                    gender: event.target.value as PromoVoiceGender,
                  })}
                >
                  {Object.entries(GENDER_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label htmlFor={`promo-speaker-preset-${speaker.id}`}>
                말하는 느낌
                <select
                  id={`promo-speaker-preset-${speaker.id}`}
                  value={speaker.presetId}
                  onChange={(event) => onUpdateSpeaker(speaker.id, {
                    presetId: event.target.value as PromoVoicePresetId,
                  })}
                >
                  {PROMO_VOICE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <label htmlFor={`promo-speaker-voice-${speaker.id}`}>
              시스템 음성
              <select
                id={`promo-speaker-voice-${speaker.id}`}
                value={speaker.voiceKey}
                onChange={(event) => onUpdateSpeaker(speaker.id, {
                  voiceKey: event.target.value,
                })}
              >
                <option value="">자동 선택</option>
                {selectableVoices.map((voice) => (
                  <option
                    key={naturalSpeechVoiceKey(voice)}
                    value={naturalSpeechVoiceKey(voice)}
                  >
                    {voice.name} · {voice.localService === true ? "기기 내" : "온라인 가능"}
                  </option>
                ))}
              </select>
            </label>

            <div className="promo-voice-sliders">
              <label htmlFor={`promo-speaker-rate-${speaker.id}`}>
                속도 {speaker.rate.toFixed(2)}×
                <input id={`promo-speaker-rate-${speaker.id}`} type="range" min={0.75} max={1.35} step={0.05} value={speaker.rate} onChange={(event) => onUpdateSpeaker(speaker.id, { rate: Number(event.target.value) }, "rate")} />
              </label>
              <label htmlFor={`promo-speaker-pitch-${speaker.id}`}>
                높낮이 {speaker.pitch.toFixed(2)}×
                <input id={`promo-speaker-pitch-${speaker.id}`} type="range" min={0.8} max={1.2} step={0.05} value={speaker.pitch} onChange={(event) => onUpdateSpeaker(speaker.id, { pitch: Number(event.target.value) }, "pitch")} />
              </label>
              <label htmlFor={`promo-speaker-volume-${speaker.id}`}>
                음량 {Math.round(speaker.volume * 100)}%
                <input id={`promo-speaker-volume-${speaker.id}`} type="range" min={0} max={1} step={0.05} value={speaker.volume} onChange={(event) => onUpdateSpeaker(speaker.id, { volume: Number(event.target.value) }, "volume")} />
              </label>
            </div>
            <button type="button" disabled={studio.speakers.length <= 1} onClick={() => onRemoveSpeaker(speaker.id)}>화자 제거</button>
          </fieldset>
        ))}
      </div>

      {onlineVoiceCount > 0 ? (
        <label className="promo-toggle">
          <input
            type="checkbox"
            checked={allowOnlineVoices}
            disabled={disabled}
            onChange={(event) => onAllowOnlineVoicesChange(event.target.checked)}
          />
          운영체제 온라인 한국어 음성도 허용 · 별도 결제는 없지만 대본이 OS 음성
          서비스로 전송될 수 있음
        </label>
      ) : null}
    </>
  );
}

export function PromoVoicePronunciationsSection({
  studio,
  disabled,
  onAddPronunciation,
  onUpdatePronunciation,
  onRemovePronunciation,
}: {
  studio: PromoVoiceStudio;
  disabled: boolean;
  onAddPronunciation: () => void;
  onUpdatePronunciation: (
    id: string,
    patch: Partial<PromoPronunciation>,
    field?: keyof PromoPronunciation,
  ) => void;
  onRemovePronunciation: (id: string) => void;
}) {
  return (
    <>
      <div className="promo-voice-subhead">
        <h4>작품 발음 사전</h4>
        <button type="button" disabled={disabled || studio.pronunciations.length >= 64} onClick={onAddPronunciation}>발음 추가</button>
      </div>
      {studio.pronunciations.length === 0 ? (
        <p className="promo-muted">
          작품명·인물명·영문 용어가 어색하면 화면 표기는 유지한 채 읽는 법만 등록하세요.
        </p>
      ) : null}
      <div className="promo-pronunciations">
        {studio.pronunciations.map((entry) => (
          <div className="promo-pronunciation" key={entry.id}>
            <label htmlFor={`promo-pronunciation-source-${entry.id}`}>
              화면 원문
              <input
                id={`promo-pronunciation-source-${entry.id}`}
                value={entry.source}
                maxLength={120}
                disabled={disabled}
                placeholder="예: Liora"
                onChange={(event) => onUpdatePronunciation(entry.id, {
                  source: event.target.value,
                }, "source")}
              />
            </label>
            <label htmlFor={`promo-pronunciation-spoken-${entry.id}`}>
              읽는 법
              <input
                id={`promo-pronunciation-spoken-${entry.id}`}
                value={entry.spoken}
                maxLength={120}
                disabled={disabled}
                placeholder="예: 리오라"
                onChange={(event) => onUpdatePronunciation(entry.id, {
                  spoken: event.target.value,
                }, "spoken")}
              />
            </label>
            <button type="button" disabled={disabled} onClick={() => onRemovePronunciation(entry.id)}>제거</button>
          </div>
        ))}
      </div>
    </>
  );
}
