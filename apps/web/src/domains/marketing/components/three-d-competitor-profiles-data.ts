/**
 * 19종 3D 서비스 통합 카탈로그 인덱스 (순환 참조 방지를 위한 단방향 조합 모듈).
 */

import type { ThreeDServiceProfile } from "./three-d-competitor-benchmark-data";
import { THREE_D_CORE_WEBTOON_PROFILES } from "./three-d-competitor-profiles-core";
import { THREE_D_EXTENDED_PROFILES } from "./three-d-competitor-profiles-extended";

export const THREE_D_BENCHMARK_SERVICES: readonly ThreeDServiceProfile[] = [
  ...THREE_D_CORE_WEBTOON_PROFILES,
  ...THREE_D_EXTENDED_PROFILES,
];

export const THREE_D_BENCHMARK_SERVICE_MAP: ReadonlyMap<string, ThreeDServiceProfile> = new Map(
  THREE_D_BENCHMARK_SERVICES.map((service) => [service.id, service]),
);

export const THREE_D_VALID_SERVICE_IDS: ReadonlySet<string> = new Set(
  THREE_D_BENCHMARK_SERVICES.map((service) => service.id),
);

export function getThreeDServiceById(id: string): ThreeDServiceProfile | undefined {
  return THREE_D_BENCHMARK_SERVICE_MAP.get(id);
}

export function resolveSelectedThreeDServices(
  ids: readonly string[],
): readonly ThreeDServiceProfile[] {
  const resolved: ThreeDServiceProfile[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const item = THREE_D_BENCHMARK_SERVICE_MAP.get(id);
    if (item) {
      seen.add(id);
      resolved.push(item);
    }
  }
  return resolved;
}
