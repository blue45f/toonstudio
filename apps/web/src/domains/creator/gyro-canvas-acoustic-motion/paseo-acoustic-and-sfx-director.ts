/**
 * Paseo 스타일 멀티-LLM 음향 위원회(Acoustic Co-Designer) 프로파일 컴파일러 및
 * 웹툰 컷 한국어 의성어(`콰앙·스윽·사각사각·뚝뚝·번쩍·두근·철컥·휘익`) 다층 WebAudio/Wave 114 SFX 자동 편곡기.
 *
 * - 외부 네트워크 호출이나 브라우저 영속 저장소 없이 100% 결정론적으로 동작한다.
 * - Wave 60 촉각 마찰 합성기와 Wave 114 한국어 포리 DSP(`<= -1.0 dBFS` 방송 안전 리미터)를 직접 연동한다.
 */

import {
  STUDIO_LIVE_MAX_STEREO_PAN,
  STUDIO_WRITING_SUBSTRATE_IDS,
  computeTiltTimbreShift,
  getWritingSubstrateAcousticProfile,
  type StudioWritingSubstrateId,
} from "../audio/foley-friction-profiles/studio-live-friction-voice";
import {
  computeFoleySynthesisProfile,
  type StudioFoleyPresetId,
  type StudioFoleySoundId,
} from "../audio/foley-friction-profiles/studio-procedural-foley-audio";
import {
  evaluatePaperMicroContact,
  synthesizeTactileStrokeFeedback,
  type NibPresetId,
  type PaperSubstrateId,
} from "../wasm64/tactile-nib-pressure-physics";
import {
  MAX_HAPTIC_BURST_MS,
  classifyKoreanComicSfxText,
  compileEpisodeSfxMixAndAccessibilityBridge,
  type EpisodeSfxCueInput,
  type SfxFoleyArchetype,
  type SfxSampleRateHz,
} from "../wasm64/sfx-procedural-foley-haptic-bridge";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export const PASEO_ACOUSTIC_SCHEMA_VERSION = "paseo-acoustic/1" as const;

export type PaseoDeskMaterialId = "solid-oak" | "drafting-glass" | "aluminum-stand" | "felt-mat";
export type PaseoAcousticCommitteeRole = "friction-physicist" | "psychoacoustic-tuner" | "haptic-choreographer";
export type WebtoonSceneMoodId = "action" | "romance" | "thriller" | "slice-of-life" | "fantasy";
export type KoreanOnomatopoeiaCanonicalId =
  | "kwaang"
  | "seueuk"
  | "sagaksagak"
  | "ttukttuk"
  | "beonjjeok"
  | "dugeun"
  | "cheolkeok"
  | "hwiik"
  | "custom";

export interface PaseoDeskMaterialSpec {
  readonly id: PaseoDeskMaterialId;
  readonly labelKo: string;
  readonly thumpFreqOffsetHz: number;
  readonly thumpDecayScale: number;
  readonly roomReflectionGain: number;
  readonly hapticTransmissionScale: number;
}

export const PASEO_DESK_MATERIALS: Readonly<Record<PaseoDeskMaterialId, PaseoDeskMaterialSpec>> = Object.freeze({
  "solid-oak": Object.freeze({
    id: "solid-oak", labelKo: "원목 오크 화판 책상", thumpFreqOffsetHz: -10, thumpDecayScale: 1.15, roomReflectionGain: 0.2, hapticTransmissionScale: 1.0,
  }),
  "drafting-glass": Object.freeze({
    id: "drafting-glass", labelKo: "강화유리 제도판", thumpFreqOffsetHz: 24, thumpDecayScale: 0.72, roomReflectionGain: 0.26, hapticTransmissionScale: 1.12,
  }),
  "aluminum-stand": Object.freeze({
    id: "aluminum-stand", labelKo: "알루미늄 액정 스탠드", thumpFreqOffsetHz: 18, thumpDecayScale: 0.82, roomReflectionGain: 0.16, hapticTransmissionScale: 0.92,
  }),
  "felt-mat": Object.freeze({
    id: "felt-mat", labelKo: "펠트 공방 매트", thumpFreqOffsetHz: -16, thumpDecayScale: 1.24, roomReflectionGain: 0.09, hapticTransmissionScale: 0.68,
  }),
});

export interface PaseoAcousticCompileInput {
  readonly brushSoundId: StudioFoleySoundId;
  readonly substrateId: StudioWritingSubstrateId;
  readonly deskMaterialId: PaseoDeskMaterialId;
  readonly comfortPreset?: Exclude<StudioFoleyPresetId, "silent-focus">;
  readonly speed01?: number;
  readonly pressure01?: number;
  readonly tilt01?: number;
  readonly gyroTiltDeg?: number;
  readonly prefersReducedMotion?: boolean;
}

