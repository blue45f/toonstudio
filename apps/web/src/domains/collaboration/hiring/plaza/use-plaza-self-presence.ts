/**
 * 내 상태 알리기. userId는 로그인 ID(고정 ID 없음), 손님이면 서버를 부르지 않는다.
 * 켜기는 `upsertPlazaPresence` 1회가 성공해야 켜짐. 보이는 동안 4분마다 다시 올리고, 숨으면 멈춘다.
 * 서버는 빈 이름·도구·금액을 기본값으로 채우므로 이름(세션 이름 또는 "작가 {id 앞 4자}")·도구 1–5개·금액 5,000원 이상을 꼭 보낸다.
 * 켜짐·설정은 `localStorage["toonstudio.plaza.self.<userId>"]`.
 */

import { useEffect, useState, useSyncExternalStore } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { readStageAppearance, recordSelfPublishedAppearance } from "./avatar/use-plaza-live-stage";
import { readPlazaStorage, PLAZA_STORAGE_KEYS, writePlazaStorage } from "./plaza-local-store";
import { isProductionTool, isRoleCode, toServerAvailability } from "./plaza-presence-adapter";
import { SERVER_DEFAULTS } from "./plaza-provenance";
import type { PlazaAvailability, PlazaSelf, PlazaSelfInput } from "./plaza-types";
import { PlazaWriteFailure, toPlazaWriteFailure } from "./plaza-write-errors";
import { getPlazaConnection, subscribePlazaConnection } from "./use-plaza-connection";

export const HEARTBEAT_MS = 4 * 60_000;

const HIDDEN_SELF: PlazaSelf = Object.freeze({ visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined });
const AVAILABILITIES: readonly PlazaAvailability[] = ["now", "with-notice", "on-deadline"];

function storageKey(userId: string): string {
  return `${PLAZA_STORAGE_KEYS.selfPrefix}${userId}`;
}

/** 저장된 내 상태. 모양이 틀리면 꺼진 상태. */
export function readStoredSelf(userId: string): PlazaSelf {
  const raw = readPlazaStorage("local", storageKey(userId));
  if (!raw || typeof raw !== "object") return HIDDEN_SELF;
  const rec = raw as Record<string, unknown>;
  const roleCode = isRoleCode(rec.roleCode) ? rec.roleCode : null;
  const availability = AVAILABILITIES.find((a) => a === rec.availability) ?? null;
  const tools = Array.isArray(rec.tools) ? rec.tools.filter(isProductionTool).slice(0, SERVER_DEFAULTS.presenceMaxTools) : [];
  const rate = typeof rec.cutRateKrw === "number" && rec.cutRateKrw >= SERVER_DEFAULTS.presenceMinCutRateKrw ? rec.cutRateKrw : undefined;
  const complete = roleCode !== null && availability !== null && tools.length > 0 && rate !== undefined;
  return { visible: rec.visible === true && complete, roleCode, availability, tools, cutRateKrw: rate };
}

function toInput(self: PlazaSelf): PlazaSelfInput | null {
  if (!self.roleCode || !self.availability || self.tools.length === 0 || self.cutRateKrw === undefined) return null;
  return { roleCode: self.roleCode, availability: self.availability, tools: self.tools, cutRateKrw: self.cutRateKrw };
}

/** 내 상태 한 사람 분량(React 밖). 사용자가 바뀌면 새로 만든다. */
export class PlazaSelfPresence {
  private self: PlazaSelf;
  private readonly listeners = new Set<() => void>();
  private heartbeat: ReturnType<typeof setTimeout> | null = null;
  private active = false;

  constructor(
    private readonly userId: string | null,
    private readonly nickname: string,
  ) {
    this.self = userId ? readStoredSelf(userId) : HIDDEN_SELF;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): PlazaSelf => this.self;

  private commit(next: PlazaSelf): void {
    this.self = next;
    if (this.userId) writePlazaStorage("local", storageKey(this.userId), next);
    for (const listener of this.listeners) listener();
  }

