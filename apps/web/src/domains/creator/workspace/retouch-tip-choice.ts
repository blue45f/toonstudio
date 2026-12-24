/**
 * 픽셀 붓(문지르기·닷지/번·혼색)이 빌려 쓰는 브러시 모양을 붓마다 기억한다.
 *
 * 그리기 브러시를 따라다니지 않고, 단추를 누를 때 그 브러시를 통째로 베껴 둔다. 펜은 그리는 내내 바뀌는데, 그때마다 문지르기의 결까지 바뀌면 쓸 수
 * 없다. 베낀 것이므로 원래 브러시를 고치거나 지워도 그대로다. 만들어 둔 붓끝이 아니라 브러시를 적어 두면, 붓끝을 더 잘 만들게 됐을 때 다시 고르지
 * 않아도 된다.
 *
 * 기록은 이 브라우저의 SQLite 에 붓마다 한 줄씩 둔다. 여는 데 시간이 걸리므로, 획은 `load()` 가 끝난 뒤에 고른 것을 읽어야 한다.
 */
import { sanitizeBrushSnapshot, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import { placeRetouchTip } from "./retouch-tip-place";

import type { StudioAsyncKeyValueStore } from "./local-database";

export const RETOUCH_TIP_TOOLS = ["smudge", "dodge-burn", "wet-mix"] as const;
export type RetouchTipTool = (typeof RETOUCH_TIP_TOOLS)[number];

/** 베껴 둔 브러시와 그때의 이름. */
export interface KeptBrush {
  readonly name: string;
  readonly brush: StudioBrushSnapshot;
}

/** 그리기에서 지금 고른 브러시. */
export interface BrushInHand extends KeptBrush {
  /** 지우개를 들고 있다. 그때 brush 는 지우개의 설정이다. */
  readonly eraser: boolean;
}

export interface RetouchTipChoice {
  /** 베껴 둔 모양으로 긋는지. 아니면 둥근 붓이다. */
  readonly shaped: boolean;
  /** 둥근 붓으로 긋는 동안에도 남겨 둔다. */
  readonly kept: KeptBrush | null;
}

/** loading 은 아직 읽는 중, unavailable 은 읽지 못함, unsaved 는 고른 것을 저장하지 못해 이 탭에서만 쓰는 중이다. */
export type RetouchTipStorage = "loading" | "ready" | "unavailable" | "unsaved";

export interface RetouchTipChoices {
  /** 기억해 둔 것을 읽는다. 여러 번 불러도 한 번만 읽고, 실패하지 않으며, 3초 안에 끝난다. */
  readonly load: () => Promise<void>;
  /** `load()` 가 끝나기 전에는(부르기 전에도) loading 이다. */
  readonly storage: () => RetouchTipStorage;
  /** 바뀌기 전까지 같은 객체를 돌려준다(`useSyncExternalStore`). */
  readonly get: (tool: RetouchTipTool) => RetouchTipChoice;
  /** 브러시의 모양을 베껴 바로 쓴다. 이 브러시에서 붓끝을 만들 수 없으면 아무 것도 바꾸지 않고 false 를 돌려준다. */
  readonly take: (tool: RetouchTipTool, kept: KeptBrush) => boolean;
  readonly setShaped: (tool: RetouchTipTool, shaped: boolean) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const NAMESPACE = "studio-retouch-tips-v1";
const VERSION = 1;
/** 저장소가 이만큼 대답하지 않으면 없는 셈 치고 그리게 한다. 늦은 대답도 버리지는 않는다. */
const PATIENCE_MS = 3_000;
const ROUND: RetouchTipChoice = Object.freeze({ shaped: false, kept: null });

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

/** 붓끝을 만들 수 있는 브러시만 남긴다. 여기서 한 번 만들어 보았으므로 획을 시작하는 순간에는 실패하지 않는다. */
function usableBrush(raw: unknown): StudioBrushSnapshot | null {
  try {
    const { snapshot, adjustedFields } = sanitizeBrushSnapshot(raw);
    // 모르는 브러시는 기본 펜으로 바뀌어 나온다. 작가가 고른 모양이 아니다.
    const shape = adjustedFields.includes("brushId") ? null : retouchTipOfBrush(snapshot);
    if (!shape) return null;
    placeRetouchTip(shape, snapshot, { width: 1 }, 1, 1);
    return snapshot;
  } catch {
    return null;
  }
}

function readRow(row: string | null): RetouchTipChoice | null {
  try {
    const value: unknown = JSON.parse(row ?? "null");
    if (!isRecord(value) || value.version !== VERSION) return null;
    const { shaped, name } = value, brush = usableBrush(value.brush);
    return brush && typeof shaped === "boolean" && typeof name === "string" ? { shaped, kept: { name, brush } } : null;
  } catch {
    return null; // 깨진 기록은 없던 것으로 친다.
  }
}

/** 실패하지 않는 일이 끝나기를 기다린다. 너무 오래 걸리면 late 를 부르고 먼저 놓아준다. */
function patiently(work: Promise<void>, late: () => void): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { late(); resolve(); }, PATIENCE_MS);
    void work.then(() => { clearTimeout(timer); resolve(); });
  });
}