export interface PaseoAcousticDspParams {
  readonly scratchFilterHz: number;
  readonly scratchQ: number;
  readonly bodyResonanceHz: number;
  readonly bodyGainRatio: number;
  readonly nibResonanceHz: number;
  readonly nibResonanceBoostDb: number;
  readonly deskThumpHz: number;
  readonly deskThumpMs: number;
  readonly liftClickHz: number;
  readonly liftClickMs: number;
  readonly stickSlipRateHz: number;
  readonly stickSlipDepth01: number;
  readonly peakGain: number;
  readonly roomReflectionGain: number;
  readonly maxStereoPanAbs: number;
  readonly tiltDarkeningSlope: number;
}

export interface PaseoAcousticHapticParams {
  readonly enabled: boolean;
  readonly carrierHz: number;
  readonly amplitude01: number;
  readonly dutyCycle: number;
  readonly microPulseMs: readonly number[];
}

export interface PaseoCommitteeReviewNote {
  readonly role: PaseoAcousticCommitteeRole;
  readonly roleLabelKo: string;
  readonly verdict: "pass" | "tuned";
  readonly summaryKo: string;
}

export interface PaseoAcousticValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface PaseoAcousticProfile {
  readonly schemaVersion: typeof PASEO_ACOUSTIC_SCHEMA_VERSION;
  readonly profileId: string;
  readonly labelKo: string;
  readonly brushSoundId: StudioFoleySoundId;
  readonly substrateId: StudioWritingSubstrateId;
  readonly deskMaterialId: PaseoDeskMaterialId;
  readonly comfortPreset: Exclude<StudioFoleyPresetId, "silent-focus">;
  readonly dsp: PaseoAcousticDspParams;
  readonly haptics: PaseoAcousticHapticParams;
  readonly committeeNotes: readonly PaseoCommitteeReviewNote[];
  readonly validation: PaseoAcousticValidationResult;
}

export interface SfxWebAudioLayerSpec {
  readonly layerId: string;
  readonly kind: "sub-impact" | "friction-grain" | "metallic-transient" | "air-whoosh" | "droplet-pluck" | "spark-burst";
  readonly filterType: BiquadFilterType;
  readonly startFreqHz: number;
  readonly endFreqHz: number;
  readonly q: number;
  readonly gain01: number;
  readonly delayMs: number;
  readonly durationMs: number;
}

export interface ParsedKoreanOnomatopoeia {
  readonly canonicalId: KoreanOnomatopoeiaCanonicalId;
  readonly rawText: string;
  readonly normalizedText: string;
  readonly labelKo: string;
  readonly wave114Archetype: SfxFoleyArchetype;
  readonly recommendedBaseFreqHz: number;
  readonly recommendedDurationMs: number;
  readonly intensity01: number;
  readonly accentOklch: string;
  readonly webAudioLayers: readonly SfxWebAudioLayerSpec[];
}

export interface WebtoonSfxPanelCueInput {
  readonly panelId: string;
  readonly startTimeMs: number;
  readonly sfxTextsKo: readonly string[];
  readonly panelXNorm?: number;
  readonly durationMs?: number;
  readonly intensity?: number;
}

export interface ArrangeKoreanSfxTimelineInput {
  readonly episodeId: string;
  readonly mood: WebtoonSceneMoodId;
  readonly panels: readonly WebtoonSfxPanelCueInput[];
  readonly prefersReducedMotion?: boolean;
  readonly hapticsEnabled?: boolean;
  readonly sampleRateHz?: SfxSampleRateHz;
}

export interface ArrangedSfxCue {
  readonly cueId: string;
  readonly panelId: string;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly durationMs: number;
  readonly panelXNorm: number;
  readonly stereoPanNorm: number;
  readonly parsed: ParsedKoreanOnomatopoeia;
  readonly accessibleCaptionKo: string;
  readonly spatialAccessibleCaptionKo: string;
  readonly hapticPatternMs: readonly number[];
  readonly visualShakePx: number;
  readonly webAudioLayers: readonly SfxWebAudioLayerSpec[];
}

