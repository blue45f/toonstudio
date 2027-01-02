/**
 * 컷츠 스토어 테스트 — 조회수·좋아요 집계와 게스트-퍼스트 정책 검증.
 */

// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildCutsClip } from "./cuts-clip-builder";
import {
  remixEpisodePolicyKey,
  remixTitlePolicyKey,
  resolveRemixAllowed,
} from "./cuts-remix";
import { buildSeedClips, DEMO_EPISODES } from "./cuts-seed";
import { formatCutsCount, useCutsStore } from "./cuts-store";
import type { CutsClip } from "./cuts-types";

const apiPostJson = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/store-api-post", () => ({ apiPostJson }));

function seedClip(): CutsClip {
  const clip = buildCutsClip(DEMO_EPISODES[0], "seed");
  if (!clip) throw new Error("시드 클립 생성 실패");
  return clip;
}

beforeEach(() => {
  window.localStorage.clear();
  useCutsStore.getState().resetForTests();
});

describe("cuts store", () => {
  it("클립을 게시하면 피드 맨 앞에 쌓인다", () => {
    const { publishClip } = useCutsStore.getState();
    const first = seedClip();
    const second = { ...seedClip(), id: "cuts-second-ep9" };
    publishClip(first);
    publishClip(second);
    const clips = useCutsStore.getState().clips;
    expect(clips[0].id).toBe(second.id);
    expect(clips[1].id).toBe(first.id);
  });

  it("같은 ID를 다시 게시하면 중복되지 않는다", () => {
    const { publishClip } = useCutsStore.getState();
    const clip = seedClip();
    publishClip(clip);
    publishClip({ ...clip, views: 999 });
    expect(useCutsStore.getState().clips).toHaveLength(1);
  });

  it("조회수는 브라우저당 한 번만 집계된다", () => {
    const { publishClip, recordView } = useCutsStore.getState();
    const clip = seedClip();
    publishClip(clip);
    expect(recordView(clip.id)).toBe(true);
    expect(recordView(clip.id)).toBe(false);
    expect(useCutsStore.getState().getClip(clip.id)?.views).toBe(clip.views + 1);
  });

  it("없는 클립의 조회수는 기록되지 않는다", () => {
    expect(useCutsStore.getState().recordView("no-such-clip")).toBe(false);
  });

  it("게스트의 좋아요는 로그인 유도를 반환한다", () => {
    const { publishClip, toggleLike } = useCutsStore.getState();
    const clip = seedClip();
    publishClip(clip);
    const result = toggleLike(clip.id, null);
    expect(result.needsLogin).toBe(true);
    expect(result.liked).toBe(false);
    expect(useCutsStore.getState().getClip(clip.id)?.likes).toBe(clip.likes);
  });

  it("로그인 사용자의 좋아요는 토글된다", () => {
    const { publishClip, toggleLike } = useCutsStore.getState();
    const clip = seedClip();
    publishClip(clip);
    const liked = toggleLike(clip.id, "user-1");
    expect(liked).toEqual({ liked: true, needsLogin: false });
    expect(useCutsStore.getState().getClip(clip.id)?.likes).toBe(clip.likes + 1);
    const unliked = toggleLike(clip.id, "user-1");
    expect(unliked.liked).toBe(false);
    expect(useCutsStore.getState().getClip(clip.id)?.likes).toBe(clip.likes);
  });

  it("좋아요 수가 음수가 되지 않는다", () => {
    const { publishClip, toggleLike } = useCutsStore.getState();
    const clip = { ...seedClip(), likes: 0 };
    publishClip(clip);
    // 좋아요하지 않은 상태에서 취소 토글은 일어나지 않으므로 0 유지
    expect(useCutsStore.getState().getClip(clip.id)?.likes).toBe(0);
    toggleLike(clip.id, "user-1");
    toggleLike(clip.id, "user-1");
    expect(useCutsStore.getState().getClip(clip.id)?.likes).toBe(0);
  });

  it("조회수·좋아요 기록은 서버 전송 큐에 쌓인다", () => {
    const { publishClip, recordView, toggleLike } = useCutsStore.getState();
    const clip = seedClip();
    publishClip(clip);
    recordView(clip.id);
    toggleLike(clip.id, "user-1");
    const queue = useCutsStore.getState().pendingSync;
    expect(queue).toContainEqual({ kind: "view", clipId: clip.id, actorId: null });
    expect(queue).toContainEqual({ kind: "like", clipId: clip.id, actorId: "user-1" });
  });
});

