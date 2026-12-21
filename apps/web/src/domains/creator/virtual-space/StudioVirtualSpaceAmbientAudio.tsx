import { Headphones, Radio, Sun, Volume2, VolumeX, Waves } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AmbientAudioWaveBarsSvg, SpatialSoundIsolationConeSvg } from "./VirtualOfficeVisualDiagrams";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioHuddleAudioFocusSnapshot, subscribeStudioHuddleAudioFocus } from "../live/huddle/studio-p2p-huddle-audio-focus";
import { StudioVirtualAmbientAudioController, type StudioAmbientAudioSnapshot, type StudioAmbientPauseReason } from "./studio-virtual-space-ambient-audio";
import { STUDIO_AMBIENT_TRACKS, STUDIO_AMBIENT_SOURCE, STUDIO_AMBIENT_LICENSE, type StudioAmbientTrackId } from "./studio-virtual-space-ambient-tracks";
import {
  STUDIO_PROXIMITY_PRESETS, resolveStudioProximityPreset, selectStudioProximityPreset, setStudioProximityRadiusVisible,
  studioProximityCurveSamples, studioProximityDisplaySnapshot, subscribeStudioProximityDisplay, type StudioProximityDisplaySnapshot,
} from "./studio-virtual-space-acoustics";
import { StudioVirtualSpaceFlowRadioDeck } from "./StudioVirtualSpaceFlowRadioDeck";
import { StudioVirtualSpaceSoundEngine, registerStudioSoundEngine } from "./studio-virtual-space-sound-engine";
import type { StudioExtendedFootstepSurface } from "./studio-virtual-space-footsteps";
import { studioFootstepSynthSpec, studioSfxSpec, type StudioSfxKind } from "./studio-virtual-space-sound-synth";
import {
  readStudioVirtualSoundPreference, writeStudioVirtualSoundPreference, type StudioVirtualSoundPreference,
} from "./studio-virtual-space-sound-preference";
import type { StudioWeatherCondition } from "./studio-virtual-space-weather";
import {
  DAYLIGHT_AMBIENCE_MODES,
  STUDIO_AMBIENT_AUDIO_DEFAULT_GAIN,
  STUDIO_AMBIENT_AUDIO_MAX_GAIN,
  clampAmbientAudioGain,
  resolveDaylightLinkedAmbience,
  type DaylightAmbienceSourceMode,
} from "./virtual-space-pomodoro-room";

const FOOTSTEP_AUDITION_ITEMS: readonly {
  readonly surface: StudioExtendedFootstepSurface;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { surface: "carpet", labelKo: "카펫 발소리 청음", labelEn: "Carpet footstep" },
  { surface: "wood", labelKo: "원목 마루 발소리 청음", labelEn: "Wood floor footstep" },
  { surface: "tile", labelKo: "타일 발소리 청음", labelEn: "Tile footstep" },
  { surface: "stone", labelKo: "석재 홀 발소리 청음", labelEn: "Stone hall footstep" },
  { surface: "terrace", labelKo: "야외 테라스 발소리 청음", labelEn: "Terrace footstep" },
];

const SFX_AUDITION_ITEMS: readonly {
  readonly kind: StudioSfxKind;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { kind: "activate", labelKo: "오브젝트 작동음 청음", labelEn: "Object activate" },
  { kind: "jump", labelKo: "점프 도약음 청음", labelEn: "Jump takeoff" },
  { kind: "land", labelKo: "착지음 청음", labelEn: "Jump landing" },
  { kind: "peer-join", labelKo: "동료 입장음 청음", labelEn: "Peer join" },
  { kind: "focus-start", labelKo: "집중 차임 청음", labelEn: "Focus start chime" },
  { kind: "wellness-chime", labelKo: "싱잉볼 차임 청음", labelEn: "Wellness singing bowl" },
  { kind: "dance-beat", labelKo: "댄스 비트 청음", labelEn: "Dance rhythm beat" },
  { kind: "seat-settle", labelKo: "착석 쿠션음 청음", labelEn: "Seat settle" },
];