export interface ArrangedWebtoonSfxTimeline {
  readonly episodeId: string;
  readonly mood: WebtoonSceneMoodId;
  readonly moodLabelKo: string;
  readonly totalDurationMs: number;
  readonly cues: readonly ArrangedSfxCue[];
  readonly beatMarkersMs: readonly number[];
  readonly wave114Metrics: {
    readonly sampleRateHz: SfxSampleRateHz;
    readonly masterPeakDbfs: number;
    readonly withinBroadcastCeiling: boolean;
    readonly clippedSampleCount: number;
    readonly captionCoverageRatio: number;
    readonly reducedMotionCompliant: boolean;
    readonly byteSavingsRatio: number;
  };
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

const SUBSTRATE_TO_WAVE60: Readonly<Record<StudioWritingSubstrateId, PaperSubstrateId>> = Object.freeze({
  "arches-300g": "watercolor-rough",
  "hanji-mulberry": "hanji-mulberry",
  "manga-kent": "comic-manuscript",
  "cintiq-matte": "kent-smooth",
  "wood-drawing-board": "watercolor-cold-press",
});

const SOUND_TO_WAVE60_NIB: Readonly<Record<StudioFoleySoundId, NibPresetId>> = Object.freeze({
  "gpen-ink": "g-pen",
  "graphite-pencil": "pencil-2b",
  "watercolor-sable": "brush-pen",
  "oil-impasto": "brush-pen",
  airbrush: "marker",
  "eraser-scrub": "pencil-hb",
  "alcohol-marker": "marker",
  "charcoal-pastel": "pencil-2b",
  "sumi-ink-brush": "brush-pen",
  "magnetic-detent": "maru-pen",
  "bubble-pop": "marker",
  "panel-snap": "g-pen",
  "page-turn": "pencil-hb",
});

const SUBSTRATE_DEFAULT_DESK: Readonly<Record<StudioWritingSubstrateId, PaseoDeskMaterialId>> = Object.freeze({
  "arches-300g": "solid-oak",
  "hanji-mulberry": "felt-mat",
  "manga-kent": "drafting-glass",
  "cintiq-matte": "aluminum-stand",
  "wood-drawing-board": "solid-oak",
});

interface SceneMoodTuning {
  readonly labelKo: string;
  readonly intensityScale: number;
  readonly freqScale: number;
  readonly durationScale: number;
  readonly stereoSpreadScale: number;
}

const SCENE_MOOD_TUNING: Readonly<Record<WebtoonSceneMoodId, SceneMoodTuning>> = Object.freeze({
  action: Object.freeze({ labelKo: "액션·격돌", intensityScale: 1.12, freqScale: 1.05, durationScale: 0.94, stereoSpreadScale: 1.0 }),
  romance: Object.freeze({ labelKo: "로맨스·감성", intensityScale: 0.84, freqScale: 0.94, durationScale: 1.12, stereoSpreadScale: 0.78 }),
  thriller: Object.freeze({ labelKo: "스릴러·긴장", intensityScale: 1.04, freqScale: 0.86, durationScale: 1.16, stereoSpreadScale: 0.96 }),
  "slice-of-life": Object.freeze({ labelKo: "일상·아틀리에", intensityScale: 0.78, freqScale: 1.02, durationScale: 1.0, stereoSpreadScale: 0.72 }),
  fantasy: Object.freeze({ labelKo: "판타지·마법", intensityScale: 1.08, freqScale: 1.14, durationScale: 1.18, stereoSpreadScale: 1.0 }),
});

/** Paseo 음향 프로파일의 물리 범위 및 청각 안전 경계를 검증한다. */
export function validatePaseoAcousticProfile(profile: PaseoAcousticProfile): PaseoAcousticValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (profile.schemaVersion !== PASEO_ACOUSTIC_SCHEMA_VERSION) errors.push("지원하지 않는 Paseo 음향 스키마 버전입니다.");
  if (!STUDIO_WRITING_SUBSTRATE_IDS.includes(profile.substrateId)) errors.push(`알 수 없는 필기 기판입니다: ${String(profile.substrateId)}`);
  if (!Object.hasOwn(PASEO_DESK_MATERIALS, profile.deskMaterialId)) errors.push(`알 수 없는 책상 재질입니다: ${String(profile.deskMaterialId)}`);
  const d = profile.dsp;
  const checkRange = (name: string, val: number, min: number, max: number) => {
    if (!Number.isFinite(val) || val < min || val > max) errors.push(`${name} 값이 허용 범위(${min}..${max})를 벗어났습니다.`);
  };
  checkRange("scratchFilterHz", d.scratchFilterHz, 80, 12000);
  checkRange("scratchQ", d.scratchQ, 0.5, 8.5);
  checkRange("deskThumpHz", d.deskThumpHz, 140, 220);
  checkRange("deskThumpMs", d.deskThumpMs, 2, 6);
  checkRange("liftClickHz", d.liftClickHz, 1600, 2400);
  checkRange("liftClickMs", d.liftClickMs, 2, 8);
  checkRange("peakGain", d.peakGain, 0, 0.88);
  checkRange("maxStereoPanAbs", d.maxStereoPanAbs, 0, STUDIO_LIVE_MAX_STEREO_PAN);
  if (d.scratchQ > 6.8) warnings.push("고역 공명 Q가 높아 장시간 작업 시 귀 피로가 증가할 수 있습니다.");
  if (profile.haptics.microPulseMs.some((ms) => !Number.isFinite(ms) || ms < 0 || ms > MAX_HAPTIC_BURST_MS)) {
    errors.push("햅틱 펄스 길이가 안전 상한(120ms)을 초과했습니다.");
  }
  return { valid: errors.length === 0, errors, warnings };
}

