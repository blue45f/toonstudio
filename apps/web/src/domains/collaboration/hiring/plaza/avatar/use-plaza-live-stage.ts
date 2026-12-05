/**
 * 구인 광장 가상 스튜디오 무대 동기화 훅.
 * - 로컬 저장소(`toonstudio.plaza.stagePrefs`)에 무대 보기·배경 테마·내 캐릭터·머리 위 간판·효과음 설정을 보존한다.
 * - SSE 스트림(`plaza.message_posted`, `plaza.emote_triggered`, `plaza.party_created`)과 다중 탭 `BroadcastChannel`을 결합해
 *   아바타 머리 위 말풍선, 감정 이펙트, 광장 전광판 티커, 동시 보행 피어를 끊김 없이 갱신한다.
 * - 영감의 분수대 버프, 모닥불 커피 건배, 오늘의 작화 궁합 캡슐 상호작용을 처리한다.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";
import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";

import { usePlazaCopy } from "../plaza-copy";
import { PLAZA_STORAGE_KEYS, readPlazaStorage, writePlazaStorage } from "../plaza-local-store";
import type {
  PlazaActor,
  PlazaAvatarArchetypeId,
  PlazaEmoteId,
  PlazaFacing,
  PlazaLandmarkId,
  PlazaLiveness,
  PlazaSelf,
  PlazaStageThemeId,
  PlazaVisualMode,
  PlazaZoneId,
} from "../plaza-types";

import {
  FORTUNE_COPY_KEYS,
  PLAZA_AVATAR_ARCHETYPES,
  PLAZA_EMOTE_SPECS,
  PLAZA_STAGE_THEMES,
  normalizeSpeakerKey,
  resolveArchetypeForRole,
  type LiveWalkingPeer,
} from "./plaza-avatar-catalog";

const STAGE_CHANNEL_NAME = "toonstudio-recruitment-plaza-stage";
const SPEECH_TTL_MS = 9_000;
const EMOTE_TTL_MS = 5_000;
const TICKER_TTL_MS = 12_000;
const PEER_TTL_MS = 45_000;
const FOUNTAIN_BUFF_SEC = 45;
const MOVE_THROTTLE_MS = 120;

export const SELF_SPEAKER_KEY = "__self__";

interface StoredStagePrefs {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly archetypeId: PlazaAvatarArchetypeId | null;
  readonly headline: string;
  readonly soundEnabled: boolean;
}

const DEFAULT_PREFS: StoredStagePrefs = Object.freeze({
  visualMode: "studio",
  themeId: "creator-plaza",
  archetypeId: null,
  headline: "",
  soundEnabled: false,
});

function readStagePrefs(): StoredStagePrefs {
  const raw = readPlazaStorage("local", PLAZA_STORAGE_KEYS.stagePrefs);
  if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
  const rec = raw as Record<string, unknown>;
  const visualMode: PlazaVisualMode = rec.visualMode === "blueprint" ? "blueprint" : "studio";
  const themeId = PLAZA_STAGE_THEMES.some((t) => t.id === rec.themeId)
    ? (rec.themeId as PlazaStageThemeId)
    : "creator-plaza";
  const archetypeId = PLAZA_AVATAR_ARCHETYPES.some((a) => a.id === rec.archetypeId)
    ? (rec.archetypeId as PlazaAvatarArchetypeId)
    : null;
  const headline = typeof rec.headline === "string" ? rec.headline.trim().slice(0, 48) : "";
  const soundEnabled = rec.soundEnabled === true;
  return { visualMode, themeId, archetypeId, headline, soundEnabled };
}

type StageBroadcastPacket =
  | {
      readonly kind: "move";
      readonly peerId: string;
      readonly name: string;
      readonly archetypeId: PlazaAvatarArchetypeId;
      readonly x: number;
      readonly y: number;
      readonly facing: PlazaFacing;
      readonly headline: string;
      readonly emoteId?: PlazaEmoteId;
    }
  | {
      readonly kind: "bubble";
      readonly peerId: string;
      readonly senderName: string;
      readonly text: string;
    }
  | {
      readonly kind: "emote";
      readonly peerId: string;
      readonly senderName: string;
      readonly emoteId: PlazaEmoteId;
    }
  | {
      readonly kind: "leave";
      readonly peerId: string;
    };

let lastChimeAtMs = 0;

/** 사용자가 효과음을 직접 켰을 때만 짧은 무해성 화음 피드백을 재생한다. */
function playGentleChime(enabled: boolean, baseHz: number): void {
  if (!enabled || typeof window === "undefined") return;
  const nowMs = Date.now();
  if (nowMs - lastChimeAtMs < 80) return;
  lastChimeAtMs = nowMs;
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof AudioCtx !== "function") return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(baseHz, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 1.25, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.035, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    window.setTimeout(() => {
      if (ctx.state !== "closed") {
        void ctx.close().catch(() => undefined);
      }
    }, 260);
  } catch {
    // 오디오 컨텍스트가 제한된 환경에서는 조용히 건너뛴다.
  }
}

