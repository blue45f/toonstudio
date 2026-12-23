/** 젖은 물감 타일 계산의 한도. 계산은 `studio-wet-media-tile-field.ts`에 있다. */

export const STUDIO_WET_MEDIA_TILE_FIELD_LIMITS = Object.freeze({
  maxWidth: 4_096,
  maxHeight: 4_096,
  maxCells: 1_048_576,
  maxTicksPerAdvance: 256,
  maxTick: 2_147_483_647,
  maxCellMass: 1_048_576,
  maxDepositionOperations: 16_384,
  maxOpticalDensity: 16,
} as const);