/** 브러시 × 종이 기판 × 책상 재질 조합을 3인 음향 위원회 규칙으로 물리 DSP 프로파일로 컴파일한다. */
export function compilePaseoAcousticProfile(input: PaseoAcousticCompileInput): PaseoAcousticProfile {
  const substrate = getWritingSubstrateAcousticProfile(input.substrateId);
  const desk = PASEO_DESK_MATERIALS[input.deskMaterialId] ?? PASEO_DESK_MATERIALS["solid-oak"];
  const comfortPreset = input.comfortPreset ?? "quiet-atelier";
  const speed01 = clamp(input.speed01 ?? 0.58, 0.05, 1);
  const pressure01 = clamp(input.pressure01 ?? 0.56, 0.05, 1);
  const tilt01 = clamp(input.tilt01 ?? 0.24, 0, 1);
  const gyroTiltDeg = clamp(input.gyroTiltDeg ?? 0, -90, 90);

  const baseProfile = computeFoleySynthesisProfile(input.brushSoundId, {
    speed01, pressure01, tilt01, paperTexture: substrate.paperTextureFallback, surfaceSubstrate: substrate.id,
  });
  const shift = computeTiltTimbreShift(tilt01, gyroTiltDeg, substrate.id);
  const contact = evaluatePaperMicroContact({
    paperId: SUBSTRATE_TO_WAVE60[substrate.id],
    xMm: 14,
    yMm: 10,
    velocityXMmPerSec: 30 + speed01 * 210,
    velocityYMmPerSec: 8 + speed01 * 45,
    pressure: pressure01,
  });
  const tactile = synthesizeTactileStrokeFeedback({
    nibId: SOUND_TO_WAVE60_NIB[input.brushSoundId],
    contact,
    pressure: pressure01,
    prefersReducedMotion: input.prefersReducedMotion ?? false,
    hapticsGainScale: desk.hapticTransmissionScale,
  });

  const comfortGainScale = comfortPreset === "lively-asmr" ? 1.0 : 0.72;
  const rawScratchQ = clamp(baseProfile.filterQ * shift.qScale, 0.5, 8.5);
  const tunedScratchQ = Number(Math.min(rawScratchQ, comfortPreset === "quiet-atelier" ? 5.8 : 7.2).toFixed(2));
  const peakGain = Number(clamp(baseProfile.peakGain * comfortGainScale, 0.04, 0.86).toFixed(3));
  const deskThumpHz = Math.round(clamp(substrate.deskThumpHz + desk.thumpFreqOffsetHz, 140, 220));
  const deskThumpMs = Number(clamp(substrate.deskThumpMs * desk.thumpDecayScale, 2, 6).toFixed(2));
  const liftClickHz = Math.round(clamp(substrate.liftClickHz * (desk.id === "drafting-glass" ? 1.04 : 1), 1600, 2400));

  const dsp: PaseoAcousticDspParams = Object.freeze({
    scratchFilterHz: Math.round(clamp(baseProfile.baseFrequencyHz * shift.frequencyScale, 80, 12000)),
    scratchQ: tunedScratchQ,
    bodyResonanceHz: Math.round(clamp(baseProfile.bodyFrequencyHz ?? baseProfile.endFrequencyHz, 90, 5600)),
    bodyGainRatio: Number(clamp(baseProfile.bodyGainRatio * shift.bodyGainScale, 0, 1.25).toFixed(3)),
    nibResonanceHz: shift.tineResonanceHz,
    nibResonanceBoostDb: shift.tineResonanceGainDb,
    deskThumpHz,
    deskThumpMs,
    liftClickHz,
    liftClickMs: 4,
    stickSlipRateHz: baseProfile.stickSlipRateHz,
    stickSlipDepth01: baseProfile.stickSlipDepth01,
    peakGain,
    roomReflectionGain: Number(clamp(desk.roomReflectionGain * comfortGainScale, 0.04, 0.32).toFixed(3)),
    maxStereoPanAbs: STUDIO_LIVE_MAX_STEREO_PAN,
    tiltDarkeningSlope: substrate.tiltDarkening01,
  });

  const haptics: PaseoAcousticHapticParams = Object.freeze({
    enabled: tactile.haptics.enabled,
    carrierHz: Number(tactile.haptics.carrierFrequencyHz.toFixed(1)),
    amplitude01: Number(tactile.haptics.amplitude.toFixed(3)),
    dutyCycle: Number(tactile.haptics.dutyCycle.toFixed(3)),
    microPulseMs: Object.freeze(tactile.haptics.webVibratePatternMs.map((ms) => Math.min(MAX_HAPTIC_BURST_MS, ms))),
  });

  const committeeNotes: readonly PaseoCommitteeReviewNote[] = Object.freeze([
    Object.freeze({
      role: "friction-physicist",
      roleLabelKo: "물리 마찰 모델러",
      verdict: "pass",
      summaryKo: `${substrate.labelKo}·${desk.labelKo} 조합에서 착지 공명 ${deskThumpHz}Hz(${deskThumpMs}ms)와 닙 피크 ${dsp.nibResonanceHz}Hz를 산출했습니다.`,
    }),
    Object.freeze({
      role: "psychoacoustic-tuner",
      roleLabelKo: "심리음향 튜너",
      verdict: rawScratchQ > tunedScratchQ ? "tuned" : "pass",
      summaryKo: resolveJosa(`피크 게인 ${peakGain} 및 공명 Q ${tunedScratchQ}(으)로 장시간 청취 피로를 억제하고 원시 삼각파 버즈를 차단했습니다.`),
    }),
    Object.freeze({
      role: "haptic-choreographer",
      roleLabelKo: "촉각 햅틱 디렉터",
      verdict: haptics.enabled ? "pass" : "tuned",
      summaryKo: haptics.enabled
        ? `Wave 60 기반 ${haptics.carrierHz}Hz 미세 펄스(${haptics.microPulseMs.join("/")}ms)를 동기화했습니다.`
        : "모션 감소 설정에 따라 햅틱 펄스를 0ms로 안전 차단했습니다.",
    }),
  ]);

  const draft: PaseoAcousticProfile = {
    schemaVersion: PASEO_ACOUSTIC_SCHEMA_VERSION,
    profileId: `paseo:${input.brushSoundId}:${substrate.id}:${desk.id}:${comfortPreset}`,
    labelKo: `${substrate.labelKo} × ${desk.labelKo}`,
    brushSoundId: input.brushSoundId,
    substrateId: substrate.id,
    deskMaterialId: desk.id,
    comfortPreset,
    dsp,
    haptics,
    committeeNotes,
    validation: { valid: true, errors: [], warnings: [] },
  };
  return Object.freeze({ ...draft, validation: validatePaseoAcousticProfile(draft) });
}

