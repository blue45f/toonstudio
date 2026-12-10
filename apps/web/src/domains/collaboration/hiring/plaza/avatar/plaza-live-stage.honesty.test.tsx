// @vitest-environment jsdom
/**
 * 무대 층 정직성 시험: 외침은 보내지 않고 초안만, 반응·간판 실패는 삼키지 않고 무대 알림, 걷는 좌표는 서버에 보내지 않는다,
 * 같은 브라우저의 다른 탭은 사람(말풍선·반응·전광판)으로 들어오지 않는다.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EcosystemStreamEvent } from "@/platform/use-studio-ecosystem-stream";
import { useI18n } from "@/shared/lib/i18n";

import type { PlazaActor, PlazaLiveness, PlazaSelf } from "../plaza-types";

import { SELF_SPEAKER_KEY, usePlazaLiveStage } from "./use-plaza-live-stage";

const client = vi.hoisted(() => ({
  postPlazaMessage: vi.fn(() => Promise.resolve({})),
  triggerPlazaEmote: vi.fn(() => Promise.resolve({})),
  upsertPlazaPresence: vi.fn((_input: Record<string, unknown>) => Promise.resolve({})),
}));
const authModal = vi.hoisted(() => ({ requestAuthModalOpen: vi.fn() }));
vi.mock("@/platform/studio-ecosystem-client", () => ({ studioEcosystemClient: client }));
vi.mock("@/shared/lib/auth-modal-intent", () => authModal);

const MEMBER: PlazaActor = { userId: "u-test", displayName: "하린" };
const GUEST: PlazaActor = { userId: null, displayName: null };
const VISIBLE: PlazaSelf = { visible: true, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 18000 };
const HIDDEN: PlazaSelf = { visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined };

class FakeChannel {
  static all: FakeChannel[] = [];
  readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();
  readonly sent: unknown[] = [];
  constructor(readonly name: string) {
    FakeChannel.all.push(this);
  }
  addEventListener(_type: string, fn: (event: MessageEvent<unknown>) => void) {
    this.listeners.add(fn);
  }
  removeEventListener(_type: string, fn: (event: MessageEvent<unknown>) => void) {
    this.listeners.delete(fn);
  }
  postMessage(data: unknown) {
    this.sent.push(data);
  }
  close() {}
  deliver(data: unknown) {
    for (const fn of this.listeners) fn({ data } as MessageEvent<unknown>);
  }
}

interface Props {
  readonly actor: PlazaActor;
  readonly self: PlazaSelf;
  readonly liveness: PlazaLiveness;
  readonly events: readonly EcosystemStreamEvent[];
  readonly onDraft: (text: string) => void;
}

function mount(initial: Partial<Props> = {}) {
  const onDraft = initial.onDraft ?? vi.fn();
  const props: Props = { actor: MEMBER, self: HIDDEN, liveness: "live", events: [], onDraft, ...initial };
  const view = renderHook(
    (p: Props) =>
      usePlazaLiveStage({ actor: p.actor, self: p.self, liveness: p.liveness, activeZone: null, streamEvents: p.events, onShareFortuneToChat: p.onDraft }),
    { initialProps: props },
  );
  return { ...view, onDraft, props };
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  FakeChannel.all = [];
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  client.postPlazaMessage.mockClear();
  client.triggerPlazaEmote.mockReset().mockImplementation(() => Promise.resolve({}));
  client.upsertPlazaPresence.mockReset().mockImplementation(() => Promise.resolve({}));
  authModal.requestAuthModalOpen.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("무대 외침은 대화 초안만 채운다", () => {
  it("로그인한 사람: 서버로 보내지 않고 내 머리 위 말풍선도 띄우지 않으며 초안 콜백만 부른다", async () => {
    const { result, onDraft } = mount();
    act(() => result.current.sendQuickBubble("선화 15컷 바로 투입 가능해요"));
    await flush();
    expect(client.postPlazaMessage).not.toHaveBeenCalled();
    expect(onDraft).toHaveBeenCalledWith("선화 15컷 바로 투입 가능해요");
    expect(result.current.speechBySpeaker.get(SELF_SPEAKER_KEY)).toBeUndefined();
  });

  it("손님: 말풍선·초안 없이 로그인부터 연다", async () => {
    const { result, onDraft } = mount({ actor: GUEST });
    act(() => result.current.sendQuickBubble("채색 같이 하실 분"));
    await flush();
    expect(authModal.requestAuthModalOpen).toHaveBeenCalledTimes(1);
    expect(onDraft).not.toHaveBeenCalled();
    expect(client.postPlazaMessage).not.toHaveBeenCalled();
    expect(result.current.speechBySpeaker.size).toBe(0);
  });

  it("내 말풍선은 서버 스트림 사건(plaza.message_posted)이 왔을 때만 뜬다", () => {
    const { result, rerender, props } = mount();
    expect(result.current.speechBySpeaker.get(SELF_SPEAKER_KEY)).toBeUndefined();
    const event = { id: "ev-1", type: "plaza.message_posted", createdAt: new Date().toISOString(), payload: { senderName: "하린", text: "안녕하세요" } } as unknown as EcosystemStreamEvent;
    rerender({ ...props, events: [event] });
    expect(result.current.speechBySpeaker.get(SELF_SPEAKER_KEY)?.text).toBe("안녕하세요");
  });
});

describe("반응 실패를 삼키지 않는다", () => {
  it("서버가 거절하면 무대 알림에 사유를 남긴다", async () => {
    client.triggerPlazaEmote.mockImplementation(() => Promise.reject(new Error("503")));
    const { result } = mount();
    act(() => result.current.triggerEmote("ink-slash"));
    await flush();
    expect(client.triggerPlazaEmote).toHaveBeenCalledTimes(1);
    expect(result.current.stageToast).toBe("반응을 광장에 보내지 못했어요");
  });

  it("오프라인이면 보내지 않고 이 화면에만 보인다고 알린다", async () => {
    const { result } = mount({ liveness: "offline" });
    act(() => result.current.triggerEmote("pd-stamp"));
    await flush();
    expect(client.triggerPlazaEmote).not.toHaveBeenCalled();
    expect(result.current.stageToast).toContain("이 화면에만");
  });
});

describe("간판·캐릭터 저장", () => {
  it("걷는 좌표를 서버에 보내지 않는다", async () => {
    const { result } = mount({ self: VISIBLE });
    act(() => result.current.broadcastSelfMove(321, 222, "left"));
    act(() => result.current.setHeadline("오늘 밤 선화 10컷 가능"));
    await flush();
    expect(client.upsertPlazaPresence).toHaveBeenCalled();
    for (const call of client.upsertPlazaPresence.mock.calls) {
      expect(call[0]).not.toHaveProperty("floorX");
      expect(call[0]).not.toHaveProperty("floorY");
      expect(call[0]).not.toHaveProperty("facing");
    }
    expect(client.upsertPlazaPresence.mock.calls.at(-1)?.[0]).toMatchObject({ headline: "오늘 밤 선화 10컷 가능" });
  });

  it("저장 실패는 무대 알림으로 남는다", async () => {
    client.upsertPlazaPresence.mockImplementation(() => Promise.reject(new Error("500")));
    const { result } = mount({ self: VISIBLE });
    act(() => result.current.setHeadline("채색 가능"));
    await flush();
    expect(result.current.stageToast).toBe("간판·캐릭터를 서버에 올리지 못했어요");
  });
});

describe("같은 브라우저의 다른 탭은 사람이 아니다", () => {
  it("다른 탭이 보낸 말·반응 묶음은 말풍선·반응·전광판이 되지 않는다", () => {
    const { result } = mount();
    const channel = FakeChannel.all.at(-1);
    expect(channel).toBeDefined();
    act(() => {
      channel?.deliver({ kind: "bubble", peerId: "other", senderName: "하린", text: "가짜 외침" });
      channel?.deliver({ kind: "emote", peerId: "other", senderName: "하린", emoteId: "ink-slash" });
    });
    expect(result.current.speechBySpeaker.size).toBe(0);
    expect(result.current.emotesBySpeaker.size).toBe(0);
    expect(result.current.latestTicker).toBeNull();
  });
});

describe("소스에 삼킨 실패가 없다", () => {
  it("무대 층 파일에 catch(() => undefined)가 없다", () => {
    const sources = import.meta.glob<string>(["./*.ts", "./*.tsx", "!./*.test.ts", "!./*.test.tsx"], { query: "?raw", import: "default", eager: true });
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(8);
    for (const [file, text] of Object.entries(sources)) {
      expect(text, file).not.toMatch(/catch\(\s*\(\)\s*=>\s*undefined\s*\)/);
    }
  });
});