/** open 은 부를 때마다 지금 열려 있는 저장소를 준다. 시험은 가짜 저장소를 끼운다. */
export function createRetouchTipChoices(open: () => Promise<StudioAsyncKeyValueStore>): RetouchTipChoices {
  const choices = new Map<RetouchTipTool, RetouchTipChoice>();
  /** 이 탭에서 작가가 고른 붓. 기억해 둔 것보다 먼저다. */
  const chosenHere = new Set<RetouchTipTool>();
  /** 고른 것을 아직 저장하지 못한 붓. */
  const waiting = new Set<RetouchTipTool>();
  const listeners = new Set<() => void>();
  let loading: Promise<void> | null = null;
  let known: Exclude<RetouchTipStorage, "unsaved"> = "loading";
  let unsaved = false;
  let saving = Promise.resolve();

  const get = (tool: RetouchTipTool) => choices.get(tool) ?? ROUND;
  const storage = (): RetouchTipStorage => (unsaved && known !== "loading" ? "unsaved" : known);
  const tell = () => { for (const listener of [...listeners]) listener(); };

  function setUnsaved(next: boolean): void {
    const before = storage();
    unsaved = next;
    if (storage() !== before) tell();
  }

  async function read(): Promise<void> {
    try {
      const store = await open();
      const rows = await Promise.all(RETOUCH_TIP_TOOLS.map(async (tool) => ({ tool, remembered: readRow(await store.get(tool)) })));
      for (const { tool, remembered } of rows) {
        if (!remembered) continue;
        if (!chosenHere.has(tool)) choices.set(tool, remembered);
        else if (!get(tool).kept) {
          // 그 사이에 둥근 붓을 골랐다. 모양은 되돌릴 수 있게 남긴다.
          choices.set(tool, { ...remembered, shaped: false });
          save(tool);
        }
      }
      known = "ready";
    } catch {
      known = "unavailable";
    }
    tell();
  }

  async function writeWaiting(): Promise<void> {
    const tools = [...waiting];
    waiting.clear();
    try {
      const store = await open();
      for (const tool of tools) {
        const { shaped, kept } = get(tool);
        if (kept) await store.set(tool, JSON.stringify({ version: VERSION, shaped, ...kept }));
      }
    } catch {
      for (const tool of tools) waiting.add(tool); // 다음에 고를 때 함께 다시 저장한다.
      setUnsaved(true);
      return;
    }
    if (waiting.size === 0) setUnsaved(false);
    if (known === "unavailable") void read(); // 저장소가 돌아왔다. 못 읽은 것을 마저 읽는다. 저장은 끝났으므로 기다리지 않는다.
  }

  /** 앞의 저장이 끝난 뒤에 쓴다. 겹쳐 쓰면 먼저 고른 것이 나중에 남을 수 있다. */
  function save(tool: RetouchTipTool): void {
    waiting.add(tool);
    saving = saving.then(writeWaiting);
    void patiently(saving, () => setUnsaved(true));
  }

  function choose(tool: RetouchTipTool, choice: RetouchTipChoice): void {
    chosenHere.add(tool);
    choices.set(tool, choice);
    save(tool);
    tell();
  }

  return {
    load() {
      loading ??= patiently(read(), () => {
        known = "unavailable";
        tell();
      });
      return loading;
    },
    storage,
    get,
    take(tool, { name, brush: raw }) {
      const brush = usableBrush(raw);
      if (brush) choose(tool, { shaped: true, kept: { name, brush } });
      return brush !== null;
    },
    setShaped(tool, shaped) {
      const now = get(tool);
      if (shaped && !now.kept) return;
      if (shaped === now.shaped) chosenHere.add(tool); // 다 읽기 전에 누른 둥근 붓도 고른 것이다.
      else choose(tool, { ...now, shaped });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** SQLite 는 시작할 때 불러오지 않는다. 모양을 처음 읽거나 저장할 때 연다. */
export const retouchTips = createRetouchTipChoices(async () => {
  const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("./local-database-runtime");
  // 다른 탭이 쓰고 있어 열지 못한 연결은 그 탭이 닫혀도 실패한 채로 남는다. 놓아주고 다시 연다.
  await resetFailedStudioLocalDatabaseOwnership();
  return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
});