/** 5종 표준 필기 표면 기판(아르쉬·한지·켄트지·신티크 매트·원목 화판) 기본 프리셋을 일괄 생성한다. */
export function listPaseoStandardSubstratePresets(
  brushSoundId: StudioFoleySoundId = "gpen-ink",
  comfortPreset: Exclude<StudioFoleyPresetId, "silent-focus"> = "quiet-atelier",
): readonly PaseoAcousticProfile[] {
  return Object.freeze(
    STUDIO_WRITING_SUBSTRATE_IDS.map((substrateId) =>
      compilePaseoAcousticProfile({
        brushSoundId,
        substrateId,
        deskMaterialId: SUBSTRATE_DEFAULT_DESK[substrateId],
        comfortPreset,
      }),
    ),
  );
}

/** Paseo 음향 프로파일을 결정론적 JSON 문자열로 직렬화한다. */
export function serializePaseoAcousticProfileJson(profile: PaseoAcousticProfile): string {
  const check = validatePaseoAcousticProfile(profile);
  if (!check.valid) throw new Error(`유효하지 않은 Paseo 음향 프로파일입니다: ${check.errors.join("; ")}`);
  return JSON.stringify(profile, null, 2);
}

/** JSON 문자열에서 Paseo 음향 프로파일을 복원하고 스키마·물리 범위를 검증한다. */
export function parsePaseoAcousticProfileJson(
  rawJson: string,
): { readonly ok: true; readonly profile: PaseoAcousticProfile } | { readonly ok: false; readonly errors: readonly string[] } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<PaseoAcousticProfile> | null;
    if (!parsed || typeof parsed !== "object" || !parsed.dsp || !parsed.haptics) {
      return { ok: false, errors: ["Paseo 음향 JSON에 필수 dsp·haptics 필드가 없습니다."] };
    }
    const candidate = parsed as PaseoAcousticProfile;
    const validation = validatePaseoAcousticProfile(candidate);
    if (!validation.valid) return { ok: false, errors: validation.errors };
    return { ok: true, profile: Object.freeze({ ...candidate, validation }) };
  } catch {
    return { ok: false, errors: ["JSON 문법이 올바르지 않아 Paseo 프로파일을 복원할 수 없습니다."] };
  }
}

interface CanonicalOnomatopoeiaSpec {
  readonly id: Exclude<KoreanOnomatopoeiaCanonicalId, "custom">;
  readonly keywords: readonly string[];
  readonly labelKo: string;
  readonly archetype: SfxFoleyArchetype;
  readonly baseFreqHz: number;
  readonly durationMs: number;
  readonly intensity01: number;
  readonly accentOklch: string;
  readonly layers: readonly SfxWebAudioLayerSpec[];
}

