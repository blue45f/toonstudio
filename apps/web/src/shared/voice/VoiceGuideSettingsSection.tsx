import { ChevronDown, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Switch } from "@/shared/components/ui/switch";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import {
  VOICE_GUIDE_MAX_RATE,
  VOICE_GUIDE_MIN_RATE,
  isVoiceGuideSupported,
  readVoiceGuidePreferences,
  voiceGuideEngine,
  writeVoiceGuideAutoGuide,
  writeVoiceGuideEnabled,
  writeVoiceGuideRate,
} from "./voice-guide";
import {
  getVoiceCharacterPreset,
  getVoiceCharacterPreviewText,
  readVoiceCharacterPreset,
  VOICE_CHARACTER_PRESET_IDS,
  writeVoiceCharacterPreset,
  type VoiceCharacterPresetId,
} from "./voice-character-presets";
import {
  isEdgeTtsAvailable,
  isEdgeTtsExperimentEnabled,
  setEdgeTtsExperimentEnabled,
} from "./voice-edge-tts";
import { wireVoiceBgmDucking } from "./voice-bgm-ducking";

/**
 * 설정 페이지용 음성 안내 섹션.
 * - 음성 안내 on/off (마스터)
 * - 페이지 진입 시 자동 안내 on/off (기본 off)
 * - 읽기 속도 조절 + 미리 듣기
 */
