/**
 * 구인 광장 무대 층 훅. 사실만 그린다.
 * - 무대 보기·바탕 무늬·내 캐릭터·머리 위 간판·효과음은 이 기기(`toonstudio.plaza.stagePrefs`)에 둔다.
 * - 다른 사람의 말풍선·반응·새 모집 전광판은 서버 스트림 사건(`plaza.message_posted`·`plaza.emote_triggered`·`plaza.party_created`)으로만 보인다.
 * - 같은 브라우저의 다른 탭은 사람이 아니다: 세지 않고, "내 다른 탭" 흐린 표지로만 넘긴다(좌표만 오간다).
 * - 외침은 보내지 않고 대화 탭 초안에 넣는다. 전송은 대화 탭의 범위를 말하는 단추 한 곳에서만 한다.
 * - 간판·캐릭터는 내 상태가 켜져 있을 때 서버에 올리고(걷는 좌표는 보내지 않는다), 실패는 무대 알림으로 보인다.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";
import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";

import { usePlazaCopy } from "../plaza-copy";
import { PLAZA_STORAGE_KEYS, readPlazaStorage, writePlazaStorage } from "../plaza-local-store";
import { usePlazaStore } from "../plaza-store";
import type {
  ExtendedWebtoonRoleCode,
  PlazaActor,
  PlazaAvatarArchetypeId,
  PlazaEmoteId,
  PlazaFacing,
  PlazaLandmarkId,
  PlazaLightingId,
  PlazaLiveness,
  PlazaSelf,
  PlazaStageThemeId,
  PlazaVisualMode,
  PlazaZoneId,
} from "../plaza-types";

import {
  PLAZA_AVATAR_ARCHETYPES,
  PLAZA_EMOTE_SPECS,
  PLAZA_REQUEST_TIP_KEYS,
  PLAZA_STAGE_THEMES,
  normalizeSpeakerKey,
  resolveArchetypeForRole,
  type PlazaOtherTab,
} from "./plaza-avatar-catalog";
import { resetPlazaStageStore, revealPlazaPane, runPlazaLandmark, usePlazaStageStore } from "./plaza-stage-store";
import { useOtherTabMarkers } from "./use-plaza-other-tabs";

const SPEECH_TTL_MS = 9_000;
const EMOTE_TTL_MS = 5_000;
const TICKER_TTL_MS = 12_000;
const STREAM_FRESH_MS = 20_000;

export const SELF_SPEAKER_KEY = "__self__";

interface StoredStagePrefs {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly archetypeId: PlazaAvatarArchetypeId | null;
  readonly headline: string;
  readonly soundEnabled: boolean;
}

const DEFAULT_PREFS: StoredStagePrefs = Object.freeze({
  visualMode: "studio",
  themeId: "creator-plaza",
  lightingId: "daylight",
  archetypeId: null,
  headline: "",
  soundEnabled: false,
});

const LIGHTING_IDS: readonly PlazaLightingId[] = ["daylight", "golden", "night"];

function readStagePrefs(): StoredStagePrefs {
  const raw = readPlazaStorage("local", PLAZA_STORAGE_KEYS.stagePrefs);
  if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
  const rec = raw as Record<string, unknown>;
  const visualMode: PlazaVisualMode = rec.visualMode === "blueprint" ? "blueprint" : "studio";
  const themeId = PLAZA_STAGE_THEMES.some((t) => t.id === rec.themeId) ? (rec.themeId as PlazaStageThemeId) : "creator-plaza";
  const lightingId: PlazaLightingId = LIGHTING_IDS.includes(rec.lightingId as PlazaLightingId) ? (rec.lightingId as PlazaLightingId) : "daylight";
  const archetypeId = PLAZA_AVATAR_ARCHETYPES.some((a) => a.id === rec.archetypeId) ? (rec.archetypeId as PlazaAvatarArchetypeId) : null;
  const headline = typeof rec.headline === "string" ? rec.headline.trim().slice(0, 48) : "";
  const soundEnabled = rec.soundEnabled === true;
  return { visualMode, themeId, lightingId, archetypeId, headline, soundEnabled };
}

let liveStagePrefsCache: StoredStagePrefs | null = null;
let lastSelfPublishedAppearanceKey: string | null = null;
let pendingSelfAppearance: {
  readonly archetypeId: PlazaAvatarArchetypeId | null;
  readonly headline: string;
} | null = null;

/** 상태 시트 저장 중 단일 upsert에 반영할 캐릭터·간판 임시 값을 올리거나 비운다. */
export function stagePendingSelfAppearance(
  archetypeId: PlazaAvatarArchetypeId | null | undefined,
  headline: string | undefined,
): void {
  if (headline === undefined) {
    pendingSelfAppearance = null;
    return;
  }
  pendingSelfAppearance = { archetypeId: archetypeId ?? null, headline };
}