describe("견본 클립", () => {
  it("비어 있으면 견본을 받은 순서대로 채운다", () => {
    const samples = buildSeedClips();
    useCutsStore.getState().ensureSamples(samples);
    expect(useCutsStore.getState().clips.map((clip) => clip.id)).toEqual(samples.map((clip) => clip.id));
  });

  it("예전 견본은 그림과 대사만 바꾸고 조회·좋아요·순서는 지킨다", () => {
    const samples = buildSeedClips();
    const older = samples.map((clip, index) => ({
      ...clip,
      shots: clip.shots.slice(0, 1).map((shot) => ({ ...shot, imageUrl: "data:image/svg+xml,old" })),
      thumbnailUrl: "data:image/svg+xml,old",
      views: 1000 + index,
      likes: 10 + index,
      createdAt: "2026-01-01T00:00:00.000Z",
      publishedAt: "2026-01-01T00:00:00.000Z",
    })).reverse();
    useCutsStore.setState({ clips: older });

    useCutsStore.getState().ensureSamples(samples);

    const { clips } = useCutsStore.getState();
    expect(clips.map((clip) => clip.id)).toEqual(older.map((clip) => clip.id));
    for (const [index, clip] of clips.entries()) {
      const sample = samples.find((candidate) => candidate.id === clip.id);
      expect(clip.shots).toEqual(sample?.shots);
      expect(clip.thumbnailUrl).toBe(sample?.thumbnailUrl);
      expect([clip.views, clip.likes, clip.publishedAt]).toEqual([older[index]?.views, older[index]?.likes, "2026-01-01T00:00:00.000Z"]);
    }
  });

  it("사람이 올린 클립과 이미 최신인 견본은 그대로 둔다", () => {
    const samples = buildSeedClips();
    const [first] = samples;
    if (!first) throw new Error("견본이 있어야 한다");
    const mine = { ...first, createdBy: "user-1", title: "내가 고친 제목" };
    useCutsStore.setState({ clips: [mine, ...samples.slice(1)] });
    const before = useCutsStore.getState().clips;

    useCutsStore.getState().ensureSamples(buildSeedClips());

    expect(useCutsStore.getState().clips).toBe(before);
    expect(useCutsStore.getState().clips[0]).toBe(mine);
  });
});

describe("팬 리믹스 허용 토글", () => {
  it("게스트의 토글은 로그인 유도를 반환하고 상태를 바꾸지 않는다", () => {
    const { setRemixAllowed } = useCutsStore.getState();
    const result = setRemixAllowed({ titleId: "sky-whale", episodeNumber: 3 }, true, null);
    expect(result).toEqual({ applied: false, needsLogin: true });
    expect(useCutsStore.getState().remixPolicyOverrides).toEqual({});
  });

  it("회차 단위 토글이 정책 키에 기록되고 판정에 반영된다", () => {
    const { setRemixAllowed } = useCutsStore.getState();
    const episode = DEMO_EPISODES[0];
    expect(episode.remixAllowed).toBeUndefined();
    const result = setRemixAllowed(
      { titleId: episode.titleId, episodeNumber: episode.episodeNumber },
      true,
      "author-1",
    );
    expect(result).toEqual({ applied: true, needsLogin: false });
    const overrides = useCutsStore.getState().remixPolicyOverrides;
    expect(overrides[remixEpisodePolicyKey(episode.titleId, episode.episodeNumber)]).toBe(true);
    expect(resolveRemixAllowed(episode, overrides)).toBe(true);
  });

  it("작품 단위 토글은 선언값 true인 작품도 끌 수 있다", () => {
    const { setRemixAllowed } = useCutsStore.getState();
    const episode = DEMO_EPISODES[1];
    expect(episode.remixAllowed).toBe(true);
    setRemixAllowed({ titleId: episode.titleId }, false, "author-1");
    const overrides = useCutsStore.getState().remixPolicyOverrides;
    expect(overrides[remixTitlePolicyKey(episode.titleId)]).toBe(false);
    expect(resolveRemixAllowed(episode, overrides)).toBe(false);
  });
});

describe("조회 이벤트 원장", () => {
  it("시청 이벤트가 순서대로 쌓인다", () => {
    const { recordViewEvent } = useCutsStore.getState();
    recordViewEvent({
      clipId: "clip-a",
      viewerKey: "user-1",
      watchedMs: 8_000,
      durationMs: 10_000,
      viewedAt: "2026-10-01T00:00:00.000Z",
    });
    recordViewEvent({
      clipId: "clip-b",
      viewerKey: "user-1",
      watchedMs: 3_000,
      durationMs: 10_000,
      viewedAt: "2026-10-01T01:00:00.000Z",
    });
    const events = useCutsStore.getState().viewEvents;
    expect(events).toHaveLength(2);
    expect(events[0].clipId).toBe("clip-a");
    expect(events[1].watchedMs).toBe(3_000);
  });

  it("상한을 넘으면 오래된 이벤트부터 버린다", () => {
    const { recordViewEvent } = useCutsStore.getState();
    for (let i = 0; i < 1005; i += 1) {
      recordViewEvent({
        clipId: `clip-${i}`,
        viewerKey: "user-1",
        watchedMs: 9_000,
        durationMs: 10_000,
        viewedAt: "2026-10-01T00:00:00.000Z",
      });
    }
    const events = useCutsStore.getState().viewEvents;
    expect(events).toHaveLength(1000);
    expect(events[0].clipId).toBe("clip-5");
    expect(events[999].clipId).toBe("clip-1004");
  });
});

