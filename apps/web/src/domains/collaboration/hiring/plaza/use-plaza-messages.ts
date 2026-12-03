/**
 * 광장 대화 메시지: 범위(모집 하나 또는 광장 전체)의 목록 + 스트림 끼워 넣기 + 보내기.
 * - 서버는 모집 범위를 물어도 전체 글을 섞어 최근 50개를 준다 → `m.partyId === partyId`로 다시 거른다.
 * - 12초가 지나도 응답이 없으면 '늦음'으로 표시만 바꾼다. 요청은 끝까지 기다리고 다시 보내기를 주지 않는다.
 * - 응답보다 스트림 사건이 먼저 와도, 둘 다 와도 메시지는 하나다(늦은 성공 중복 0).
 * - 실패는 요청이 실제로 거절됐을 때만.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { PlazaLiveMessageItem } from "@/platform/studio-ecosystem-client";
import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";

import { isSeedMessageId, messageRoleOrNull, messageSenderOrNull } from "./plaza-provenance";
import type { SyncState } from "./plaza-types";

export const PLAZA_MESSAGE_LIMIT = 50;
export const PLAZA_SLOW_MS = 12_000;

export interface PlazaTalkMessage {
  readonly id: string;
  readonly partyId: string | null;
  /** 서버 기본 이름이면 null(화면은 '이름 없음'). */
  readonly senderName: string | null;
  readonly roleLabel: string | null;
  readonly text: string;
  readonly createdAtMs: number;
  readonly provenance: "server" | "example" | "local";
  readonly sync: SyncState;
}

interface LocalMessage {
  readonly id: string;
  readonly partyId: string | null;
  readonly senderName: string;
  readonly text: string;
  readonly createdAtMs: number;
  readonly sync: SyncState;
}

interface State {
  readonly server: Readonly<Record<string, PlazaLiveMessageItem>>;
  readonly locals: readonly LocalMessage[];
}

export interface UsePlazaMessagesOptions {
  /** null = 광장 전체. */
  readonly partyId: string | null;
  readonly streamEvents: readonly EcosystemStreamEvent[];
  readonly includeExamples: boolean;
}

export interface UsePlazaMessagesResult {
  readonly status: "loading" | "ready" | "error";
  readonly messages: readonly PlazaTalkMessage[];
  /** 서버가 한 번에 주는 최대 개수에 닿았다. */
  readonly atLimit: boolean;
  readonly reload: () => void;
  readonly send: (text: string, senderName: string) => void;
  readonly resend: (localId: string) => void;
  readonly discard: (localId: string) => void;
}

function fromStreamPayload(payload: Readonly<Record<string, unknown>>): PlazaLiveMessageItem | null {
  const { id, partyId, senderName, roleLabel, text, createdAt } = payload;
  if (typeof id !== "string" || typeof text !== "string" || typeof senderName !== "string") return null;
  return {
    id,
    partyId: typeof partyId === "string" ? partyId : null,
    senderName,
    roleLabel: typeof roleLabel === "string" ? roleLabel : "",
    text,
    createdAt: typeof createdAt === "string" ? createdAt : new Date().toISOString(),
  };
}

/** 서버 기록을 넣는다. 같은 내용의 보내는 중 메시지가 있으면 그 하나를 지운다(중복 0). */
function absorbServer(state: State, item: PlazaLiveMessageItem): State {
  if (state.server[item.id]) return state;
  const index = state.locals.findIndex(
    (local) => local.sync !== "failed" && local.text === item.text && local.senderName === item.senderName && local.partyId === item.partyId,
  );
  const locals = index >= 0 ? state.locals.filter((_, i) => i !== index) : state.locals;
  return { server: { ...state.server, [item.id]: item }, locals };
}

function toTalk(item: PlazaLiveMessageItem): PlazaTalkMessage {
  const created = Date.parse(item.createdAt);
  return {
    id: item.id,
    partyId: item.partyId,
    senderName: messageSenderOrNull(item.senderName),
    roleLabel: messageRoleOrNull(item.roleLabel),
    text: item.text,
    createdAtMs: Number.isFinite(created) ? created : 0,
    provenance: isSeedMessageId(item.id) ? "example" : "server",
    sync: "synced",
  };
}