const CANONICAL_ONOMATOPOEIA: readonly CanonicalOnomatopoeiaSpec[] = Object.freeze([
  {
    id: "kwaang", keywords: ["콰아앙", "콰과광", "콰앙", "콰광", "쾅", "쿠웅"], labelKo: "폭발·강타 충격",
    archetype: "impact-boom", baseFreqHz: 118, durationMs: 680, intensity01: 0.94, accentOklch: "oklch(0.62 0.22 28)",
    layers: [
      { layerId: "sub-boom", kind: "sub-impact", filterType: "lowpass", startFreqHz: 132, endFreqHz: 34, q: 1.2, gain01: 0.88, delayMs: 0, durationMs: 560 },
      { layerId: "debris-crack", kind: "friction-grain", filterType: "bandpass", startFreqHz: 940, endFreqHz: 280, q: 1.6, gain01: 0.56, delayMs: 8, durationMs: 320 },
    ],
  },
  {
    id: "seueuk", keywords: ["스으윽", "스윽", "스르륵", "슥"], labelKo: "부드러운 스침·발도",
    archetype: "whoosh-dash", baseFreqHz: 920, durationMs: 420, intensity01: 0.62, accentOklch: "oklch(0.68 0.12 225)",
    layers: [
      { layerId: "silk-glide", kind: "air-whoosh", filterType: "bandpass", startFreqHz: 540, endFreqHz: 1840, q: 2.1, gain01: 0.54, delayMs: 0, durationMs: 360 },
      { layerId: "fine-edge", kind: "friction-grain", filterType: "highpass", startFreqHz: 2400, endFreqHz: 1900, q: 1.2, gain01: 0.28, delayMs: 24, durationMs: 220 },
    ],
  },
  {
    id: "sagaksagak", keywords: ["사각사각", "서걱서걱", "사각"], labelKo: "종이 필기·섬유 마찰",
    archetype: "whoosh-dash", baseFreqHz: 1480, durationMs: 520, intensity01: 0.52, accentOklch: "oklch(0.72 0.08 82)",
    layers: [
      { layerId: "paper-tooth-1", kind: "friction-grain", filterType: "bandpass", startFreqHz: 1620, endFreqHz: 1380, q: 3.1, gain01: 0.46, delayMs: 0, durationMs: 180 },
      { layerId: "paper-tooth-2", kind: "friction-grain", filterType: "bandpass", startFreqHz: 1740, endFreqHz: 1460, q: 3.3, gain01: 0.44, delayMs: 220, durationMs: 200 },
    ],
  },
  {
    id: "ttukttuk", keywords: ["뚝뚝", "후두둑", "주룩주룩", "뚝"], labelKo: "물방울·빗물 낙하",
    archetype: "rain-ambience", baseFreqHz: 1720, durationMs: 740, intensity01: 0.56, accentOklch: "oklch(0.65 0.14 238)",
    layers: [
      { layerId: "drop-1", kind: "droplet-pluck", filterType: "bandpass", startFreqHz: 1450, endFreqHz: 2150, q: 5.4, gain01: 0.52, delayMs: 0, durationMs: 110 },
      { layerId: "drop-2", kind: "droplet-pluck", filterType: "bandpass", startFreqHz: 1580, endFreqHz: 2320, q: 5.6, gain01: 0.46, delayMs: 280, durationMs: 120 },
    ],
  },
  {
    id: "beonjjeok", keywords: ["번쩍", "파지직", "쨍그랑", "번쩍번쩍"], labelKo: "섬광·전격 번쩍임",
    archetype: "glass-shatter", baseFreqHz: 2680, durationMs: 460, intensity01: 0.86, accentOklch: "oklch(0.84 0.16 95)",
    layers: [
      { layerId: "flash-spark", kind: "spark-burst", filterType: "highpass", startFreqHz: 3200, endFreqHz: 1800, q: 2.6, gain01: 0.72, delayMs: 0, durationMs: 180 },
      { layerId: "air-snap", kind: "sub-impact", filterType: "bandpass", startFreqHz: 360, endFreqHz: 120, q: 1.5, gain01: 0.48, delayMs: 4, durationMs: 220 },
    ],
  },
  {
    id: "dugeun", keywords: ["두근두근", "두근", "쿵쾅쿵쾅", "쿵쾅"], labelKo: "심장 박동·긴장 고동",
    archetype: "heartbeat-thump", baseFreqHz: 58, durationMs: 880, intensity01: 0.7, accentOklch: "oklch(0.58 0.21 16)",
    layers: [
      { layerId: "lub-s1", kind: "sub-impact", filterType: "lowpass", startFreqHz: 68, endFreqHz: 42, q: 1.4, gain01: 0.78, delayMs: 45, durationMs: 190 },
      { layerId: "dub-s2", kind: "sub-impact", filterType: "lowpass", startFreqHz: 82, endFreqHz: 50, q: 1.5, gain01: 0.6, delayMs: 300, durationMs: 160 },
    ],
  },
  {
    id: "cheolkeok", keywords: ["철컥", "찰칵", "챙강", "차아앙", "챙"], labelKo: "금속 잠금·장전 클릭",
    archetype: "blade-clash", baseFreqHz: 1120, durationMs: 340, intensity01: 0.8, accentOklch: "oklch(0.7 0.04 250)",
    layers: [
      { layerId: "latch-hit", kind: "metallic-transient", filterType: "bandpass", startFreqHz: 2450, endFreqHz: 1180, q: 5.2, gain01: 0.74, delayMs: 0, durationMs: 85 },
      { layerId: "bolt-seat", kind: "metallic-transient", filterType: "bandpass", startFreqHz: 1680, endFreqHz: 860, q: 4.4, gain01: 0.56, delayMs: 68, durationMs: 120 },
    ],
  },
  {
    id: "hwiik", keywords: ["휘이익", "휘익", "휘리릭", "휙", "슈욱"], labelKo: "질주·바람 가르기",
    archetype: "whoosh-dash", baseFreqHz: 820, durationMs: 460, intensity01: 0.78, accentOklch: "oklch(0.68 0.15 198)",
    layers: [
      { layerId: "doppler-sweep", kind: "air-whoosh", filterType: "bandpass", startFreqHz: 360, endFreqHz: 2280, q: 2.3, gain01: 0.76, delayMs: 0, durationMs: 380 },
      { layerId: "tail-gust", kind: "air-whoosh", filterType: "lowpass", startFreqHz: 1200, endFreqHz: 420, q: 1.1, gain01: 0.34, delayMs: 140, durationMs: 280 },
    ],
  },
]);