  private async upsert(input: PlazaSelfInput): Promise<void> {
    if (!this.userId) throw new PlazaWriteFailure("rejected");
    const { avatarArchetype, headline } = readStageAppearance(input.roleCode);
    await studioEcosystemClient.upsertPlazaPresence({
      userId: this.userId,
      nickname: this.nickname,
      roleCode: input.roleCode,
      availability: toServerAvailability(input.availability),
      tools: [...input.tools],
      cutRateKrw: Math.round(input.cutRateKrw),
      avatarArchetype,
      headline,
    });
    recordSelfPublishedAppearance(this.userId, avatarArchetype, headline);
  }

  /** 켜기·바꾸기: 즉시 1회 올리고, 성공해야 켜짐. 실패면 꺼짐으로 되돌리고 던진다. */
  readonly setSelf = async (next: PlazaSelfInput): Promise<void> => {
    if (!this.userId) throw new PlazaWriteFailure("rejected");
    const tools = [...new Set(next.tools.filter(isProductionTool))];
    if (!isRoleCode(next.roleCode) || tools.length === 0 || tools.length > SERVER_DEFAULTS.presenceMaxTools || next.cutRateKrw < SERVER_DEFAULTS.presenceMinCutRateKrw) {
      throw new PlazaWriteFailure("rejected");
    }
    const input: PlazaSelfInput = { ...next, tools };
    try {
      await this.upsert(input);
    } catch (error) {
      this.stopHeartbeat();
      this.commit({ ...this.self, visible: false });
      throw toPlazaWriteFailure(error);
    }
    this.commit({ visible: true, roleCode: input.roleCode, availability: input.availability, tools: input.tools, cutRateKrw: input.cutRateKrw });
    this.scheduleHeartbeat();
  };

  /** 광장에서 내려가기: 박동을 멈춘다(서버에서 사라지는 데 최대 30분). */
  readonly leave = (): void => {
    this.stopHeartbeat();
    if (this.self.visible) this.commit({ ...this.self, visible: false });
  };

  /** 패널이 보이는 동안만 박동한다. 다시 보이면 한 번 올린다. */
  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      this.stopHeartbeat();
      return;
    }
    if (this.self.visible) void this.beat();
  }

  private stopHeartbeat(): void {
    if (this.heartbeat !== null) globalThis.clearTimeout(this.heartbeat);
    this.heartbeat = null;
  }

  private scheduleHeartbeat(): void {
    this.stopHeartbeat();
    if (!this.active || !this.self.visible) return;
    this.heartbeat = globalThis.setTimeout(() => {
      this.heartbeat = null;
      void this.beat();
    }, HEARTBEAT_MS);
  }

  private async beat(): Promise<void> {
    const input = toInput(this.self);
    if (!input || !this.self.visible) return;
    try {
      await this.upsert(input);
    } catch (error) {
      // 서버가 거절했으면(4xx) 켜짐을 끈다. 연결·서버 문제면 서버가 30분 동안 보여 주므로 켜짐을 두고 다음 박동에서 다시 올린다.
      if (toPlazaWriteFailure(error).code === "rejected") {
        this.leave();
        return;
      }
    }
    this.scheduleHeartbeat();
  }
}

export interface PlazaSelfPresenceApi {
  readonly self: PlazaSelf;
  readonly setSelf: (next: PlazaSelfInput) => Promise<void>;
  readonly leavePlaza: () => void;
}

export function usePlazaSelfPresence(userId: string | null, nickname: string): PlazaSelfPresenceApi {
  const [controller, setController] = useState(() => new PlazaSelfPresence(userId, nickname));
  const [key, setKey] = useState(`${userId ?? ""}|${nickname}`);
  const nextKey = `${userId ?? ""}|${nickname}`;
  if (key !== nextKey) {
    setKey(nextKey);
    setController(new PlazaSelfPresence(userId, nickname));
  }

  useEffect(() => {
    const sync = () => {
      const connection = getPlazaConnection();
      controller.setActive(connection.visible && connection.online);
    };
    sync();
    const stop = subscribePlazaConnection(sync);
    return () => {
      stop();
      controller.setActive(false);
    };
  }, [controller]);

  const self = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { self, setSelf: controller.setSelf, leavePlaza: controller.leave };
}