/** 현재 저장된 내 캐릭터·머리 위 간판을 돌려준다(`setSelf` 단일 요청 병합용). */
export function readStageAppearance(roleCode: ExtendedWebtoonRoleCode | null): {
  readonly avatarArchetype: PlazaAvatarArchetypeId;
  readonly headline: string;
} {
  const prefs = liveStagePrefsCache ?? readStagePrefs();
  if (pendingSelfAppearance) {
    return {
      avatarArchetype: resolveArchetypeForRole(
        roleCode,
        pendingSelfAppearance.archetypeId ?? prefs.archetypeId ?? undefined,
      ),
      headline: pendingSelfAppearance.headline,
    };
  }
  return {
    avatarArchetype: resolveArchetypeForRole(roleCode, prefs.archetypeId ?? undefined),
    headline: prefs.headline,
  };
}

/** `PlazaSelfPresence`가 방금 올린 캐릭터·간판을 기록해 이중 쓰기를 막는다. */
export function recordSelfPublishedAppearance(
  userId: string,
  avatarArchetype: PlazaAvatarArchetypeId,
  headline: string,
): void {
  lastSelfPublishedAppearanceKey = `${userId}|${avatarArchetype}|${headline}`;
}

let lastChimeAtMs = 0;

async function releaseAudio(ctx: AudioContext): Promise<void> {
  try {
    if (ctx.state !== "closed") await ctx.close();
  } catch {
    // 이미 닫혔거나 브라우저가 닫기를 막은 경우. 사용자 동작과 무관한 정리라 알릴 것이 없다.
  }
}

/** 사용자가 효과음을 직접 켰을 때만 짧은 화음을 낸다. */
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
    window.setTimeout(() => void releaseAudio(ctx), 260);
  } catch {
    // 오디오가 막힌 환경에서는 소리 없이 넘어간다(효과음은 꾸밈이다).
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
  /** 대화 탭 초안 넣기(보내지 않는다). 셸이 범위 낭독·탭 줄 스크롤까지 한다. */
  readonly onDraftToTalk?: (text: string) => void;
  /** 예전 이름. onDraftToTalk가 없을 때만 쓴다. */
  readonly onShareFortuneToChat?: (text: string) => void;
  /** 예전 계약. 면접실은 이제 앱 라우터 링크로 가므로 부르지 않는다. */
  readonly onOpenInterviewRoom?: () => void;
}

export interface PlazaLiveStageState {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly explicitArchetypeId: PlazaAvatarArchetypeId | null;
  readonly headline: string;
  readonly soundEnabled: boolean;
  /** 예전 분수대 꾸밈 시간. 이제 늘 0이다(셸의 aura 값이 따라 꺼진다). */
  readonly fountainBuffSecLeft: number;
  /** 무대 알림 한 줄(반응·간판 저장 실패). */
  readonly stageToast: string | null;
  readonly latestTicker: PlazaStageTickerItem | null;
  /** 작업 요청 팁 카드(예전 이름 그대로). */
  readonly fortuneOpen: boolean;
  readonly fortuneIndex: number;
  /** 같은 브라우저의 내 다른 탭 표지. 사람이 아니다. */
  readonly peers: readonly PlazaOtherTab[];
  readonly speechBySpeaker: ReadonlyMap<string, SpeechBubbleEntry>;
  readonly emotesBySpeaker: ReadonlyMap<string, EmoteBurstEntry>;
  readonly setVisualMode: (mode: PlazaVisualMode) => void;
  readonly setThemeId: (themeId: PlazaStageThemeId) => void;
  readonly setLightingId: (lightingId: PlazaLightingId) => void;
  readonly setArchetypeId: (id: PlazaAvatarArchetypeId) => void;
  readonly setHeadline: (headline: string) => void;
  readonly toggleSound: () => void;
  readonly triggerEmote: (emoteId: PlazaEmoteId) => void;
  /** 외침 문장을 대화 탭 초안에 넣는다(보내지 않는다). 손님은 로그인부터. */
  readonly draftShout: (text: string) => void;
  /** draftShout과 같다(셸 HUD prop 이름 호환). */
  readonly sendQuickBubble: (text: string) => void;
  readonly interactLandmark: (id: PlazaLandmarkId, origin?: Element | null) => void;
  readonly dismissTicker: () => void;
  readonly redrawFortune: () => void;
  readonly closeFortune: () => void;
  readonly shareFortuneToChat: () => void;
  readonly retryAppearance: () => void;
  readonly broadcastSelfMove: (x: number, y: number, facing: PlazaFacing) => void;
}