describe("formatCutsCount", () => {
  it("천·만 단위로 축약한다", () => {
    expect(formatCutsCount(999)).toBe("999");
    expect(formatCutsCount(1200)).toBe("1.2천");
    expect(formatCutsCount(10000)).toBe("1만");
    expect(formatCutsCount(128400)).toBe("12.8만");
  });

  it("잘못된 입력은 0으로 처리한다", () => {
    expect(formatCutsCount(-5)).toBe("0");
    expect(formatCutsCount(Number.NaN)).toBe("0");
  });
});

describe("서버 전송 큐 소진", () => {
  it("성공과 4xx는 버리고 5xx만 남긴다", async () => {
    const clip = seedClip();
    useCutsStore.getState().publishClip(clip);
    useCutsStore.getState().bindCutsOwner("user-1");
    useCutsStore.getState().recordView(clip.id);
    useCutsStore.getState().toggleLike(clip.id, "user-1");
    apiPostJson
      .mockResolvedValueOnce({ ok: false, status: 400, body: null })
      .mockResolvedValueOnce({ ok: false, status: 503, body: null });
    await useCutsStore.getState().flushSyncQueue();
    expect(useCutsStore.getState().pendingSync).toEqual([
      { kind: "like", clipId: clip.id, actorId: "user-1" },
    ]);
  });

  it("다른 계정으로 쌓인 기록은 보내지 않는다", async () => {
    const clip = seedClip();
    useCutsStore.getState().publishClip(clip);
    useCutsStore.getState().toggleLike(clip.id, "user-1");
    useCutsStore.getState().bindCutsOwner("user-2");
    apiPostJson.mockClear();
    await useCutsStore.getState().flushSyncQueue();
    expect(apiPostJson).not.toHaveBeenCalled();
    expect(useCutsStore.getState().pendingSync).toHaveLength(1);
  });
});


describe("reaction intent delivery", () => {
  it("keeps each account's pending intent for the same clip", () => {
    const clip = seedClip(); const store = useCutsStore.getState();
    store.publishClip(clip); store.bindCutsOwner("member-a"); store.toggleLike(clip.id, "member-a");
    store.bindCutsOwner("member-b"); store.toggleLike(clip.id, "member-b");
    expect(useCutsStore.getState().pendingSync).toEqual([
      { kind: "like", clipId: clip.id, actorId: "member-a" },
      { kind: "like", clipId: clip.id, actorId: "member-b" },
    ]);
  });
  it("serializes a later unlike behind a pending like and discards only completed intents", async () => {
    const clip = seedClip(); const store = useCutsStore.getState();
    store.publishClip(clip); store.bindCutsOwner("member-a"); store.toggleLike(clip.id, "member-a");
    let complete!: (result: {ok: boolean; status: number; body: null}) => void;
    apiPostJson.mockReset().mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValue({ ok: true, status: 200, body: null });
    const first = store.flushSyncQueue(); await Promise.resolve();
    store.toggleLike(clip.id, "member-a"); const second = store.flushSyncQueue();
    expect(apiPostJson).toHaveBeenCalledTimes(1);
    complete({ ok: true, status: 200, body: null }); await Promise.all([first, second]);
    expect(apiPostJson.mock.calls.map(([path]) => path.split("/").at(-1))).toEqual(["like", "unlike"]);
    expect(useCutsStore.getState().pendingSync).toEqual([]);
  });
  it("does not resurrect a superseded failed intent after the newer intent arrives", async () => {
    const clip = seedClip(); const store = useCutsStore.getState();
    store.publishClip(clip); store.bindCutsOwner("member-a"); store.toggleLike(clip.id, "member-a");
    let complete!: (result: {ok: boolean; status: number; body: null}) => void;
    apiPostJson.mockReset().mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
      .mockResolvedValue({ ok: true, status: 200, body: null });
    const drain = store.flushSyncQueue(); await Promise.resolve();
    store.toggleLike(clip.id, "member-a"); complete({ ok: false, status: 503, body: null }); await drain;
    expect(apiPostJson.mock.calls.map(([path]) => path.split("/").at(-1))).toEqual(["like", "unlike"]);
    expect(useCutsStore.getState().pendingSync).toEqual([]);
  });
  it("retains a rate-limited intent without immediately retrying it", async () => {
    const clip = seedClip(); const store = useCutsStore.getState();
    store.publishClip(clip); store.bindCutsOwner("member-a"); store.toggleLike(clip.id, "member-a");
    apiPostJson.mockReset().mockResolvedValue({ ok: false, status: 429, body: null });
    await store.flushSyncQueue(); expect(apiPostJson).toHaveBeenCalledTimes(1);
    expect(useCutsStore.getState().pendingSync).toHaveLength(1);
  });
});