export interface StudioVirtualSpaceAmbientAudioProps {
  readonly scope: unknown;
  readonly ready: boolean;
  readonly focused: boolean;
  readonly away: boolean;
  /** 24시간 자연광 연동 시각(0~24). 미지정 시 로컬 시계 기준. */
  readonly hour?: number;
  /** 외부 날씨 조건(자연광 자동 앰비언스 연동). */
  readonly weather?: StudioWeatherCondition | null;
}

function readCurrentLocalHour(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

function useStudioProximityDisplay(): StudioProximityDisplaySnapshot {
  return useSyncExternalStore(subscribeStudioProximityDisplay, studioProximityDisplaySnapshot, studioProximityDisplaySnapshot);
}

export function StudioVirtualSpaceAmbientAudio({
  scope,
  ready,
  focused,
  away,
  hour,
  weather = null,
}: StudioVirtualSpaceAmbientAudioProps) {
  const bt = useBilingual("domains.creator.virtual-space.StudioVirtualSpaceAmbientAudio");
  const controller = useRef<StudioVirtualAmbientAudioController | null>(null);
  const soundEngine = useRef<StudioVirtualSpaceSoundEngine | null>(null);
  const [sound, setSound] = useState<StudioVirtualSoundPreference>(() => readStudioVirtualSoundPreference());
  const [localHour] = useState<number>(() => readCurrentLocalHour());
  const effectiveHour = hour !== undefined && Number.isFinite(hour) ? hour : localHour;
  const [daylightMode, setDaylightMode] = useState<DaylightAmbienceSourceMode>("auto");
  const [daylightSynced, setDaylightSynced] = useState(true);
  const initialDaylightTrack = useMemo(
    () =>
      resolveDaylightLinkedAmbience({
        hour: effectiveHour,
        enabled: false,
        mode: "auto",
        requestedGain: STUDIO_AMBIENT_AUDIO_DEFAULT_GAIN,
        weather,
      }).resolvedTrackId,
    [effectiveHour, weather],
  );
  const [audio, setAudio] = useState<StudioAmbientAudioSnapshot>(() => ({
    enabled: false,
    phase: "off",
    trackId: initialDaylightTrack,
    volume: STUDIO_AMBIENT_AUDIO_DEFAULT_GAIN,
    ducked: false,
    pauseReason: null,
  }));
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");
  const [blurred, setBlurred] = useState(false);
  const ducked = useSyncExternalStore(subscribeStudioHuddleAudioFocus, studioHuddleAudioFocusSnapshot, () => false);
  const proximity = useStudioProximityDisplay();
  const [debugVisible, setDebugVisible] = useState(false);
  const [lastAuditionReadout, setLastAuditionReadout] = useState<string | null>(null);
  const proximityPreset = resolveStudioProximityPreset(proximity.presetId);
  const curveSamples = debugVisible
    ? studioProximityCurveSamples(proximity.presetId).map((sample) => `${sample.distance}px → ${Math.round(sample.gain * 100)}%`).join(" · ")
    : null;
  const pauseReason: StudioAmbientPauseReason = !ready ? "world" : away ? "away" : focused ? "focus" : hidden ? "hidden" : blurred ? "blur" : null;
  const daylightAmbience = useMemo(
    () =>
      resolveDaylightLinkedAmbience({
        hour: effectiveHour,
        enabled: audio.enabled && !pauseReason,
        mode: daylightMode,
        requestedGain: audio.volume,
        ducked,
        weather,
      }),
    [effectiveHour, audio.enabled, pauseReason, daylightMode, audio.volume, ducked, weather],
  );
  useEffect(() => {
    const visibility = () => setHidden(document.visibilityState === "hidden");
    const blur = () => setBlurred(true); const focus = () => setBlurred(false);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", blur); window.addEventListener("focus", focus);
    return () => { document.removeEventListener("visibilitychange", visibility); window.removeEventListener("blur", blur); window.removeEventListener("focus", focus); };
  }, []);
  const initialDaylightTrackRef = useRef(initialDaylightTrack);
  useEffect(() => {
    const owner = new StudioVirtualAmbientAudioController(undefined, {
      maxGain: STUDIO_AMBIENT_AUDIO_MAX_GAIN,
      initialVolume: STUDIO_AMBIENT_AUDIO_DEFAULT_GAIN,
      initialTrackId: initialDaylightTrackRef.current,
    });
    controller.current = owner;
    const off = owner.subscribe(() => setAudio(owner.snapshot()));
    setAudio(owner.snapshot());
    return () => { off(); owner.dispose(); if (controller.current === owner) controller.current = null; };
  }, [scope]);
  useEffect(() => { controller.current?.setEnvironment(pauseReason, ducked); }, [scope, pauseReason, ducked]);
  useEffect(() => {
    const owner = controller.current;
    if (!owner) return;
    owner.setGainMultiplier(daylightSynced ? daylightAmbience.daylightGainFactor : 1);
    if (daylightSynced) {
      owner.selectTrack(daylightAmbience.resolvedTrackId);
    }
  }, [daylightSynced, daylightAmbience.daylightGainFactor, daylightAmbience.resolvedTrackId]);
  // 효과음 엔진 소유권: 이 패널이 만들고 버스에 등록한다. 컨텍스트는 첫 사용자
  // 제스처(클릭·키 입력) 안에서만 unlock으로 연다 — 자동재생 정책을 지킨다.
  useEffect(() => {
    const engine = new StudioVirtualSpaceSoundEngine(); soundEngine.current = engine;
    engine.setPreference(readStudioVirtualSoundPreference());
    registerStudioSoundEngine(engine);
    const unlock = () => engine.unlock();
    window.addEventListener("pointerdown", unlock); window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock);
      registerStudioSoundEngine(null); engine.dispose();
      if (soundEngine.current === engine) soundEngine.current = null;
    };
  }, [scope]);
  const updateSound = (next: StudioVirtualSoundPreference) => {
    setSound(next); writeStudioVirtualSoundPreference(next);
    soundEngine.current?.setPreference(next);
    if (next.effectsEnabled) soundEngine.current?.unlock();
  };
  const auditionFootstep = (surface: StudioExtendedFootstepSurface, labelKo: string, labelEn: string) => {
    soundEngine.current?.unlock();
    soundEngine.current?.playFootstep({ surface, foot: "left", volume: 0.9 });
    const spec = studioFootstepSynthSpec(surface, "left");
    const toneDesc = spec.tone ? ` + ${spec.tone.frequency}Hz ${spec.tone.wave}` : "";
    setLastAuditionReadout(
      `${bt(labelKo, labelEn)} · ${spec.filterFrequency}Hz ${spec.filterType}${toneDesc} (${spec.durationMs}ms)`,
    );
  };
  const auditionSfx = (kind: StudioSfxKind, labelKo: string, labelEn: string) => {
    soundEngine.current?.unlock();
    soundEngine.current?.playSfx(kind, 1);
    const spec = studioSfxSpec(kind);
    const first = spec.steps[0];
    const last = spec.steps[spec.steps.length - 1];
    const freqDesc = first && last
      ? `${first.fromHz}Hz → ${last.toHz}Hz ${first.wave}`
      : bt("실시간 합성음", "Live synthesized tone");
    setLastAuditionReadout(`${bt(labelKo, labelEn)} · ${freqDesc}`);
  };
  const selectedTrack = STUDIO_AMBIENT_TRACKS.find((track) => track.id === audio.trackId);
  const status = audio.phase === "error" ? bt("환경음을 재생하지 못했어요. 다시 켜서 시도할 수 있어요.", "Could not play the recording. Turn it on to try again.")
    : audio.phase === "loading" ? bt("환경음을 불러오는 중…", "Loading ambient sound…")
    : audio.enabled && pauseReason ? bt("지금은 환경음을 잠시 멈췄어요. 돌아오면 이어져요.", "Ambient sound is paused and resumes when you return.")
    : audio.phase === "playing" && ducked ? bt("대화 중이라 환경음 음량을 낮췄어요.", "Ambient volume is lower while your huddle is active.")
    : audio.phase === "playing" ? bt("이 기기에서만 재생 중", "Playing on this device only")
    : bt("환경음 꺼짐", "Ambient sound off");
  const clampedVolume = clampAmbientAudioGain(audio.volume);
  const clampedVolumePercent = Math.round(clampedVolume * 100);
  const maxGainPercent = Math.round(STUDIO_AMBIENT_AUDIO_MAX_GAIN * 100);
  const handleSelectDaylightMode = (nextMode: DaylightAmbienceSourceMode) => {
    setDaylightSynced(true);
    setDaylightMode(nextMode);
    const resolved = resolveDaylightLinkedAmbience({
      hour: effectiveHour,
      enabled: audio.enabled && !pauseReason,
      mode: nextMode,
      requestedGain: clampedVolume,
      ducked,
      weather,
    });
    controller.current?.selectTrack(resolved.resolvedTrackId);
    controller.current?.setGainMultiplier(resolved.daylightGainFactor);
  };
  return <section
    className="vs2-panel studio-vspace-ambient"
    data-space-interactive="true"
    data-ambient-phase={audio.phase}
    data-ambient-ducked={ducked}
    data-ambient-max-gain={STUDIO_AMBIENT_AUDIO_MAX_GAIN.toFixed(2)}
    data-ambient-gain={clampedVolume.toFixed(4)}
    data-ambient-effective-gain={daylightAmbience.effectiveGain.toFixed(4)}
    data-daylight-period={daylightAmbience.daylight.period}
    data-daylight-ambience-mode={daylightMode}
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="inline-flex items-center gap-1.5">
        {audio.enabled ? <Volume2 className="size-4 text-accent" aria-hidden="true" /> : <VolumeX className="size-4 text-fg-2" aria-hidden="true" />}
        {bt("환경음", "Ambient sound")}
      </h2>
      <AmbientAudioWaveBarsSvg active={audio.phase === "playing" || audio.enabled} ducked={ducked} gainPercent={clampedVolumePercent} maxPercent={maxGainPercent} />
    </div>
    <p>{bt("기본은 꺼짐 상태예요. 직접 켠 환경음은 내 기기에서만 들리며 음량은 최대 25% 이하로 잔잔하게 제한돼요.", "Off by default. Ambient sound plays only when you turn it on, on this device, capped at 25% gain.")}</p>
    <div
      className="my-2 rounded-lg border border-line bg-card p-2.5"
      data-testid="studio-vspace-daylight-ambience-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <Sun className="size-3.5 text-warn" aria-hidden="true" />
          {bt("24시간 자연광 연동 빗소리·연필 사각임", "24h daylight-linked rain & pencil ambience")}
        </span>
        <span className="tabular-nums text-fg-2" data-testid="studio-vspace-daylight-ambience-readout">
          {bt(daylightAmbience.daylight.labelKo, daylightAmbience.daylight.labelEn)} · {daylightAmbience.daylight.kelvin}K
        </span>
      </div>
      <p className="mt-1 text-xs text-fg-2" data-testid="studio-vspace-daylight-ambience-summary">
        {bt(daylightAmbience.summaryKo, daylightAmbience.summaryEn)}
      </p>
      <div
        className="mt-2 flex flex-wrap gap-1.5"
        role="group"
        aria-label={bt("자연광 연동 앰비언스 모드", "Daylight-linked ambience mode")}
      >
        {DAYLIGHT_AMBIENCE_MODES.map((option) => {
          const active = daylightSynced && daylightMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              data-testid={`studio-vspace-daylight-mode-${option.id}`}
              aria-pressed={active}
              onClick={() => handleSelectDaylightMode(option.id)}
              className={`min-h-11 min-w-11 rounded-lg border px-3 text-xs font-medium transition-colors motion-reduce:transition-none ${
                active
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {bt(option.labelKo, option.labelEn)}
            </button>
          );
        })}
      </div>
    </div>
    <label className="flex min-h-11 items-center justify-between gap-2 text-sm">
      {bt("소리 선택", "Sound")}
      <select
        className="min-h-11 rounded-lg border border-line bg-panel px-2"
        value={audio.trackId}
        onChange={(event) => {
          const nextTrack = event.target.value as StudioAmbientTrackId;
          setDaylightSynced(nextTrack === "synth-soft-rain" || nextTrack === "synth-pencil-scratch");
          if (nextTrack === "synth-soft-rain") setDaylightMode("rain");
          else if (nextTrack === "synth-pencil-scratch") setDaylightMode("pencil-scratch");
          controller.current?.selectTrack(nextTrack);
        }}
      >
        {STUDIO_AMBIENT_TRACKS.map((track) => <option key={track.id} value={track.id}>{bt(track.labelKo, track.labelEn)}</option>)}
      </select>
    </label>
    <label className="flex min-h-11 items-center gap-2 text-sm">
      {bt("환경음 음량", "Ambient volume")}
      <input
        type="range"
        min="0"
        max={String(maxGainPercent)}
        step="1"
        aria-label={bt("환경음 음량 (최대 25%)", "Ambient volume (max 25%)")}
        data-testid="studio-vspace-ambient-volume-slider"
        value={clampedVolumePercent}
        onChange={(event) => controller.current?.setVolume(clampAmbientAudioGain(Number(event.target.value) / 100))}
      />
      <output className="tabular-nums" data-testid="studio-vspace-ambient-volume-output">
        {clampedVolumePercent}% / {maxGainPercent}%
      </output>
    </label>
    <button
      className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm transition-colors motion-reduce:transition-none"
      type="button"
      data-testid="studio-vspace-ambient-toggle-btn"
      aria-pressed={audio.enabled}
      disabled={!audio.enabled && Boolean(pauseReason)}
      title={!audio.enabled && Boolean(pauseReason) ? bt("공간에 입장해 활동 중일 때 환경음을 켤 수 있어요", "Available once you enter the space and stay active") : undefined}
      onClick={() => controller.current?.setEnabled(!audio.enabled)}
    >
      {audio.enabled ? bt("환경음 끄기", "Turn ambient sound off") : bt("환경음 켜기", "Turn ambient sound on")}
    </button>
    <p role="status" className="text-xs">{status}</p>
    {selectedTrack?.kind === "synth" ? (
      <p className="text-xs">{bt("이 소리는 녹음 파일 없이 이 기기에서 실시간으로 합성해요.", "This sound is synthesized on this device in real time — no recording file.")}</p>
    ) : null}
    <div className="mt-2 border-t border-line pt-2">
      <p className="inline-flex items-center gap-1.5 text-sm font-medium"><Waves className="size-4 text-cool" aria-hidden="true" />{bt("효과음", "Sound effects")}</p>
      <p className="text-xs">{bt("발소리, 오브젝트, 입퇴장 소리는 이 기기에서만 나요. 가까운 동료의 소리만 들리고, 멀면 자연스럽게 작아져요.", "Footsteps, object, and join/leave sounds play only on this device. You hear nearby teammates; distance makes them fade.")}</p>
      <button className="mt-2 min-h-11 rounded-lg border border-line px-3 text-sm" type="button" aria-pressed={sound.effectsEnabled}
        onClick={() => updateSound({ ...sound, effectsEnabled: !sound.effectsEnabled })}>
        {sound.effectsEnabled ? bt("효과음 끄기", "Turn sound effects off") : bt("효과음 켜기", "Turn sound effects on")}
      </button>
      <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
        {bt("효과음 음량", "Effects volume")}
        <input type="range" min="0" max="100" step="5" value={Math.round(sound.effectsVolume * 100)}
          onChange={(event) => updateSound({ ...sound, effectsVolume: Number(event.target.value) / 100 })} />
        <output>{Math.round(sound.effectsVolume * 100)}%</output>
      </label>
      <div className="mt-2 rounded-lg border border-line bg-card p-2.5" data-testid="studio-vspace-sfx-audition-pad">
        <p className="text-xs font-semibold text-fg">{bt("효과음·발소리 미리 듣기", "Preview footsteps & sound effects")}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={bt("발소리 표면 청음", "Footstep surface audition")}>
          {FOOTSTEP_AUDITION_ITEMS.map((item) => (
            <button
              key={item.surface}
              type="button"
              data-testid={`studio-vspace-audition-footstep-${item.surface}`}
              disabled={!sound.effectsEnabled}
              title={!sound.effectsEnabled ? bt("효과음을 먼저 켜면 들어볼 수 있어요", "Turn on sound effects first to preview") : undefined}
              onClick={() => auditionFootstep(item.surface, item.labelKo, item.labelEn)}
              className="min-h-11 rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
            >
              {bt(item.labelKo, item.labelEn)}
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={bt("상호작용 효과음 청음", "Interaction SFX audition")}>
          {SFX_AUDITION_ITEMS.map((item) => (
            <button
              key={item.kind}
              type="button"
              data-testid={`studio-vspace-audition-sfx-${item.kind}`}
              disabled={!sound.effectsEnabled}
              title={!sound.effectsEnabled ? bt("효과음을 먼저 켜면 들어볼 수 있어요", "Turn on sound effects first to preview") : undefined}
              onClick={() => auditionSfx(item.kind, item.labelKo, item.labelEn)}
              className="min-h-11 rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 transition-colors hover:border-accent hover:text-fg disabled:opacity-50"
            >
              {bt(item.labelKo, item.labelEn)}
            </button>
          ))}
        </div>
        {lastAuditionReadout ? (
          <p className="mt-1.5 text-xs font-medium text-accent" data-testid="studio-vspace-sfx-audition-status">
            {lastAuditionReadout}
          </p>
        ) : null}
      </div>
    </div>
    <div className="mt-2 border-t border-line pt-2">
      <p className="inline-flex items-center gap-1.5 text-sm font-medium"><Radio className="size-4 text-accent" aria-hidden="true" />{bt("근접 음성", "Proximity voice")}</p>
      <p className="text-xs">{bt("가까운 팀원의 목소리는 거리에 따라 자연스럽게 작아져요. 가까울수록 또렷하게 들려요.", "Nearby teammates fade naturally with distance — clearer the closer they are.")}</p>
      <div className="my-2">
        <SpatialSoundIsolationConeSvg
          headingDeg={0}
          distancePx={proximityPreset.nearRadius}
          gainPct={Math.round((proximityPreset.nearRadius / Math.max(1, proximityPreset.farRadius)) * 100)}
          inFrontCone={!proximity.radiusVisible || proximityPreset.nearRadius <= proximityPreset.farRadius}
          megaphoneActive={proximity.radiusVisible}
          maxRadiusPx={proximityPreset.farRadius}
        />
      </div>
      <div className="my-2 flex flex-wrap gap-2" role="group" aria-label={bt("대화 거리", "Conversation distance")}>
        {STUDIO_PROXIMITY_PRESETS.map((preset) => (
          <button key={preset.id} type="button" aria-pressed={proximity.presetId === preset.id}
            className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => selectStudioProximityPreset(preset.id)}>
            {bt(preset.labelKo, preset.labelEn)}
          </button>
        ))}
      </div>
      <div className="my-2 flex flex-wrap gap-2">
        <button type="button" aria-pressed={proximity.radiusVisible} className="min-h-11 rounded-lg border border-line px-3 text-sm"
          onClick={() => setStudioProximityRadiusVisible(!proximity.radiusVisible)}>
          {proximity.radiusVisible ? bt("속삭임 반경 숨기기", "Hide whisper radius") : bt("속삭임 반경 표시", "Show whisper radius")}
        </button>
        <button type="button" aria-pressed={debugVisible} aria-expanded={debugVisible} className="min-h-11 rounded-lg border border-line px-3 text-sm"
          onClick={() => setDebugVisible((visible) => !visible)}>
          {bt("곡선 디버그", "Curve debug")}
        </button>
      </div>
      <p className="inline-flex items-center gap-1.5 text-xs"><Headphones className="size-3.5 text-fg-2" aria-hidden="true" />{bt("대화 반경", "Conversation radius")}: {proximityPreset.nearRadius}px</p>
      {curveSamples ? (
        <div className="text-xs" data-proximity-debug="true" data-proximity-preset={proximityPreset.id}
          data-proximity-curve={proximityPreset.curve} data-proximity-near={proximityPreset.nearRadius} data-proximity-far={proximityPreset.farRadius}>
          <p>{bt("거리 → 음량", "Distance → gain")}: {curveSamples}</p>
        </div>
      ) : null}
    </div>
    <StudioVirtualSpaceFlowRadioDeck huddleActive={ducked} />
    <p className="text-xs"><a href={STUDIO_AMBIENT_SOURCE} target="_blank" rel="noreferrer">{bt("Ylmir의 창가 녹음", "Window recording by Ylmir")}</a>{" · "}<a href={STUDIO_AMBIENT_LICENSE} target="_blank" rel="noreferrer">CC0</a></p>
  </section>;
}