export function VoiceGuideSettingsSection() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const [prefs, setPrefs] = useState(readVoiceGuidePreferences);
  const [presetId, setPresetId] = useState<VoiceCharacterPresetId>(readVoiceCharacterPreset);
  const [edgeTtsLab, setEdgeTtsLab] = useState(isEdgeTtsExperimentEnabled);
  const supported = isVoiceGuideSupported();

  // 미리 듣기 중에도 BGM 볼륨을 자동으로 낮춘다.
  useEffect(() => {
    wireVoiceBgmDucking();
  }, []);

  if (!supported) {
    return (
      <section
        className="rounded-2xl border border-line bg-panel/40 p-5 [word-break:keep-all]"
        aria-label={ko ? "음성 안내" : "Voice guide"}
      >
        <h2 className="text-base font-semibold">{ko ? "음성 안내" : "Voice guide"}</h2>
        <p className="mt-2 text-sm text-fg-3">
          {ko
            ? "이 브라우저는 음성 안내를 지원하지 않아요."
            : "This browser does not support voice guidance."}
        </p>
        <p className="mt-1 text-xs text-fg-3">
          {ko
            ? "Chrome·Edge·Safari 최신 버전에서 이용해 보세요."
            : "Try the latest Chrome, Edge, or Safari."}
        </p>
      </section>
    );
  }

  const preview = () => {
    voiceGuideEngine.speak(
      ko ? "음성 안내 미리 듣기예요. 이 속도로 안내해 드려요." : "This is a voice guide preview at the current speed.",
      { lang: ko ? "ko-KR" : "en-US", rate: prefs.rate },
    );
  };

  const previewPreset = (id: VoiceCharacterPresetId) => {
    voiceGuideEngine.stop();
    voiceGuideEngine.speakWithCharacter(getVoiceCharacterPreviewText(id, lang), {
      presetId: id,
      lang: ko ? "ko-KR" : "en-US",
    });
  };

  /** 카드 클릭 한 번으로 선택+저장+미리 듣기. */
  const selectPreset = (id: VoiceCharacterPresetId) => {
    writeVoiceCharacterPreset(id);
    setPresetId(id);
    previewPreset(id);
  };

  return (
    <section
      className="rounded-2xl border border-line bg-panel/40 px-5 [word-break:keep-all]"
      aria-label={ko ? "음성 안내 설정" : "Voice guide settings"}
    >
      <div className="flex items-center gap-3 border-b border-line py-4">
        <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent" aria-hidden="true">
          <Volume2 className="size-5" />
        </span>
        <div>
          <h2 className="text-base font-semibold">{ko ? "음성 안내" : "Voice guide"}</h2>
          <p className="text-xs text-fg-3">
            {ko ? "페이지 핵심 내용을 음성으로 안내해요." : "Hear spoken overviews of each page."}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <p className="text-sm font-semibold text-fg">{ko ? "음성 안내 사용" : "Enable voice guide"}</p>
          <p className="mt-0.5 text-xs text-fg-3">
            {ko ? "안내 듣기 버튼으로 음성 안내를 재생해요." : "Play voice guides with the listen button."}
          </p>
        </div>
        <Switch
          checked={prefs.enabled}
          aria-label={ko ? "음성 안내 사용" : "Enable voice guide"}
          onCheckedChange={(next) => {
            writeVoiceGuideEnabled(next);
            if (!next) voiceGuideEngine.stop();
            setPrefs(readVoiceGuidePreferences());
          }}
        />
      </div>

      <div className={cn("flex items-center justify-between gap-4 border-t border-line py-4", !prefs.enabled && "opacity-50")}>
        <div>
          <p className="text-sm font-semibold text-fg">{ko ? "페이지 진입 시 자동 안내" : "Auto-play on page entry"}</p>
          <p className="mt-0.5 text-xs text-fg-3">
            {ko ? "페이지를 열면 안내를 자동으로 재생해요." : "Automatically play the guide when a page opens."}
          </p>
        </div>
        <Switch
          checked={prefs.autoGuide}
          disabled={!prefs.enabled}
          aria-label={ko ? "페이지 진입 시 자동 안내" : "Auto-play on page entry"}
          onCheckedChange={(next) => {
            writeVoiceGuideAutoGuide(next);
            setPrefs(readVoiceGuidePreferences());
          }}
        />
      </div>

      <div className={cn("border-t border-line py-4", !prefs.enabled && "opacity-50")}>
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="voice-guide-rate" className="text-sm font-semibold text-fg">
            {ko ? "읽기 속도" : "Speech rate"}
          </label>
          <span className="text-xs tabular-nums text-fg-3" aria-live="polite">
            {prefs.rate.toFixed(2)}×
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <input
            id="voice-guide-rate"
            type="range"
            min={VOICE_GUIDE_MIN_RATE}
            max={VOICE_GUIDE_MAX_RATE}
            step={0.05}
            value={prefs.rate}
            disabled={!prefs.enabled}
            onChange={(event) => {
              writeVoiceGuideRate(Number(event.target.value));
              setPrefs(readVoiceGuidePreferences());
            }}
            className="min-h-11 flex-1 cursor-pointer accent-[var(--color-accent)]"
          />
          <button
            type="button"
            onClick={preview}
            disabled={!prefs.enabled}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-fg-2 transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 [word-break:keep-all]"
          >
            <Volume2 className="size-4" aria-hidden="true" />
            {ko ? "미리 듣기" : "Preview"}
          </button>
        </div>
      </div>
      <div className={cn("border-t border-line py-4", !prefs.enabled && "opacity-50")}>
        <p className="text-sm font-semibold text-fg">{ko ? "목소리 캐릭터" : "Voice character"}</p>
        <p className="mt-0.5 text-xs text-fg-3">
          {ko
            ? "카드를 누르면 바로 선택되고 미리 듣기가 재생돼요."
            : "Tap a card to select it and hear a preview."}
        </p>
        <div
          className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
          role="radiogroup"
          aria-label={ko ? "목소리 캐릭터 선택" : "Choose a voice character"}
        >
          {VOICE_CHARACTER_PRESET_IDS.map((id) => {
            const preset = getVoiceCharacterPreset(id);
            const selected = presetId === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!prefs.enabled}
                onClick={() => selectPreset(id)}
                className={cn(
                  "min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-50",
                  selected
                    ? "border-accent/60 bg-accent-soft/40"
                    : "border-line hover:border-accent/30",
                )}
              >
                <span className="block text-sm font-semibold text-fg">
                  {ko ? preset.nameKo : preset.nameEn}
                </span>
                <span className="mt-0.5 block text-xs text-fg-3">
                  {ko ? preset.descriptionKo : preset.descriptionEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <details className={cn("group border-t border-line py-4", !prefs.enabled && "opacity-50")}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>{ko ? "고급 설정" : "Advanced settings"}</span>
          <ChevronDown
            className="size-4 shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-fg-3">
          {ko
            ? "실험용 자연스러운 목소리예요. 기기 기본 음성보다 부드럽지만, 외부 서비스 상태에 따라 예고 없이 멈출 수 있어요. 기본값은 꺼져 있고, 켠 뒤에도 언제든 기본 음성으로 되돌릴 수 있어요."
            : "Experimental natural voices sound smoother than built-in voices, but rely on an external service that may stop working without notice. Off by default, and you can switch back anytime."}
        </p>
        <div className="mt-3 flex items-center justify-between gap-4">
          <p className="text-sm font-semibold text-fg">Edge TTS 실험</p>
          <Switch
            checked={edgeTtsLab}
            disabled={!prefs.enabled || !isEdgeTtsAvailable()}
            aria-label="Edge TTS 실험"
            onCheckedChange={(next) => {
              setEdgeTtsExperimentEnabled(next);
              setEdgeTtsLab(isEdgeTtsExperimentEnabled());
            }}
          />
        </div>
        {!isEdgeTtsAvailable() && (
          <p className="mt-2 text-xs text-fg-3">
            {ko
              ? "이 브라우저에서는 실시간 음성 연결을 지원하지 않아 실험 음성을 켤 수 없어요."
              : "Experimental voices are unavailable because this browser does not support live voice connections."}
          </p>
        )}
      </details>
    </section>
  );
}
