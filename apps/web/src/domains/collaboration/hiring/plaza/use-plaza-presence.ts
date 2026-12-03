/**
 * 광장에 들어와 있는 사람(서버 presence). `plaza.presence_updated` 사건에 다시 불러온다.
 * 변환(신선도·내 id 제외·모르는 도구 버림)은 `adaptPresence`가 불러온 순간의 시각으로 한다.
 */

import { useState, useSyncExternalStore } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { PlazaPresenceItem } from "@/platform/studio-ecosystem-client";

import { usePlazaPollerWiring } from "./use-plaza-connection";
import { PlazaPoller } from "./plaza-resource";
import type { PlazaResource } from "./plaza-resource";

export const PRESENCE_REFRESH_EVENTS: readonly string[] = Object.freeze(["plaza.presence_updated"]);

export interface PlazaPresenceSnapshot {
  readonly items: readonly PlazaPresenceItem[];
  /** 불러온 시각(신선도 계산 기준). */
  readonly fetchedAtMs: number;
}

async function fetchPresence(): Promise<PlazaPresenceSnapshot> {
  const response = await studioEcosystemClient.listPlazaPresence();
  return { items: Array.isArray(response?.items) ? response.items : [], fetchedAtMs: Date.now() };
}

export interface PlazaPresenceResource {
  readonly resource: PlazaResource<PlazaPresenceSnapshot>;
  readonly reload: () => void;
}

export function usePlazaPresence(): PlazaPresenceResource {
  const [poller] = useState(() => new PlazaPoller(fetchPresence, (data) => data.items.length === 0));
  usePlazaPollerWiring(poller, PRESENCE_REFRESH_EVENTS);
  const resource = useSyncExternalStore(poller.subscribe, poller.getSnapshot, poller.getSnapshot);
  return { resource, reload: poller.request };
}