/** 한국어 의성어 문자열과 장면 분위기를 파싱해 Wave 114 아키타입과 다층 WebAudio 레시피를 도출한다. */
export function parseKoreanOnomatopoeiaToken(
  sfxTextKo: string,
  mood: WebtoonSceneMoodId = "action",
): ParsedKoreanOnomatopoeia {
  const tuning = SCENE_MOOD_TUNING[mood] ?? SCENE_MOOD_TUNING.action;
  const wave114 = classifyKoreanComicSfxText(sfxTextKo);
  const norm = wave114.normalizedText;

  let matched: CanonicalOnomatopoeiaSpec | null = null;
  let longestKw = 0;
  for (const spec of CANONICAL_ONOMATOPOEIA) {
    for (const kw of spec.keywords) {
      if (norm.includes(kw) && kw.length > longestKw) {
        matched = spec;
        longestKw = kw.length;
      }
    }
  }

  const baseFreqHz = Math.round(clamp((matched?.baseFreqHz ?? wave114.recommendedBaseFreqHz) * tuning.freqScale, 42, 4800));
  const durationMs = Math.round(clamp((matched?.durationMs ?? wave114.recommendedDurationMs) * tuning.durationScale, 140, 2400));
  const intensity01 = Number(clamp((matched?.intensity01 ?? wave114.intensityHint) * tuning.intensityScale, 0.15, 0.98).toFixed(3));

  const rawLayers: readonly SfxWebAudioLayerSpec[] = matched
    ? matched.layers
    : [{
        layerId: "wave114-fallback",
        kind: wave114.archetype === "blade-clash" ? "metallic-transient" : wave114.archetype === "impact-boom" ? "sub-impact" : "air-whoosh",
        filterType: "bandpass",
        startFreqHz: baseFreqHz,
        endFreqHz: Math.max(60, Math.round(baseFreqHz * 0.75)),
        q: 2.0,
        gain01: intensity01 * 0.72,
        delayMs: 0,
        durationMs: Math.min(durationMs, 420),
      }];

  const webAudioLayers = Object.freeze(
    rawLayers.map((layer) => Object.freeze({
      ...layer,
      startFreqHz: Math.round(clamp(layer.startFreqHz * tuning.freqScale, 36, 9600)),
      endFreqHz: Math.round(clamp(layer.endFreqHz * tuning.freqScale, 30, 9600)),
      gain01: Number(clamp(layer.gain01 * tuning.intensityScale, 0.08, 0.92).toFixed(3)),
      durationMs: Math.round(clamp(layer.durationMs * tuning.durationScale, 40, durationMs)),
    })),
  );

  return Object.freeze({
    canonicalId: matched?.id ?? "custom",
    rawText: wave114.rawText,
    normalizedText: norm,
    labelKo: matched?.labelKo ?? wave114.captionCategoryKo,
    wave114Archetype: matched?.archetype ?? wave114.archetype,
    recommendedBaseFreqHz: baseFreqHz,
    recommendedDurationMs: durationMs,
    intensity01,
    accentOklch: matched?.accentOklch ?? "oklch(0.64 0.12 240)",
    webAudioLayers,
  });
}

