/** 거리 선·톤의 선택 계약. 입력 범위와 선형 보간은 ToonStudio의 독립 구현 선택이다. */
export interface StudioBg3dDistanceLineWidth {
  readonly nearPx: number;
  readonly farPx: number;
  readonly referenceMeters: number;
}

export interface StudioBg3dDistanceToneDensity {
  readonly nearFrequency: number;
  readonly farFrequency: number;
  readonly referenceMeters: number;
}

export interface StudioBg3dDistanceLineFields {
  readonly distanceWidth?: StudioBg3dDistanceLineWidth | null;
  /** 없거나 null이면 출력 픽셀 기준. 양수이면 이 화면 높이에서 보던 인상을 유지한다. */
  readonly widthReferenceHeight?: number | null;
}

export interface StudioBg3dDistanceToneFields {
  readonly distanceDensity?: StudioBg3dDistanceToneDensity | null;
  readonly waveAmount?: number;
  readonly inkStrength?: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value)) : fallback;
}

/** 키를 가진 문서만 새 필드를 기록해 이전 문서의 canonical JSON·해시를 보존한다. */
export function readStudioBg3dDistanceLineFields(value: unknown): StudioBg3dDistanceLineFields {
  const source = record(value) ? value : {};
  const distance = source.distanceWidth;
  return {
    ...(own(source, "distanceWidth") ? { distanceWidth: record(distance) ? {
      nearPx: bounded(distance.nearPx, 2, 0.25, 8),
      farPx: bounded(distance.farPx, 0.75, 0.25, 8),
      referenceMeters: bounded(distance.referenceMeters, 20, 0.01, 100_000),
    } : null } : {}),
    ...(own(source, "widthReferenceHeight") ? { widthReferenceHeight:
      source.widthReferenceHeight === null ? null : bounded(source.widthReferenceHeight, 640, 64, 8192),
    } : {}),
  };
}

export function readStudioBg3dDistanceToneFields(value: unknown): StudioBg3dDistanceToneFields {
  const source = record(value) ? value : {};
  const distance = source.distanceDensity;
  return {
    ...(own(source, "distanceDensity") ? { distanceDensity: record(distance) ? {
      nearFrequency: bounded(distance.nearFrequency, 60, 1, 200),
      farFrequency: bounded(distance.farFrequency, 30, 1, 200),
      referenceMeters: bounded(distance.referenceMeters, 20, 0.01, 100_000),
    } : null } : {}),
    ...(own(source, "waveAmount") ? { waveAmount: bounded(source.waveAmount, 0, 0, 1) } : {}),
    ...(own(source, "inkStrength") ? { inkStrength: bounded(source.inkStrength, 1, 0, 1) } : {}),
  };
}

function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function isStudioBg3dDistanceLineFields(value: Record<string, unknown>): boolean {
  const width = value.distanceWidth;
  return (width === undefined || width === null || (record(width) && Object.keys(width).length === 3
    && finite(width.nearPx, 0.25, 8) && finite(width.farPx, 0.25, 8)
    && finite(width.referenceMeters, 0.01, 100_000)))
    && (value.widthReferenceHeight === undefined || value.widthReferenceHeight === null
      || finite(value.widthReferenceHeight, 64, 8192));
}

export function isStudioBg3dDistanceToneFields(value: Record<string, unknown>): boolean {
  const density = value.distanceDensity;
  return (density === undefined || density === null || (record(density) && Object.keys(density).length === 3
    && finite(density.nearFrequency, 1, 200) && finite(density.farFrequency, 1, 200)
    && finite(density.referenceMeters, 0.01, 100_000)))
    && (value.waveAmount === undefined || finite(value.waveAmount, 0, 1))
    && (value.inkStrength === undefined || finite(value.inkStrength, 0, 1));
}
