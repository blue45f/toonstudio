import { isDeepStrictEqual } from "node:util";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS } from "../brush/studio-brush-catalog";
import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { createBrush, DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { encodeStudioBrushTipAlphaMapBase64 } from "../brush/studio-brush-tip-stamp";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import {
  createRetouchTipChoices, RETOUCH_TIP_TOOLS, retouchTips, type KeptBrush, type RetouchTipChoices, type RetouchTipTool,
} from "./retouch-tip-choice";

import type { StudioAsyncKeyValueStore } from "./local-database";

const sqlite = vi.hoisted(() => ({ loaded: 0, rows: new Map<string, string>() }));
// Node 에는 SQLite Worker 가 없다. 여는 때와 이름공간만 본다.
vi.mock("./local-database-runtime", () => {
  sqlite.loaded += 1;
  return {
    resetFailedStudioLocalDatabaseOwnership: async () => false,
    acquireStudioLocalDatabase: async () => ({
      asAsyncKeyValueStore: (namespace: string) => ({
        get: async (key: string) => sqlite.rows.get(`${namespace}/${key}`) ?? null,
        set: async (key: string, value: string) => { sqlite.rows.set(`${namespace}/${key}`, value); },
      }),
    }),
  };
});

// 정리한 브러시는 그림에 놓다가 실패하지 않는다. 그런 브러시가 생겼을 때를 흉내 낸다.
const placing = vi.hoisted(() => ({ fails: false }));
vi.mock("./retouch-tip-place", async (importOriginal) => {
  const { placeRetouchTip, ...rest } = await importOriginal<typeof import("./retouch-tip-place")>();
  return {
    ...rest,
    placeRetouchTip: (...given: Parameters<typeof placeRetouchTip>) => {
      if (placing.fails) throw new Error("놓지 못함");
      return placeRetouchTip(...given);
    },
  };
});

/** 브러시 목록에서 하나를 골랐을 때 편집기가 손에 쥐는 브러시. 고를 수 없는 줄은 null. */
async function pick(id: string): Promise<KeptBrush | null> {
  const selection = await materializeStudioBrushCatalogSelection(id);
  if (!selection) return null;
  const { catalogName: name, runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
  const applied = { brushId, strokeWidth, brushOpacity, color: "#16100c" };
  return { name, brush: studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, applied) };
}

let chalk: KeptBrush;
let hatching: KeptBrush;
beforeAll(async () => {
  const picked = await Promise.all([pick("chalk"), pick("web-hatch-color")]);
  if (!picked[0] || !picked[1]) throw new Error("내장 브러시를 고르지 못했다");
  [chalk, hatching] = [picked[0], picked[1]];
});
afterEach(() => {
  vi.useRealTimers();
  placing.fails = false;
});

/** 아무 것도 그려지지 않은 붓끝 그림을 가져온 브러시. */
const withEmptyPicture = (brush: StudioBrushSnapshot): StudioBrushSnapshot => ({
  ...brush,
  brushDynamics: normalizeStudioBrushDynamicsSettings({
    ...brush.brushDynamics,
    tip: { ...brush.brushDynamics.tip, alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(new Uint8Array(32 * 32)), alphaMapSize: 32 },
  }),
});

type Rows = Map<string, string>;
/** 탭을 닫아도 rows 는 남는다. */
function storeOver(rows: Rows, write?: StudioAsyncKeyValueStore["set"]): StudioAsyncKeyValueStore {
  return {
    get: async (key) => rows.get(key) ?? null,
    set: write ?? (async (key, value) => { rows.set(key, value); }),
    delete: async (key) => { rows.delete(key); },
  };
}

const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** 저장까지 끝나기를 기다린다. */
const settled = () => sleep(0);

async function openTab(rows: Rows): Promise<RetouchTipChoices> {
  const choices = createRetouchTipChoices(async () => storeOver(rows));
  await choices.load();
  return choices;
}

/** 앞서 연 탭에서 골라 둔 것. */
async function rowsWith(chosen: Partial<Record<RetouchTipTool, KeptBrush>>): Promise<Rows> {
  const rows: Rows = new Map(), choices = await openTab(rows);
  for (const tool of RETOUCH_TIP_TOOLS) if (chosen[tool]) choices.take(tool, chosen[tool]);
  await settled();
  return rows;
}

/** 붓마다 지금 쓰는 모양의 이름. 둥근 붓이면 null. */
const inUse = (choices: RetouchTipChoices) => RETOUCH_TIP_TOOLS.map((tool) => {
  const { shaped, kept } = choices.get(tool);
  return shaped ? kept?.name : null;
});

/** 대답할 때를 시험이 정하는 저장소. */
function lateStore() {
  let answer: (store: StudioAsyncKeyValueStore) => void = () => undefined;
  const opening = new Promise<StudioAsyncKeyValueStore>((resolve) => { answer = resolve; });
  return { open: () => opening, answer: (store: StudioAsyncKeyValueStore) => answer(store) };
}

describe("픽셀 붓이 빌려 쓰는 브러시 모양을 기억하기", () => {
  it("붓마다 따로 기억하고, 탭을 다시 열면 이어 쓴다", async () => {
    const rows = await rowsWith({ smudge: chalk, "wet-mix": hatching }), choices = await openTab(rows);
    expect(inUse(choices)).toEqual([chalk.name, null, hatching.name]);
    expect(choices.storage()).toBe("ready");
    const { kept } = choices.get("smudge");
    expect(retouchTipOfBrush(kept!.brush)).toEqual(retouchTipOfBrush(chalk.brush));
  });

  it("둥근 붓으로 바꿔도 가져온 모양은 남아, 탭을 다시 연 뒤에도 바로 되돌릴 수 있다", async () => {
    const rows = await rowsWith({ smudge: chalk }), choices = await openTab(rows);
    choices.setShaped("smudge", false);
    await settled();

    const later = await openTab(rows);
    expect(later.get("smudge")).toMatchObject({ shaped: false, kept: { name: chalk.name } });
    later.setShaped("smudge", true);
    await settled();
    expect(inUse(await openTab(rows))).toEqual([chalk.name, null, null]);
  });

  it("가져온 모양이 없으면 켤 것도 없다", async () => {
    const rows: Rows = new Map(), choices = await openTab(rows);
    choices.setShaped("smudge", true);
    await settled();
    expect(choices.get("smudge")).toEqual({ shaped: false, kept: null });
    expect(rows.size).toBe(0);
  });

  it("저장함의 브러시에서도 그리는 데 쓰는 설정만 가져온다. 가져온 원본 파일까지 따라오면 기록이 몇 MB가 된다", async () => {
    const saved = createBrush("내 분필", chalk.brush);
    const rows = await rowsWith({ smudge: { name: saved.name, brush: saved } });
    expect((await openTab(rows)).get("smudge").kept).toEqual({ name: "내 분필", brush: JSON.parse(JSON.stringify(chalk.brush)) });
    expect(rows.get("smudge")).not.toContain(saved.id);
  });

  it("보이는 것이 없거나 읽을 수 없는 브러시는 가져오지 않고, 쓰던 모양을 그대로 둔다", async () => {
    const rows = await rowsWith({ smudge: chalk }), choices = await openTab(rows);
    const before = choices.get("smudge"), row = rows.get("smudge");
    const unreadable = Object.defineProperty({ ...chalk.brush }, "brushDynamics", { get: () => { throw new Error("읽을 수 없음"); } });
    for (const brush of [withEmptyPicture(chalk.brush), { ...chalk.brush, brushId: "사라진 브러시" }, unreadable]) {
      expect(choices.take("smudge", { name: "못 쓰는 브러시", brush })).toBe(false);
    }
    await settled();
    expect(choices.get("smudge")).toBe(before);
    expect(rows.get("smudge")).toBe(row);
  });

  it("획을 시작할 때 실패할 브러시는 미리 걸러, 가져오지도 불러오지도 않는다", async () => {
    const rows = await rowsWith({ smudge: chalk }), choices = await openTab(new Map());
    placing.fails = true;
    expect(choices.take("smudge", chalk)).toBe(false);
    expect([...inUse(choices), ...inUse(await openTab(rows))]).toEqual([null, null, null, null, null, null]);
  });

  it.each<[string, (row: Record<string, unknown>) => unknown]>([
    ["글이 깨졌다", () => "{"],
    ["다른 형식이다", (row) => ({ ...row, version: 2 })],
    ["이름이 없다", ({ name: _name, ...row }) => row],
    ["쓰는지 아닌지가 없다", (row) => ({ ...row, shaped: "네" })],
    ["더는 없는 브러시다", (row) => ({ ...row, brush: { ...chalk.brush, brushId: "사라진 브러시" } })],
    ["보이는 것이 없는 브러시다", (row) => ({ ...row, brush: withEmptyPicture(chalk.brush) })],
  ])("못 쓰는 기록은 없던 것으로 치고, 다른 붓의 기록은 살린다: %s", async (_why, damage) => {
    const rows = await rowsWith({ smudge: chalk, "dodge-burn": hatching });
    const damaged = damage(JSON.parse(rows.get("smudge")!) as Record<string, unknown>);
    rows.set("smudge", typeof damaged === "string" ? damaged : JSON.stringify(damaged));
    const choices = await openTab(rows);
    expect(choices.get("smudge")).toEqual({ shaped: false, kept: null });
    expect(inUse(choices)).toEqual([null, hatching.name, null]);
    expect(choices.storage()).toBe("ready");
  });

  it("다 읽기 전에 고른 것이 기억해 둔 것을 이긴다", async () => {
    const rows = await rowsWith({ smudge: chalk, "dodge-burn": chalk });
    const { open, answer } = lateStore(), choices = createRetouchTipChoices(open);
    const loading = choices.load();
    choices.take("smudge", hatching);
    answer(storeOver(rows));
    await loading;
    expect(inUse(choices)).toEqual([hatching.name, chalk.name, null]);
    await settled();
    expect(inUse(await openTab(rows))).toEqual([hatching.name, chalk.name, null]);
  });

  it("다 읽기 전에 둥근 붓을 고르면 둥근 붓이다. 기억해 둔 모양은 되돌릴 수 있게 남긴다", async () => {
    const rows = await rowsWith({ smudge: chalk }), { open, answer } = lateStore(), choices = createRetouchTipChoices(open);
    const loading = choices.load();
    choices.setShaped("smudge", false);
    answer(storeOver(rows));
    await loading;
    await settled();
    for (const tab of [choices, await openTab(rows)]) {
      expect(tab.get("smudge")).toMatchObject({ shaped: false, kept: { name: chalk.name } });
    }
  });

  it("3초 동안 대답이 없으면 그만 기다린다. 늦게 온 대답은 아직 고르지 않은 붓만 채운다", async () => {
    const rows = await rowsWith({ smudge: chalk, "dodge-burn": chalk }), { open, answer } = lateStore();
    vi.useFakeTimers();
    const choices = createRetouchTipChoices(open), finished = vi.fn();
    void choices.load().then(finished);
    await vi.advanceTimersByTimeAsync(2_999);
    expect([finished.mock.calls.length, choices.storage()]).toEqual([0, "loading"]);
    await vi.advanceTimersByTimeAsync(1);
    expect([finished.mock.calls.length, choices.storage()]).toEqual([1, "unavailable"]);

    choices.take("smudge", hatching);
    answer(storeOver(rows));
    await vi.advanceTimersByTimeAsync(0);
    expect(inUse(choices)).toEqual([hatching.name, chalk.name, null]);
    expect(choices.storage()).toBe("ready");
  });

  it("저장소가 막혀도 불러오기는 끝나고, 고른 모양은 이 탭에서 쓴다. 저장하지 못했다고 알린다", async () => {
    const choices = createRetouchTipChoices(() => Promise.reject(new Error("막힘")));
    await expect(choices.load()).resolves.toBeUndefined();
    expect(choices.storage()).toBe("unavailable");
    expect(choices.take("smudge", chalk)).toBe(true);
    await settled();
    expect([...inUse(choices), choices.storage()]).toEqual([chalk.name, null, null, "unsaved"]);
  });

  it("막혔던 저장소가 돌아오면, 다음에 고를 때 못 읽은 모양까지 불러온다", async () => {
    const rows = await rowsWith({ "dodge-burn": chalk });
    let blocked = true;
    const choices = createRetouchTipChoices(async () => {
      if (blocked) throw new Error("다른 탭이 쓰는 중");
      return storeOver(rows);
    });
    await choices.load();
    expect([...inUse(choices), choices.storage()]).toEqual([null, null, null, "unavailable"]);
    blocked = false;
    choices.take("smudge", hatching);
    await settled();
    expect([...inUse(choices), choices.storage()]).toEqual([hatching.name, chalk.name, null, "ready"]);
  });

  it("돌아온 저장소가 느려도, 저장한 모양을 저장하지 못했다고 하지 않는다. 3초는 쓰는 데만 준다", async () => {
    vi.useFakeTimers();
    const rows: Rows = new Map();
    let blocked = true;
    const slow = { ...storeOver(rows), get: async (key: string) => { await sleep(150); return rows.get(key) ?? null; } };
    const choices = createRetouchTipChoices(async () => {
      if (blocked) throw new Error("다른 탭이 쓰는 중");
      await sleep(2_900);
      return slow;
    });
    await choices.load();
    blocked = false;
    choices.take("smudge", chalk);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([[...rows.keys()], choices.storage()]).toEqual([["smudge"], "ready"]);
  });

  it("저장하지 못한 것은 다음에 고를 때 함께 저장한다", async () => {
    const rows: Rows = new Map(), full = vi.fn(async (key: string, value: string) => { rows.set(key, value); });
    full.mockRejectedValueOnce(new Error("자리가 없음"));
    const choices = createRetouchTipChoices(async () => storeOver(rows, full));
    await choices.load();
    choices.take("smudge", chalk);
    await settled();
    expect([rows.size, choices.storage()]).toEqual([0, "unsaved"]);

    choices.take("wet-mix", hatching);
    await settled();
    expect(choices.storage()).toBe("ready");
    expect(inUse(await openTab(rows))).toEqual([chalk.name, null, hatching.name]);
  });

  it("저장이 3초 넘게 걸리면 저장하지 못했다고 알리고, 밀린 것까지 다 끝나야 거둔다", async () => {
    vi.useFakeTimers();
    const rows: Rows = new Map();
    const choices = createRetouchTipChoices(async () => storeOver(rows, async (key, value) => {
      await sleep(5_000);
      rows.set(key, value);
    }));
    await choices.load();
    choices.take("smudge", chalk);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(choices.storage()).toBe("ready");
    await vi.advanceTimersByTimeAsync(1);
    expect(choices.storage()).toBe("unsaved");
    choices.take("wet-mix", hatching);
    await vi.advanceTimersByTimeAsync(2_000);
    expect([[...rows.keys()], choices.storage()]).toEqual([["smudge"], "unsaved"]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect([[...rows.keys()], choices.storage()]).toEqual([["smudge", "wet-mix"], "ready"]);
  });

  it("잘 읽고 잘 저장했으면, 3초가 지나도 못 했다고 하지 않는다", async () => {
    vi.useFakeTimers();
    const choices = await openTab(new Map()), changed = vi.fn();
    choices.take("smudge", chalk);
    choices.subscribe(changed);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([choices.storage(), changed.mock.calls.length]).toEqual(["ready", 0]);
  });

  it("저장소는 열렸는데 읽다가 실패해도 읽지 못했다고 알린다", async () => {
    const choices = createRetouchTipChoices(async () => ({ ...storeOver(new Map()), get: () => Promise.reject(new Error("읽기 실패")) }));
    await choices.load();
    expect([...inUse(choices), choices.storage()]).toEqual([null, null, null, "unavailable"]);
  });

  it("앞서 고른 것이 늦게 저장돼도 마지막에 고른 것이 남는다", async () => {
    const rows: Rows = new Map(), waits = [30, 0];
    const choices = createRetouchTipChoices(async () => storeOver(rows, async (key, value) => {
      await sleep(waits.shift()!);
      rows.set(key, value);
    }));
    await choices.load();
    choices.take("smudge", chalk);
    await settled();
    choices.take("smudge", hatching);
    await vi.waitFor(() => expect(waits).toEqual([]));
    await sleep(60);
    expect(inUse(await openTab(rows))).toEqual([hatching.name, null, null]);
  });

  it("바뀔 때만 알린다. 바뀌기 전에는 같은 객체를 주므로 화면이 헛돌지 않는다", async () => {
    const choices = await openTab(new Map()), changed = vi.fn(), leave = choices.subscribe(changed);
    choices.setShaped("smudge", false);
    expect(changed).not.toHaveBeenCalled();

    const round = choices.get("smudge"), other = choices.get("wet-mix");
    choices.take("smudge", chalk);
    expect(changed).toHaveBeenCalledOnce();
    expect(choices.get("smudge")).not.toBe(round);
    expect(choices.get("smudge")).toBe(choices.get("smudge"));
    expect(choices.get("wet-mix")).toBe(other);
    await settled();
    expect(changed).toHaveBeenCalledOnce(); // 저장이 잘 되면 화면에 바뀌는 것이 없다.

    leave();
    choices.setShaped("smudge", false);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("다 읽었거나 읽지 못했으면 기다리던 화면에 알린다", async () => {
    for (const open of [async () => storeOver(new Map()), () => Promise.reject(new Error("막힘"))]) {
      const choices = createRetouchTipChoices(open), told: string[] = [];
      choices.subscribe(() => told.push(choices.storage()));
      await choices.load();
      expect(told).toHaveLength(1);
      expect(told).not.toContain("loading");
    }
  });

  it("먼저 부르지 않으면 저장소를 열지 않고, 여러 번 불러도 한 번만 읽는다", async () => {
    const get = vi.fn(async () => null), open = vi.fn(async () => ({ ...storeOver(new Map()), get }));
    const choices = createRetouchTipChoices(open);
    expect([open.mock.calls.length, choices.storage()]).toEqual([0, "loading"]);
    await Promise.all([choices.load(), choices.load()]);
    await choices.load();
    expect(get).toHaveBeenCalledTimes(RETOUCH_TIP_TOOLS.length);
  });

  it("제품은 처음 읽을 때에야 SQLite 를 부르고, 붓마다 한 줄씩 적는다", async () => {
    expect(sqlite.loaded).toBe(0);
    await retouchTips.load();
    expect(sqlite.loaded).toBe(1);
    expect(retouchTips.take("dodge-burn", chalk)).toBe(true);
    await vi.waitFor(() => expect([...sqlite.rows.keys()]).toEqual(["studio-retouch-tips-v1/dodge-burn"]));
    expect(JSON.parse(sqlite.rows.get("studio-retouch-tips-v1/dodge-burn")!)).toMatchObject({
      version: 1, shaped: true, name: chalk.name, brush: { brushId: "chalk" },
    });
  });

  it("목록의 브러시는 모두 가져올 수 있고, 가져오면서 설정이 하나도 달라지지 않는다", async () => {
    const choices = await openTab(new Map()), plain = (brush: unknown): unknown => JSON.parse(JSON.stringify(brush));
    const changed: string[] = [];
    let tried = 0;
    for (const { id } of STUDIO_LIBRARY_PAINT_BRUSH_CATALOG_ITEMS) {
      const picked = await pick(id);
      if (!picked) continue;
      tried += 1;
      const taken = choices.take("smudge", picked);
      if (!taken || !isDeepStrictEqual(plain(choices.get("smudge").kept?.brush), plain(picked.brush))) changed.push(id);
    }
    expect(tried).toBeGreaterThan(300);
    expect(changed).toEqual([]);
  }, 60_000);
});
