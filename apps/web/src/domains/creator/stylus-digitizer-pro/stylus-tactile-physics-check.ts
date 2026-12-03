/**
 * 태블릿·펜촉 촉각 물리 점검 지연 번들 헬퍼.
 * - 단일 동적 청크로 펜촉 마모·촉각 음향·폴리·닙 투영 모듈을 묶어 로드한다.
 */
import * as paseo from "../studio-tactile-motion-and-omni-ai";
import * as smartBrush from "../wasm64-wave38-hdr-subpixel-smart-brush";
import * as nibPhys from "../wasm64-wave60-tactile-nib-pressure-physics";
import * as foleyBridge from "../wasm64-wave114-sfx-procedural-foley-and-haptic-bridge";

export interface StylusTactilePhysicsCheckInput {
  readonly hapticDetentEnabled: boolean;
  readonly probePressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twistDeg: number;
}

export interface StylusTactilePhysicsCheckResult {
  readonly tineSplitMm: number;
  readonly aspectRatio: number;
  readonly compiledCueCount: number;
  readonly profileId: string;
}

export function runStylusTactilePhysicsCheck(
  input: StylusTactilePhysicsCheckInput,
): StylusTactilePhysicsCheckResult {
  const acoustic = paseo.compilePaseoAcousticProfile({
    brushSoundId: "graphite-pencil",
    substrateId: "hanji-mulberry",
    deskMaterialId: "felt-mat",
    prefersReducedMotion: !input.hapticDetentEnabled,
  });
  const step = nibPhys.stepNibMechanics({
    wearState: nibPhys.createInitialNibWearState("g-pen"),
    pressure: input.probePressure,
    tiltDeg: Math.min(80, Math.hypot(input.tiltX, input.tiltY)),
    azimuthDeg: input.twistDeg,
    stepDistanceMm: 16,
    dtMs: 12,
    paperAbrasiveness: 1,
  });
  const mix = foleyBridge.compileEpisodeSfxMixAndAccessibilityBridge([
    {
      cueId: "stylus-check",
      panelId: "p1",
      sfxTextKo: "사각",
      startTimeMs: 0,
      durationMs: 180,
      panelXNorm: 0.5,
      intensity: input.probePressure,
    },
  ]);
  const footprint = smartBrush.projectStylusNibFootprint({
    tiltXDeg: input.tiltX,
    tiltYDeg: input.tiltY,
  });
  return {
    tineSplitMm: step.tineSplitMm,
    aspectRatio: footprint.aspectRatio,
    compiledCueCount: mix.compiledCues.length,
    profileId: acoustic.profileId,
  };
}
