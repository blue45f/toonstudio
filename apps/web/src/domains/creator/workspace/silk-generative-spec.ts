/** 비단 붓의 설정과 기본값. 획을 펼치는 계산은 `silk-generative.ts`에 있다. */

export interface StudioSilkGenerativeSpec {
  /** Number of rotational arms (Silk-like multi-filament). */
  readonly arms: number;
  readonly centerX: number;
  readonly centerY: number;
  /** Mirror each arm (kaleidoscope energy). */
  readonly mirror: boolean;
  /** Soft trail copies behind the live tip (0..8). */
  readonly trailCopies: number;
  /** Document units between trail echoes. */
  readonly trailSpacing: number;
  /** Attenuate pressure/opacity along trail echoes. */
  readonly trailFalloff: number;
  /**
   * Document-unit amplitude of the deterministic noise force.
   * 0 disables (legacy pure radial geometry).
   */
  readonly noiseForceScale: number;
  /** Spatial frequency of the noise field (cycles per document unit). */
  readonly noiseSpaceScale: number;
  /** Time evolution of the noise field along the stroke parameter t. */
  readonly noiseTimeScale: number;
  /** Deterministic field seed. */
  readonly noiseSeed: number;
  /** When true, trail echoes spiral toward the symmetry centre. */
  readonly spiral: boolean;
}

export const DEFAULT_STUDIO_SILK_GENERATIVE_SPEC: StudioSilkGenerativeSpec = Object.freeze({
  arms: 6,
  centerX: 400,
  centerY: 600,
  mirror: true,
  trailCopies: 3,
  trailSpacing: 14,
  trailFalloff: 0.72,
  noiseForceScale: 4.5,
  noiseSpaceScale: 0.035,
  noiseTimeScale: 0.8,
  noiseSeed: 0x51_1c_e001,
  spiral: false,
});