/** 서버 상태 값(plaza-presence-adapter와 같은 대응). 이 훅이 어댑터 전체를 끌어오지 않게 여기 둔다. */
function serverAvailability(availability: NonNullable<PlazaSelf["availability"]>): "urgent-sub-ready" | "online-ready" | "busy" {
  return availability === "now" ? "urgent-sub-ready" : availability === "with-notice" ? "online-ready" : "busy";
}

function readyToPublish(actor: PlazaActor, self: PlazaSelf, liveness: PlazaLiveness): boolean {
  return Boolean(
    actor.userId && self.visible && self.roleCode && self.availability && self.cutRateKrw && self.tools.length > 0 &&
      liveness !== "offline" && liveness !== "down" && liveness !== "loading",
  );
}

export function usePlazaLiveStage(options: UsePlazaLiveStageOptions): PlazaLiveStageState {
  const { actor, self, liveness, activeZone, streamEvents, onDraftToTalk, onShareFortuneToChat } = options;
  const { pc } = usePlazaCopy();
  const [prefs, setPrefs] = useState<StoredStagePrefs>(() => {
    const initial = readStagePrefs();
    liveStagePrefsCache = initial;
    return initial;
  });
  const prefsRef = useRef<StoredStagePrefs>(prefs);
  const [appearanceDirty, setAppearanceDirty] = useState(0);
  const [latestTicker, setLatestTicker] = useState<PlazaStageTickerItem | null>(null);
  const [speechMap, setSpeechMap] = useState<ReadonlyMap<string, SpeechBubbleEntry>>(() => new Map());
  const [emoteMap, setEmoteMap] = useState<ReadonlyMap<string, EmoteBurstEntry>>(() => new Map());
  const tipOpen = usePlazaStageStore((s) => s.tipOpen);
  const tipIndex = usePlazaStageStore((s) => s.tipIndex);
  const notice = usePlazaStageStore((s) => s.notice);
  const appearanceRetry = usePlazaStageStore((s) => s.appearanceRetry);
  const seenEventIdsRef = useRef<Set<string> | null>(null);
  const publishedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const { otherTabs, broadcastSelfMove } = useOtherTabMarkers();

  const resolvedArchetype = useMemo(() => resolveArchetypeForRole(self.roleCode, prefs.archetypeId ?? undefined), [self.roleCode, prefs.archetypeId]);
  const selfDisplayName = useMemo(
    () => actor.displayName?.trim() || (actor.userId ? pc("self.fallbackName", { id: actor.userId.slice(0, 4) }) : pc("token.me")),
    [actor.displayName, actor.userId, pc],
  );
  const draftToTalk = onDraftToTalk ?? onShareFortuneToChat;

  useEffect(() => {
    mountedRef.current = true;
    liveStagePrefsCache = prefsRef.current;
    return () => {
      mountedRef.current = false;
      liveStagePrefsCache = null;
      lastSelfPublishedAppearanceKey = null;
      resetPlazaStageStore();
    };
  }, []);

  useEffect(() => {
    usePlazaStageStore.getState().setGuest(!actor.userId);
  }, [actor.userId]);

  const updatePrefs = useCallback((patch: Partial<StoredStagePrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    liveStagePrefsCache = next;
    writePlazaStorage("local", PLAZA_STORAGE_KEYS.stagePrefs, next);
    setPrefs(next);
  }, []);

  const recordBubble = useCallback((keys: readonly string[], senderName: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const expiresAtMs = Date.now() + SPEECH_TTL_MS;
    setSpeechMap((prev) => {
      const next = new Map(prev);
      for (const k of keys) if (k) next.set(k, { text: clean, senderName, expiresAtMs });
      return next;
    });
  }, []);

  const recordEmote = useCallback((keys: readonly string[], emoteId: PlazaEmoteId) => {
    const expiresAtMs = Date.now() + EMOTE_TTL_MS;
    setEmoteMap((prev) => {
      const next = new Map(prev);
      for (const k of keys) if (k) next.set(k, { emoteId, expiresAtMs });
      return next;
    });
  }, []);

  // 만료된 말풍선·반응·전광판 정리
  useEffect(() => {
    if (latestTicker === null && speechMap.size === 0 && emoteMap.size === 0) return undefined;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setLatestTicker((prev) => (prev && prev.expiresAtMs <= now ? null : prev));
      setSpeechMap((prev) => pruneExpired(prev, now));
      setEmoteMap((prev) => pruneExpired(prev, now));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [latestTicker, speechMap.size, emoteMap.size]);

  // 서버 스트림 사건 → 말풍선·반응·전광판(처음 받은 묶음은 지난 일이라 건너뛴다)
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
      if (Number.isFinite(createdMs) && nowMs - createdMs > STREAM_FRESH_MS) continue;
      if (ev.type === "plaza.message_posted") {
        const senderName = typeof ev.payload.senderName === "string" ? ev.payload.senderName.trim() : "";
        const text = typeof ev.payload.text === "string" ? ev.payload.text.trim() : "";
        if (!text) continue;
        const keys = [normalizeSpeakerKey(senderName)];
        if (senderName && normalizeSpeakerKey(senderName) === normalizeSpeakerKey(selfDisplayName)) keys.push(SELF_SPEAKER_KEY);
        recordBubble(keys, senderName, text);
        setLatestTicker({ id: ev.id, kind: "shout", senderName, text, expiresAtMs: nowMs + TICKER_TTL_MS });
      } else if (ev.type === "plaza.emote_triggered") {
        const senderId = typeof ev.payload.senderId === "string" ? ev.payload.senderId : "";
        const senderName = typeof ev.payload.senderName === "string" ? ev.payload.senderName.trim() : "";
        const emoteId = typeof ev.payload.emoteId === "string" ? ev.payload.emoteId : "";
        if (!PLAZA_EMOTE_SPECS.some((spec) => spec.id === emoteId)) continue;
        const keys = [senderId, normalizeSpeakerKey(senderName)];
        if (actor.userId && senderId === actor.userId) keys.push(SELF_SPEAKER_KEY);
        recordEmote(keys, emoteId as PlazaEmoteId);
      } else if (ev.type === "plaza.party_created") {
        const partyId = typeof ev.payload.partyId === "string" ? ev.payload.partyId : undefined;
        const title = typeof ev.payload.title === "string" ? ev.payload.title.trim() : "";
        if (title) setLatestTicker({ id: ev.id, kind: "post", ...(partyId ? { postId: partyId } : {}), text: title, expiresAtMs: nowMs + TICKER_TTL_MS });
      }
    }
  }, [streamEvents, selfDisplayName, actor.userId, recordBubble, recordEmote]);

  // 간판·캐릭터 올리기: 내 상태가 켜져 있을 때만, 바뀐 값을 한 번. 걷는 좌표는 보내지 않는다.
  useEffect(() => {
    if (!readyToPublish(actor, self, liveness) || !actor.userId || !self.roleCode || !self.availability || !self.cutRateKrw) return;
    const customized = prefs.headline !== "" || prefs.archetypeId !== null;
    if (publishedRef.current === null && !customized && appearanceDirty === 0 && appearanceRetry === 0) return;
    const baseKey = `${actor.userId}|${resolvedArchetype}|${prefs.headline}`;
    const key = `${baseKey}|${appearanceRetry}`;
    if (publishedRef.current === key) return;
    if (appearanceRetry === 0 && lastSelfPublishedAppearanceKey === baseKey) {
      lastSelfPublishedAppearanceKey = null;
      publishedRef.current = key;
      usePlazaStageStore.getState().clearNotice("appearance");
      return;
    }
    lastSelfPublishedAppearanceKey = null;
    publishedRef.current = key;
    studioEcosystemClient
      .upsertPlazaPresence({
        userId: actor.userId,
        nickname: selfDisplayName,
        roleCode: self.roleCode,
        availability: serverAvailability(self.availability),
        tools: [...self.tools],
        cutRateKrw: self.cutRateKrw,
        avatarArchetype: resolvedArchetype,
        headline: prefs.headline,
      })
      .then(
        () => {
          if (mountedRef.current) usePlazaStageStore.getState().clearNotice("appearance");
        },
        () => {
          if (!mountedRef.current) return;
          usePlazaStageStore.getState().showNotice({ kind: "appearance", text: pc("hud.appearanceFailed") });
        },
      );
  }, [actor, self, liveness, prefs.headline, prefs.archetypeId, resolvedArchetype, selfDisplayName, appearanceDirty, appearanceRetry, pc]);

  const triggerEmote = useCallback(
    (emoteId: PlazaEmoteId) => {
      recordEmote([SELF_SPEAKER_KEY, actor.userId ?? "", normalizeSpeakerKey(selfDisplayName)], emoteId);
      playGentleChime(prefs.soundEnabled, 523.25);
      const store = usePlazaStageStore.getState();
      // 손님은 반응 팝오버에 "이 화면에만 보여요"가 늘 적혀 있으므로 따로 알리지 않는다.
      if (!actor.userId) return;
      if (liveness === "offline" || liveness === "down") {
        store.showNotice({ kind: "reaction", text: pc("hud.reactOffline") });
        return;
      }
      studioEcosystemClient.triggerPlazaEmote({ senderId: actor.userId, senderName: selfDisplayName, emoteId, zoneId: activeZone }).then(
        () => {
          if (mountedRef.current) usePlazaStageStore.getState().clearNotice("reaction");
        },
        () => {
          if (mountedRef.current) usePlazaStageStore.getState().showNotice({ kind: "reaction", text: pc("hud.reactFailed") });
        },
      );
    },
    [actor.userId, selfDisplayName, activeZone, liveness, prefs.soundEnabled, recordEmote, pc],
  );

  const draftShout = useCallback(
    (rawText: string) => {
      const clean = rawText.trim().slice(0, 140);
      if (clean.length < 2) return;
      if (!actor.userId) {
        requestAuthModalOpen({ reason: "protected-action", source: "plaza-talk" });
        return;
      }
      if (draftToTalk) {
        draftToTalk(clean);
        return;
      }
      usePlazaStore.getState().setTalkDraft({ text: clean, targetId: null, targetProvenance: null });
      revealPlazaPane(null, false);
    },
    [actor.userId, draftToTalk],
  );

  const interactLandmark = useCallback(
    (id: PlazaLandmarkId, origin?: Element | null) => {
      runPlazaLandmark(id, origin ?? null);
      if (id === "fortune-capsule") playGentleChime(prefs.soundEnabled, 783.99);
    },
    [prefs.soundEnabled],
  );

  const shareFortuneToChat = useCallback(() => {
    const store = usePlazaStageStore.getState();
    const key = PLAZA_REQUEST_TIP_KEYS[store.tipIndex % PLAZA_REQUEST_TIP_KEYS.length];
    store.closeTip();
    const text = pc(key);
    if (draftToTalk) draftToTalk(text);
    else usePlazaStore.getState().setTalkDraft({ text, targetId: null, targetProvenance: null });
  }, [pc, draftToTalk]);

  const redrawFortune = useCallback(() => {
    usePlazaStageStore.getState().nextTip();
    playGentleChime(prefs.soundEnabled, 783.99);
  }, [prefs.soundEnabled]);

  const closeFortune = useCallback(() => usePlazaStageStore.getState().closeTip(), []);
  const dismissTicker = useCallback(() => setLatestTicker(null), []);
  const retryAppearance = useCallback(() => usePlazaStageStore.getState().retryAppearance(), []);

  return {
    visualMode: prefs.visualMode,
    themeId: prefs.themeId,
    lightingId: prefs.lightingId,
    archetypeId: resolvedArchetype,
    explicitArchetypeId: prefs.archetypeId,
    headline: prefs.headline,
    soundEnabled: prefs.soundEnabled,
    fountainBuffSecLeft: 0,
    stageToast: notice?.text ?? null,
    latestTicker,
    fortuneOpen: tipOpen,
    fortuneIndex: tipIndex,
    peers: otherTabs,
    speechBySpeaker: speechMap,
    emotesBySpeaker: emoteMap,
    setVisualMode: (visualMode) => updatePrefs({ visualMode }),
    setThemeId: (themeId) => updatePrefs({ themeId }),
    setLightingId: (lightingId) => updatePrefs({ lightingId }),
    setArchetypeId: (archetypeId) => {
      updatePrefs({ archetypeId });
      setAppearanceDirty((n) => n + 1);
    },
    setHeadline: (headline) => {
      updatePrefs({ headline: headline.trim().slice(0, 48) });
      setAppearanceDirty((n) => n + 1);
    },
    toggleSound: () => updatePrefs({ soundEnabled: !prefsRef.current.soundEnabled }),
    triggerEmote,
    draftShout,
    sendQuickBubble: draftShout,
    interactLandmark,
    dismissTicker,
    redrawFortune,
    closeFortune,
    shareFortuneToChat,
    retryAppearance,
    broadcastSelfMove,
  };
}

function pruneExpired<T extends { readonly expiresAtMs: number }>(prev: ReadonlyMap<string, T>, now: number): ReadonlyMap<string, T> {
  if (prev.size === 0) return prev;
  let changed = false;
  const next = new Map<string, T>();
  for (const [k, v] of prev) {
    if (v.expiresAtMs > now) next.set(k, v);
    else changed = true;
  }
  return changed ? next : prev;
}
