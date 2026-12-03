/**
 * 광장 연결 상태. "실시간"은 스트림이 붙어 있고 두 목록(사람·모집)이 최근에 서버에서 왔을 때만이다.
 * 순서: offline → live → polling → stale → down → loading.
 */

import type { EcosystemStreamStatus } from "@/platform/use-studio-ecosystem-stream";

import { resourceOkAt } from "./plaza-resource";
import type { PlazaResource } from "./plaza-resource";
import type { PlazaLiveness } from "./plaza-types";

/** 스트림이 붙어 있을 때 '실시간'으로 볼 수 있는 가장 오래된 성공 시각 차이. */
export const LIVE_WINDOW_MS = 90_000;
/** 스트림이 끊겨 30초 폴링일 때 '새로 고침 중'으로 볼 수 있는 차이. */
export const POLLING_WINDOW_MS = 70_000;
/** 첫 응답이 이보다 늦으면 불러오는 글을 '오래 걸리고 있어요'로 바꾼다. */
export const SLOW_LOAD_MS = 5_000;

export interface PlazaLivenessInput {
  readonly streamStatus: EcosystemStreamStatus;
  readonly online: boolean;
  readonly people: PlazaResource<unknown>;
  readonly posts: PlazaResource<unknown>;
  readonly now: number;
}

/** 두 목록 중 더 오래된 성공 시각. 하나라도 성공한 적이 없으면 null. */
export function plazaAsOf(people: PlazaResource<unknown>, posts: PlazaResource<unknown>): number | null {
  const a = resourceOkAt(people);
  const b = resourceOkAt(posts);
  if (a === null || b === null) return null;
  return Math.min(a, b);
}

/** 실패했거나, 실패 뒤 다시 시도하는 중. */
function hasError(resource: PlazaResource<unknown>): boolean {
  return resource.kind === "error" || (resource.kind === "loading" && resource.retrying);
}

export function derivePlazaLiveness(input: PlazaLivenessInput): PlazaLiveness {
  if (!input.online) return "offline";
  const asOf = plazaAsOf(input.people, input.posts);
  if (asOf !== null) {
    const age = input.now - asOf;
    if (input.streamStatus === "connected" && age <= LIVE_WINDOW_MS) return "live";
    if (input.streamStatus !== "connected" && age <= POLLING_WINDOW_MS) return "polling";
    return "stale";
  }
  if (hasError(input.people) || hasError(input.posts)) {
    // 한쪽은 아직 불러오는 중이면 그 결과를 기다린다. 둘 다 끝났는데 성공이 없을 때만 down.
    const settled = (r: PlazaResource<unknown>) => hasError(r) || r.kind === "ready" || r.kind === "empty";
    if (settled(input.people) && settled(input.posts)) return "down";
  }
  return "loading";
}

/** 첫 불러오기가 5초를 넘겼는지(불러오는 중일 때만 뜻이 있다). */
export function isPlazaSlowLoad(
  liveness: PlazaLiveness,
  resources: readonly PlazaResource<unknown>[],
  now: number,
): boolean {
  if (liveness !== "loading") return false;
  return resources.some((r) => r.kind === "loading" && !r.retrying && r.prevOkAt === undefined && now - r.sinceMs >= SLOW_LOAD_MS);
}
