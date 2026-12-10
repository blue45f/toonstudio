/**
 * 같은 브라우저에서 광장을 연 내 다른 탭의 걷는 자리. 사람이 아니므로 이름·캐릭터·말·반응을 주고받지 않고,
 * 좌표만 오간다(BroadcastChannel, 이 기기 밖으로 나가지 않는다). 화면은 "내 다른 탭" 흐린 표지로만 그린다.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { PlazaFacing } from "../plaza-types";

import type { PlazaOtherTab } from "./plaza-avatar-catalog";

const CHANNEL_NAME = "toonstudio-recruitment-plaza-own-tabs";
const TAB_TTL_MS = 45_000;
const MOVE_THROTTLE_MS = 120;

type OwnTabPacket =
  | { readonly kind: "move"; readonly tabId: string; readonly x: number; readonly y: number; readonly facing: PlazaFacing }
  | { readonly kind: "leave"; readonly tabId: string };

const FACINGS: ReadonlySet<string> = new Set(["down", "left", "right", "up"]);

function isPacket(value: unknown): value is OwnTabPacket {
  if (!value || typeof value !== "object") return false;
  const pkt = value as Record<string, unknown>;
  if (typeof pkt.tabId !== "string") return false;
  if (pkt.kind === "leave") return true;
  return pkt.kind === "move" && Number.isFinite(pkt.x) && Number.isFinite(pkt.y) && typeof pkt.facing === "string" && FACINGS.has(pkt.facing);
}

export interface OtherTabMarkers {
  readonly otherTabs: readonly PlazaOtherTab[];
  readonly broadcastSelfMove: (x: number, y: number, facing: PlazaFacing) => void;
}

export function useOtherTabMarkers(): OtherTabMarkers {
  const [otherTabs, setOtherTabs] = useState<readonly PlazaOtherTab[]>([]);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const tabIdRef = useRef<string>("");
  const lastSentRef = useRef(0);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return undefined;
    }
    if (!tabIdRef.current) tabIdRef.current = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const ownId = tabIdRef.current;
    channelRef.current = channel;
    const onMessage = (event: MessageEvent<unknown>) => {
      const pkt = event.data;
      if (!isPacket(pkt) || pkt.tabId === ownId) return;
      if (pkt.kind === "leave") {
        setOtherTabs((prev) => prev.filter((tab) => tab.tabId !== pkt.tabId));
        return;
      }
      const tab: PlazaOtherTab = { tabId: pkt.tabId, x: pkt.x, y: pkt.y, facing: pkt.facing, updatedAtMs: Date.now() };
      setOtherTabs((prev) => [...prev.filter((item) => item.tabId !== tab.tabId), tab]);
    };
    channel.addEventListener("message", onMessage);
    return () => {
      try {
        channel.postMessage({ kind: "leave", tabId: ownId } satisfies OwnTabPacket);
      } catch {
        // 닫히는 채널에 못 보내도 다른 탭은 45초 뒤 표지를 지운다.
      }
      channel.removeEventListener("message", onMessage);
      channel.close();
      channelRef.current = null;
    };
  }, []);

  // 오래 소식이 없는 탭 표지는 지운다.
  useEffect(() => {
    if (otherTabs.length === 0) return undefined;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setOtherTabs((prev) => {
        const kept = prev.filter((tab) => now - tab.updatedAtMs <= TAB_TTL_MS);
        return kept.length === prev.length ? prev : kept;
      });
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [otherTabs.length]);

  const broadcastSelfMove = useCallback((x: number, y: number, facing: PlazaFacing) => {
    const now = Date.now();
    if (now - lastSentRef.current < MOVE_THROTTLE_MS) return;
    lastSentRef.current = now;
    const channel = channelRef.current;
    if (!channel || !tabIdRef.current) return;
    try {
      channel.postMessage({ kind: "move", tabId: tabIdRef.current, x: Math.round(x), y: Math.round(y), facing } satisfies OwnTabPacket);
    } catch {
      // 닫힌 채널: 다른 탭 표지가 잠시 멈출 뿐 광장 동작과 무관하다.
    }
  }, []);

  return { otherTabs, broadcastSelfMove };
}
