/**
 * 인계 신뢰 기록(서버). 시드·예시 기록은 빼고 `avatarId` → 기록 지도로 돌려준다.
 * 사람에게는 `avatarId === userId`일 때만 붙는다(`attachTrust`). 불러오지 못하면 빈 지도 — 줄을 그리지 않는다.
 */

import { useState, useSyncExternalStore } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { adaptTrust } from "./plaza-presence-adapter";
import { PlazaPoller, resourceData } from "./plaza-resource";
import type { PlazaTrust } from "./plaza-types";
import { usePlazaPollerWiring } from "./use-plaza-connection";

export const TRUST_REFRESH_EVENTS: readonly string[] = Object.freeze(["plaza.trust_updated"]);

const EMPTY_TRUST: ReadonlyMap<string, PlazaTrust> = new Map();

async function fetchTrust(): Promise<ReadonlyMap<string, PlazaTrust>> {
  const response = await studioEcosystemClient.listPlazaTrustBadges();
  return adaptTrust(Array.isArray(response?.items) ? response.items : []);
}

export function usePlazaTrust(): ReadonlyMap<string, PlazaTrust> {
  const [poller] = useState(() => new PlazaPoller(fetchTrust, (data) => data.size === 0));
  usePlazaPollerWiring(poller, TRUST_REFRESH_EVENTS);
  const resource = useSyncExternalStore(poller.subscribe, poller.getSnapshot, poller.getSnapshot);
  return resourceData(resource) ?? EMPTY_TRUST;
}
