import type { BufferGeometry } from "three";

import { readStageArtworkGripGeometry, type StageArtworkGripGeometry } from "./studio-stage-artwork-grip-geometry";
import { readStageArchivedGripSource, readStageArtworkGripSource, type StageArtworkGripSource } from "./studio-stage-artwork-grip-source";

type Input = Parameters<typeof readStageArtworkGripSource>;

/** 원화 ID는 현재 장면의 소품을 가리킬 뿐 반입·소켓 카탈로그에는 등록되지 않는다. */
export function isStageArtworkGripId(value: string | undefined, contentHash?: string | null): boolean {
  return typeof value === "string" && /^artwork:sha256:[0-9a-f]{64}$/u.test(value)
    && (contentHash === undefined || value === "artwork:" + contentHash);
}

export function isStageArtworkReleaseId(value: string | undefined, contentHash?: string | null): boolean {
  return typeof value === "string" && /^detach:sha256:[0-9a-f]{64}$/u.test(value)
    && (contentHash === undefined || value === "detach:" + contentHash);
}

// 원본·권리·계정은 매번 다시 확인한다. 변경되지 않은 정점의 단면/연결성 분석 결과만 재사용한다.
const sections = new WeakMap<BufferGeometry, {
  readonly hash: string;
  readonly position: BufferGeometry["attributes"][string];
  readonly index: BufferGeometry["index"];
  readonly start: number;
  readonly count: number;
  readonly geometry: StageArtworkGripGeometry | null;
}>();

function measure({ mesh, hash }: StageArtworkGripSource) {
  const key = mesh.geometry;
  const { index, attributes: { position }, drawRange: { start, count } } = key;
  if (!index || !position) return null;
  const cached = sections.get(key);
  if (cached && cached.hash === hash && cached.position === position && cached.index === index
    && cached.start === start && cached.count === count) return cached.geometry;
  const geometry = readStageArtworkGripGeometry(mesh);
  sections.set(key, { hash, position, index, start, count, geometry });
  return geometry;
}

export function readStageArtworkGripMesh(host: Input[0] | null | undefined, model: Input[1]) {
  if (!host) return null;
  const source = readStageArtworkGripSource(host, model);
  if (!source) return null;
  const geometry = measure(source);
  if (!geometry) return null;
  return { hash: source.hash, normalizationScale: source.normalizationScale, geometry, mesh: source.mesh };
}

export function readStageArtworkGrip(host: Input[0] | null | undefined, model: Input[1]) {
  const grip = readStageArtworkGripMesh(host, model);
  if (!grip) return null;
  const { hash, normalizationScale, geometry } = grip;
  return { id: `artwork:${hash}`, hash, label: "원화 소품 쥐기", geometry, normalizationScale } as const;
}

/** 반출 권리나 새 쥐기 ID 없이 이미 저장한 손 연결만 해제한다. */
export function readStageArtworkRelease(host: Input[0] | null | undefined, model: Input[1]) {
  const source = host && readStageArchivedGripSource(host, model);
  if (!source || !measure(source)) return null;
  return { id: `detach:${source.hash}`, hash: source.hash, label: "손에서 소품 분리" } as const;
}