/** 웹툰 컷 의성어 목록과 장면 분위기를 Wave 114 방송 안전 DSP 및 다층 WebAudio/햅틱 타임라인으로 자동 편곡한다. */
export function arrangeKoreanWebtoonSfxTimeline(input: ArrangeKoreanSfxTimelineInput): ArrangedWebtoonSfxTimeline {
  const tuning = SCENE_MOOD_TUNING[input.mood] ?? SCENE_MOOD_TUNING.action;
  const sampleRateHz: SfxSampleRateHz = input.sampleRateHz ?? 16000;
  const parsedByCueId = new Map<string, ParsedKoreanOnomatopoeia>();
  const episodeCues: EpisodeSfxCueInput[] = [];

  for (let pIdx = 0; pIdx < input.panels.length; pIdx += 1) {
    const panel = input.panels[pIdx];
    if (!panel) continue;
    const baseStartMs = Math.max(0, Math.round(panel.startTimeMs));
    const baseXNorm = clamp(panel.panelXNorm ?? 0.5, 0, 1);
    const texts = panel.sfxTextsKo.filter((t) => t.trim().length > 0);
    for (let tIdx = 0; tIdx < texts.length; tIdx += 1) {
      const text = texts[tIdx] ?? "";
      const parsed = parseKoreanOnomatopoeiaToken(text, input.mood);
      const cueId = `${panel.panelId}:sfx:${tIdx + 1}`;
      parsedByCueId.set(cueId, parsed);
      const spreadOffset = texts.length > 1 ? ((tIdx / (texts.length - 1)) - 0.5) * 0.36 * tuning.stereoSpreadScale : 0;
      const panelXNorm = clamp(baseXNorm + spreadOffset, 0.05, 0.95);
      episodeCues.push({
        cueId,
        panelId: panel.panelId,
        sfxTextKo: text,
        startTimeMs: baseStartMs + tIdx * 140,
        durationMs: Math.round(clamp(panel.durationMs ?? parsed.recommendedDurationMs, 140, 2400)),
        panelXNorm,
        intensity: clamp(panel.intensity ?? parsed.intensity01, 0.15, 0.98),
        archetypeOverride: parsed.wave114Archetype,
        baseFreqHzOverride: parsed.recommendedBaseFreqHz,
      });
    }
  }

  const report = compileEpisodeSfxMixAndAccessibilityBridge(episodeCues, {
    episodeId: input.episodeId,
    sampleRateHz,
    prefersReducedMotion: input.prefersReducedMotion ?? false,
    hapticsEnabled: input.hapticsEnabled ?? true,
  });

  const cues: ArrangedSfxCue[] = report.compiledCues.map((compiled) => {
    const parsed = parsedByCueId.get(compiled.cueId) ?? parseKoreanOnomatopoeiaToken(compiled.sfxTextKo, input.mood);
    const stereoPanNorm = Number(((compiled.pan.panelXNorm * 2 - 1) * STUDIO_LIVE_MAX_STEREO_PAN).toFixed(3));
    return Object.freeze({
      cueId: compiled.cueId,
      panelId: compiled.panelId,
      startTimeMs: compiled.startTimeMs,
      endTimeMs: compiled.endTimeMs,
      durationMs: compiled.durationMs,
      panelXNorm: compiled.pan.panelXNorm,
      stereoPanNorm,
      parsed,
      accessibleCaptionKo: compiled.accessibleCaptionKo,
      spatialAccessibleCaptionKo: compiled.spatialAccessibleCaptionKo,
      hapticPatternMs: compiled.hapticPatternMs,
      visualShakePx: compiled.visualShakePx,
      webAudioLayers: parsed.webAudioLayers,
    });
  });

  const beatSet = new Set<number>();
  for (const cue of cues) {
    beatSet.add(cue.startTimeMs);
    for (const layer of cue.webAudioLayers) {
      if (layer.delayMs > 0) beatSet.add(cue.startTimeMs + layer.delayMs);
    }
  }
  const beatMarkersMs = Object.freeze([...beatSet].sort((a, b) => a - b));

  return Object.freeze({
    episodeId: input.episodeId,
    mood: input.mood,
    moodLabelKo: tuning.labelKo,
    totalDurationMs: report.masterMetrics.totalDurationMs,
    cues: Object.freeze(cues),
    beatMarkersMs,
    wave114Metrics: Object.freeze({
      sampleRateHz: report.masterMetrics.sampleRateHz,
      masterPeakDbfs: report.masterMetrics.masterPeakDbfs,
      withinBroadcastCeiling: report.masterMetrics.withinBroadcastCeiling,
      clippedSampleCount: report.masterMetrics.clippedSampleCount,
      captionCoverageRatio: report.accessibilityBridge.captionCoverageRatio,
      reducedMotionCompliant: report.accessibilityBridge.reducedMotionCompliant,
      byteSavingsRatio: Number((report.byteBudget.byteSavingsPercent / 100).toFixed(4)),
    }),
  });
}