export function usePlazaMessages({ partyId, streamEvents, includeExamples }: UsePlazaMessagesOptions): UsePlazaMessagesResult {
  const [state, setState] = useState<State>({ server: {}, locals: [] });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [atLimit, setAtLimit] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const seenEvents = useRef<Set<string>>(new Set());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const pending = timers.current;
    return () => {
      mounted.current = false;
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setStatus("loading");
    studioEcosystemClient.listPlazaMessages(partyId ?? undefined).then(
      (res) => {
        if (!active) return;
        const items = Array.isArray(res.items) ? res.items : [];
        setState((prev) => items.reduce<State>((acc, item) => absorbServer(acc, item), prev));
        setAtLimit(items.length >= PLAZA_MESSAGE_LIMIT);
        setStatus("ready");
      },
      () => {
        if (active) setStatus("error");
      },
    );
    return () => {
      active = false;
    };
  }, [partyId, reloadKey]);

  useEffect(() => {
    const fresh: PlazaLiveMessageItem[] = [];
    for (let i = streamEvents.length - 1; i >= 0; i -= 1) {
      const event = streamEvents[i];
      if (seenEvents.current.has(event.id)) continue;
      seenEvents.current.add(event.id);
      if (event.type !== "plaza.message_posted") continue;
      const item = fromStreamPayload(event.payload);
      if (item) fresh.push(item);
    }
    if (fresh.length > 0) setState((prev) => fresh.reduce<State>((acc, item) => absorbServer(acc, item), prev));
  }, [streamEvents]);

  const setLocalSync = useCallback((localId: string, sync: SyncState) => {
    setState((prev) => ({ ...prev, locals: prev.locals.map((local) => (local.id === localId ? { ...local, sync } : local)) }));
  }, []);

  const deliver = useCallback(
    (local: LocalMessage) => {
      const timer = setTimeout(() => {
        timers.current.delete(local.id);
        if (mounted.current) setLocalSync(local.id, "slow");
      }, PLAZA_SLOW_MS);
      timers.current.set(local.id, timer);
      const settle = () => {
        clearTimeout(timer);
        timers.current.delete(local.id);
      };
      studioEcosystemClient.postPlazaMessage({ partyId: local.partyId, senderName: local.senderName, text: local.text }).then(
        (record) => {
          settle();
          if (!mounted.current) return;
          setState((prev) => {
            const withoutLocal = { ...prev, locals: prev.locals.filter((item) => item.id !== local.id) };
            return prev.server[record.id] ? withoutLocal : { ...withoutLocal, server: { ...prev.server, [record.id]: record } };
          });
        },
        () => {
          settle();
          if (mounted.current) setLocalSync(local.id, "failed");
        },
      );
    },
    [setLocalSync],
  );

  const send = useCallback(
    (text: string, senderName: string) => {
      const local: LocalMessage = {
        id: `local-msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        partyId,
        senderName,
        text,
        createdAtMs: Date.now(),
        sync: "pending",
      };
      setState((prev) => ({ ...prev, locals: [...prev.locals, local] }));
      deliver(local);
    },
    [deliver, partyId],
  );

  const resend = useCallback(
    (localId: string) => {
      const local = state.locals.find((item) => item.id === localId);
      if (!local || local.sync !== "failed") return;
      setLocalSync(localId, "pending");
      deliver({ ...local, sync: "pending" });
    },
    [deliver, setLocalSync, state.locals],
  );

  const discard = useCallback((localId: string) => {
    setState((prev) => ({ ...prev, locals: prev.locals.filter((item) => item.id !== localId) }));
  }, []);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);

  const serverMessages = Object.values(state.server)
    .map(toTalk)
    .filter((m) => m.partyId === partyId && (includeExamples || m.provenance !== "example"));
  const localMessages: PlazaTalkMessage[] = state.locals
    .filter((local) => local.partyId === partyId)
    .map((local) => ({ ...local, roleLabel: null, provenance: "local" }));
  const messages = [...serverMessages.sort((a, b) => a.createdAtMs - b.createdAtMs), ...localMessages];

  return { status, messages, atLimit, reload, send, resend, discard };
}