export interface SpeechBubbleEntry {
  readonly text: string;
  readonly senderName: string;
  readonly expiresAtMs: number;
}

export interface EmoteBurstEntry {
  readonly emoteId: PlazaEmoteId;
  readonly expiresAtMs: number;
}

export interface PlazaStageTickerItem {
  readonly id: string;
  readonly kind: "post" | "shout";
  readonly postId?: string;
  readonly senderName?: string;
  readonly text: string;
  readonly expiresAtMs: number;
}

export interface UsePlazaLiveStageOptions {
  readonly actor: PlazaActor;
  readonly self: PlazaSelf;
  readonly liveness: PlazaLiveness;
  readonly activeZone: PlazaZoneId | null;
  readonly streamEvents: readonly EcosystemStreamEvent[];
  readonly onOpenInterviewRoom?: () => void;
  readonly onShareFortuneToChat?: (text: string) => void;
}

export interface PlazaLiveStageState {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly headline: string;
  readonly soundEnabled: boolean;
  readonly fountainBuffSecLeft: number;
  readonly campfireCheers: number;
  readonly stageToast: string | null;
  readonly latestTicker: PlazaStageTickerItem | null;
  readonly fortuneOpen: boolean;
  readonly fortuneIndex: number;
  readonly peers: readonly LiveWalkingPeer[];
  readonly speechBySpeaker: ReadonlyMap<string, SpeechBubbleEntry>;
  readonly emotesBySpeaker: ReadonlyMap<string, EmoteBurstEntry>;
  readonly setVisualMode: (mode: PlazaVisualMode) => void;
  readonly setThemeId: (themeId: PlazaStageThemeId) => void;
  readonly setArchetypeId: (id: PlazaAvatarArchetypeId) => void;
  readonly setHeadline: (headline: string) => void;
  readonly toggleSound: () => void;
  readonly triggerEmote: (emoteId: PlazaEmoteId) => void;
  readonly sendQuickBubble: (text: string) => void;
  readonly interactLandmark: (id: PlazaLandmarkId) => void;
  readonly dismissTicker: () => void;
  readonly redrawFortune: () => void;
  readonly closeFortune: () => void;
  readonly shareFortuneToChat: () => void;
  readonly broadcastSelfMove: (x: number, y: number, facing: PlazaFacing) => void;
}

export function usePlazaLiveStage(options: UsePlazaLiveStageOptions): PlazaLiveStageState {
  const { actor, self, liveness, activeZone, streamEvents, onOpenInterviewRoom, onShareFortuneToChat } = options;
  const { pc } = usePlazaCopy();
  const [prefs, setPrefs] = useState<StoredStagePrefs>(readStagePrefs);
  const [fountainBuffUntilMs, setFountainBuffUntilMs] = useState<number>(0);
  const [nowSecTick, setNowSecTick] = useState<number>(() => Date.now());
  const [campfireCheers, setCampfireCheers] = useState<number>(0);
  const [stageToast, setStageToast] = useState<string | null>(null);
  const [latestTicker, setLatestTicker] = useState<PlazaStageTickerItem | null>(null);
  const [fortuneOpen, setFortuneOpen] = useState<boolean>(false);
  const [fortuneIndex, setFortuneIndex] = useState<number>(0);
  const [peers, setPeers] = useState<readonly LiveWalkingPeer[]>([]);
  const [speechMap, setSpeechMap] = useState<ReadonlyMap<string, SpeechBubbleEntry>>(() => new Map());
  const [emoteMap, setEmoteMap] = useState<ReadonlyMap<string, EmoteBurstEntry>>(() => new Map());

  const peerIdRef = useRef<string>("");
  const channelRef = useRef<BroadcastChannel | null>(null);
  const seenEventIdsRef = useRef<Set<string> | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const lastPosRef = useRef<{ x: number; y: number; facing: PlazaFacing }>({ x: 600, y: 400, facing: "down" });

  const resolvedArchetype = useMemo(
    () => resolveArchetypeForRole(self.roleCode, prefs.archetypeId ?? undefined),
    [self.roleCode, prefs.archetypeId],
  );

  const selfDisplayName = useMemo(
    () => actor.displayName?.trim() || (actor.userId ? pc("self.fallbackName", { id: actor.userId.slice(0, 4) }) : pc("token.me")),
    [actor.displayName, actor.userId, pc],
  );

  const updatePrefs = useCallback((patch: Partial<StoredStagePrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writePlazaStorage("local", PLAZA_STORAGE_KEYS.stagePrefs, next);
      return next;
    });
  }, []);

  const recordBubble = useCallback((keys: readonly string[], senderName: string, text: string, ttlMs = SPEECH_TTL_MS) => {
    const clean = text.trim();
    if (!clean) return;
    const expiresAtMs = Date.now() + ttlMs;
    setSpeechMap((prev) => {
      const next = new Map(prev);
      for (const k of keys) {
        if (k) next.set(k, { text: clean, senderName, expiresAtMs });
      }
      return next;
    });
  }, []);

  const recordEmote = useCallback((keys: readonly string[], emoteId: PlazaEmoteId) => {
    const expiresAtMs = Date.now() + EMOTE_TTL_MS;
    setEmoteMap((prev) => {
      const next = new Map(prev);
      for (const k of keys) {
        if (k) next.set(k, { emoteId, expiresAtMs });
      }
      return next;
    });
  }, []);

  // 만료된 말풍선·이모트·전광판·다중 탭 피어 및 분수대 오라 타이머 정리
  useEffect(() => {
    const hasExpiring =
      fountainBuffUntilMs > Date.now() ||
      latestTicker !== null ||
      speechMap.size > 0 ||
      emoteMap.size > 0 ||
      peers.length > 0;
    if (!hasExpiring) return undefined;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowSecTick(now);
      setLatestTicker((prev) => (prev && prev.expiresAtMs <= now ? null : prev));
      setSpeechMap((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Map<string, SpeechBubbleEntry>();
        for (const [k, v] of prev) {
          if (v.expiresAtMs > now) next.set(k, v);
          else changed = true;
        }
        return changed ? next : prev;
      });
      setEmoteMap((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Map<string, EmoteBurstEntry>();
        for (const [k, v] of prev) {
          if (v.expiresAtMs > now) next.set(k, v);
          else changed = true;
        }
        return changed ? next : prev;
      });
      setPeers((prev) => {
        if (prev.length === 0) return prev;
        const kept = prev.filter((p) => now - p.updatedAtMs <= PEER_TTL_MS);
        return kept.length === prev.length ? prev : kept;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fountainBuffUntilMs, latestTicker, speechMap.size, emoteMap.size, peers.length]);

  // 다중 탭 BroadcastChannel 연결
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
    } catch {
      return undefined;
    }
    if (!peerIdRef.current) {
      peerIdRef.current = `plaza-peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    }
    const localPeerId = peerIdRef.current;
    channelRef.current = channel;

    const onMessage = (event: MessageEvent<StageBroadcastPacket>) => {
      const pkt = event.data;
      if (!pkt || typeof pkt !== "object" || pkt.peerId === localPeerId) return;
      if (pkt.kind === "leave") {
        setPeers((prev) => prev.filter((item) => item.peerId !== pkt.peerId));
        return;
      }
      if (pkt.kind === "move") {
        const peer: LiveWalkingPeer = {
          peerId: pkt.peerId,
          name: pkt.name || "Creator",
          archetypeId: pkt.archetypeId,
          x: pkt.x,
          y: pkt.y,
          facing: pkt.facing,
          ...(pkt.headline ? { headline: pkt.headline } : {}),
          ...(pkt.emoteId ? { emoteId: pkt.emoteId } : {}),
          updatedAtMs: Date.now(),
        };
        setPeers((prev) => [...prev.filter((item) => item.peerId !== peer.peerId), peer]);
        return;
      }
      if (pkt.kind === "bubble") {
        recordBubble([pkt.peerId, normalizeSpeakerKey(pkt.senderName)], pkt.senderName, pkt.text);
        setLatestTicker({
          id: `peer-bubble-${Date.now()}`,
          kind: "shout",
          senderName: pkt.senderName,
          text: pkt.text,
          expiresAtMs: Date.now() + TICKER_TTL_MS,
        });
        return;
      }
      if (pkt.kind === "emote") {
        recordEmote([pkt.peerId, normalizeSpeakerKey(pkt.senderName)], pkt.emoteId);
      }
    };

    channel.addEventListener("message", onMessage);
    return () => {
      try {
        channel.postMessage({ kind: "leave", peerId: localPeerId } satisfies StageBroadcastPacket);
      } catch {
        // 닫힌 채널 무시
      }
      channel.removeEventListener("message", onMessage);
      channel.close();
      channelRef.current = null;
    };
  }, [recordBubble, recordEmote]);

  // SSE 스트림 사건(plaza.message_posted, plaza.emote_triggered, plaza.party_created) → 말풍선·이모트·전광판 연동
  useEffect(() => {
    if (seenEventIdsRef.current === null) {
      seenEventIdsRef.current = new Set(streamEvents.map((e) => e.id));
      return;
    }
    const seen = seenEventIdsRef.current;
    if (seen.size > 500) {
      const keep = [...seen].slice(-250);
      seen.clear();
      for (const id of keep) seen.add(id);
    }
    const nowMs = Date.now();
    for (let i = streamEvents.length - 1; i >= 0; i -= 1) {
      const ev = streamEvents[i];
      if (!ev || seen.has(ev.id)) continue;
      seen.add(ev.id);
      const createdMs = typeof ev.createdAt === "string" ? Date.parse(ev.createdAt) : Number.NaN;
      if (Number.isFinite(createdMs) && nowMs - createdMs > 20_000) continue;
      if (ev.type === "plaza.message_posted") {
        const senderName = typeof ev.payload.senderName === "string" ? ev.payload.senderName.trim() : "";
        const text = typeof ev.payload.text === "string" ? ev.payload.text.trim() : "";
        if (text) {
          const keys = [normalizeSpeakerKey(senderName)];
          if (senderName && normalizeSpeakerKey(senderName) === normalizeSpeakerKey(selfDisplayName)) {
            keys.push(SELF_SPEAKER_KEY);
          }
          recordBubble(keys, senderName, text);
          setLatestTicker({
            id: ev.id,
            kind: "shout",
            senderName,
            text,
            expiresAtMs: nowMs + TICKER_TTL_MS,
          });
        }
      } else if (ev.type === "plaza.emote_triggered") {
        const senderId = typeof ev.payload.senderId === "string" ? ev.payload.senderId : "";
        const senderName = typeof ev.payload.senderName === "string" ? ev.payload.senderName.trim() : "";
        const emoteId = typeof ev.payload.emoteId === "string" ? ev.payload.emoteId : "";
        if (PLAZA_EMOTE_SPECS.some((s) => s.id === emoteId)) {
          const validEmote = emoteId as PlazaEmoteId;
          const keys = [senderId, normalizeSpeakerKey(senderName)];
          if (actor.userId && senderId === actor.userId) keys.push(SELF_SPEAKER_KEY);
          recordEmote(keys, validEmote);
        }
      } else if (ev.type === "plaza.party_created") {
        const partyId = typeof ev.payload.partyId === "string" ? ev.payload.partyId : undefined;
        const title = typeof ev.payload.title === "string" ? ev.payload.title.trim() : "";
        if (title) {
          setLatestTicker({
            id: ev.id,
            kind: "post",
            ...(partyId ? { postId: partyId } : {}),
            text: title,
            expiresAtMs: nowMs + TICKER_TTL_MS,
          });
        }
      }
    }
  }, [streamEvents, selfDisplayName, actor.userId, recordBubble, recordEmote]);

  const broadcastSelfMove = useCallback(
    (x: number, y: number, facing: PlazaFacing) => {
      lastPosRef.current = { x, y, facing };
      const now = Date.now();
      if (now - lastMoveSentRef.current < MOVE_THROTTLE_MS) return;
      lastMoveSentRef.current = now;
      const ch = channelRef.current;
      const peerId = peerIdRef.current;
      if (!ch || !peerId) return;
      const selfEmote = emoteMap.get(SELF_SPEAKER_KEY)?.emoteId;
      try {
        ch.postMessage({
          kind: "move",
          peerId,
          name: selfDisplayName,
          archetypeId: resolvedArchetype,
          x: Math.round(x),
          y: Math.round(y),
          facing,
          headline: prefs.headline,
          ...(selfEmote ? { emoteId: selfEmote } : {}),
        } satisfies StageBroadcastPacket);
      } catch {
        // 전송 실패 무시
      }
    },
    [selfDisplayName, resolvedArchetype, prefs.headline, emoteMap],
  );

  const triggerEmote = useCallback(
    (emoteId: PlazaEmoteId) => {
      recordEmote([SELF_SPEAKER_KEY, actor.userId ?? "", normalizeSpeakerKey(selfDisplayName)], emoteId);
      playGentleChime(prefs.soundEnabled, 523.25);
      const ch = channelRef.current;
      const peerId = peerIdRef.current;
      if (ch && peerId) {
        try {
          ch.postMessage({ kind: "emote", peerId, senderName: selfDisplayName, emoteId } satisfies StageBroadcastPacket);
        } catch {
          // 무시
        }
      }
      if (actor.userId && liveness !== "offline" && liveness !== "down") {
        void studioEcosystemClient
          .triggerPlazaEmote({
            senderId: actor.userId,
            senderName: selfDisplayName,
            emoteId,
            zoneId: activeZone,
          })
          .catch(() => undefined);
      }
    },
    [actor.userId, selfDisplayName, activeZone, liveness, prefs.soundEnabled, recordEmote],
  );

  const sendQuickBubble = useCallback(
    (rawText: string) => {
      const clean = rawText.trim().slice(0, 140);
      if (clean.length < 2) return;
      recordBubble([SELF_SPEAKER_KEY, actor.userId ?? "", normalizeSpeakerKey(selfDisplayName)], selfDisplayName, clean);
      playGentleChime(prefs.soundEnabled, 659.25);
      const ch = channelRef.current;
      const peerId = peerIdRef.current;
      if (ch && peerId) {
        try {
          ch.postMessage({ kind: "bubble", peerId, senderName: selfDisplayName, text: clean } satisfies StageBroadcastPacket);
        } catch {
          // 무시
        }
      }
      if (!actor.userId) {
        requestAuthModalOpen({ reason: "protected-action", source: "plaza-talk" });
        return;
      }
      if (liveness !== "offline" && liveness !== "down") {
        void studioEcosystemClient
          .postPlazaMessage({
            partyId: null,
            senderName: selfDisplayName,
            text: clean,
          })
          .catch(() => undefined);
      }
    },
    [actor.userId, selfDisplayName, liveness, prefs.soundEnabled, recordBubble],
  );

  const setHeadline = useCallback(
    (nextHeadline: string) => {
      const clean = nextHeadline.trim().slice(0, 48);
      updatePrefs({ headline: clean });
      const { x, y, facing } = lastPosRef.current;
      if (actor.userId && self.visible && self.roleCode && self.availability && self.cutRateKrw && liveness !== "offline") {
        void studioEcosystemClient
          .upsertPlazaPresence({
            userId: actor.userId,
            nickname: selfDisplayName,
            roleCode: self.roleCode,
            availability:
              self.availability === "now"
                ? "urgent-sub-ready"
                : self.availability === "with-notice"
                  ? "online-ready"
                  : "busy",
            tools: [...self.tools],
            cutRateKrw: self.cutRateKrw,
            avatarArchetype: resolvedArchetype,
            headline: clean,
            floorX: Math.round(x),
            floorY: Math.round(y),
            facing,
          })
          .catch(() => undefined);
      }
    },
    [actor.userId, self, selfDisplayName, resolvedArchetype, liveness, updatePrefs],
  );

  const interactLandmark = useCallback(
    (id: PlazaLandmarkId) => {
      if (id === "inspiration-fountain") {
        const until = Date.now() + FOUNTAIN_BUFF_SEC * 1000;
        setFountainBuffUntilMs(until);
        setNowSecTick(Date.now());
        triggerEmote("sparkle-focus");
        setStageToast(pc("landmark.fountainToast"));
        return;
      }
      if (id === "campfire-coffee") {
        setCampfireCheers((prev) => {
          const next = prev + 1;
          setStageToast(pc("landmark.campfireToast", { n: next }));
          return next;
        });
        triggerEmote("coffee-cheers");
        return;
      }
      if (id === "fortune-capsule") {
        setFortuneIndex((prev) => (prev + 1) % FORTUNE_COPY_KEYS.length);
        setFortuneOpen(true);
        playGentleChime(prefs.soundEnabled, 783.99);
        return;
      }
      if (id === "interview-conservatory") {
        onOpenInterviewRoom?.();
      }
    },
    [pc, prefs.soundEnabled, triggerEmote, onOpenInterviewRoom],
  );

  const dismissTicker = useCallback(() => setLatestTicker(null), []);

  const redrawFortune = useCallback(() => {
    setFortuneIndex((prev) => (prev + 1) % FORTUNE_COPY_KEYS.length);
    playGentleChime(prefs.soundEnabled, 783.99);
  }, [prefs.soundEnabled]);

  const closeFortune = useCallback(() => setFortuneOpen(false), []);

  const shareFortuneToChat = useCallback(() => {
    const key = FORTUNE_COPY_KEYS[fortuneIndex % FORTUNE_COPY_KEYS.length];
    const text = pc(key);
    setFortuneOpen(false);
    onShareFortuneToChat?.(text);
  }, [fortuneIndex, pc, onShareFortuneToChat]);

  const fountainBuffSecLeft = Math.max(0, Math.ceil((fountainBuffUntilMs - nowSecTick) / 1000));

  return {
    visualMode: prefs.visualMode,
    themeId: prefs.themeId,
    archetypeId: resolvedArchetype,
    headline: prefs.headline,
    soundEnabled: prefs.soundEnabled,
    fountainBuffSecLeft,
    campfireCheers,
    stageToast,
    latestTicker,
    fortuneOpen,
    fortuneIndex,
    peers,
    speechBySpeaker: speechMap,
    emotesBySpeaker: emoteMap,
    setVisualMode: (visualMode) => updatePrefs({ visualMode }),
    setThemeId: (themeId) => updatePrefs({ themeId }),
    setArchetypeId: (archetypeId) => updatePrefs({ archetypeId }),
    setHeadline,
    toggleSound: () => updatePrefs({ soundEnabled: !prefs.soundEnabled }),
    triggerEmote,
    sendQuickBubble,
    interactLandmark,
    dismissTicker,
    redrawFortune,
    closeFortune,
    shareFortuneToChat,
    broadcastSelfMove,
  };
}
