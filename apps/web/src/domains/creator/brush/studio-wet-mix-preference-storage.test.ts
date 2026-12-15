/**
 * 혼색 브러시 선택(섞는 방식·물감 질감)을 브라우저에 기억하는 저장 계층 시험.
 *
 * - 저장 계층 자체: 주입한 저장소로 왕복·한쪽만 쓰기·깨진 값·다른 버전·예외를 던지는 저장소를 본다.
 * - 한쪽을 쓸 때 다른 쪽 자리에 옮길 수 없는 값(모양이 다른 값, 다시 직렬화하지 못할 만큼 깊게 중첩된 값)이 있어도 예외 없이 쓰는지 본다.
 * - 저장소가 없는 환경(node 시험 환경 = Worker 처럼 window 와 localStorage 가 없다)에서 두 선택 모듈이 기억 기능을 넣기 전과 똑같이
 *   움직이는지 본다. 기대값은 기억 기능을 넣기 전 코드에서 같은 순서로 실행해 받아 둔 기록이다.
 * - 모듈을 평가할 때 저장소에 닿지 않는지, Worker 가 실행하는 경로가 저장된 선택을 읽지 않는지 본다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyStudioRetouchWorkerRequest } from "../workspace/retouch-worker-runtime";
import { wetMixStroke, type WetMixSettings } from "./studio-wet-mix";
import {
  readStudioWetMixStoredModel,
  readStudioWetMixStoredTexture,
  STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY,
  STUDIO_WET_MIX_PREFERENCE_VERSION,
  writeStudioWetMixStoredModel,
  writeStudioWetMixStoredTexture,
} from "./studio-wet-mix-preference-storage";

import type { PreferenceStorage, StorageResolver } from "@/shared/lib/browser-preferences";

const KEY = STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY;
const TEXTURE = { dilution: 0.3, charge: 0.8, grade: 0.2, blur: 0.4, blurJitter: 0.25, wetnessJitter: 0.6 };

/** 메모리 저장소와, 그것을 돌려주는 해석기. 호출은 기록한다. */
function memoryStorage(initial?: string) {
  const items = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
  const storage = {
    getItem: vi.fn((key: string): string | null => items.get(key) ?? null),
    setItem: vi.fn((key: string, value: string): void => { items.set(key, value); }),
  } satisfies PreferenceStorage;
  const resolve: StorageResolver = () => storage;
  return { storage, resolve, raw: (): string | undefined => items.get(KEY) };
}

const throwingStorage: PreferenceStorage = {
  getItem: () => { throw new DOMException("blocked", "SecurityError"); },
  setItem: () => { throw new DOMException("full", "QuotaExceededError"); },
};

/**
 * 읽을 수는 있지만 다시 직렬화하지는 못할 만큼 깊게 중첩된 배열. 손으로 고친 기록이나 같은 출처의 다른 스크립트가 남길 수 있다.
 * JSON.parse 는 받아들이지만, JSON.stringify 가 재귀로 도는 런타임에서는 호출 스택을 넘겨 RangeError 를 던진다.
 */
const DEEP = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;

/** 이 런타임이 값을 JSON 으로 직렬화할 수 있는지. */
function canSerialise(value: unknown): boolean {
  try {
    JSON.stringify(value);
    return true;
  } catch {
    return false;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("혼색 선택 저장 계층 · 키 하나에 함께 기억", () => {
  it("버전이 붙은 키 하나를 쓴다", () => {
    expect(KEY).toBe("toonstudio:wet-mix-preferences:v1");
    expect(STUDIO_WET_MIX_PREFERENCE_VERSION).toBe(1);
  });

  it("섞는 방식을 쓰고 다시 읽는다", () => {
    const memory = memoryStorage();
    expect(readStudioWetMixStoredModel(memory.resolve)).toBeUndefined();
    expect(writeStudioWetMixStoredModel("latent-pigment", memory.resolve)).toBe(true);
    expect(memory.raw()).toBe('{"version":1,"mixModel":"latent-pigment"}');
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("latent-pigment");
    expect(memory.storage.setItem).toHaveBeenCalledTimes(1);
    expect(memory.storage.setItem).toHaveBeenLastCalledWith(KEY, '{"version":1,"mixModel":"latent-pigment"}');
    expect(memory.storage.getItem.mock.calls.every(([key]) => key === KEY)).toBe(true);
  });

  it("물감 질감을 쓰고 다시 읽는다", () => {
    const memory = memoryStorage();
    expect(readStudioWetMixStoredTexture(memory.resolve)).toBeUndefined();
    expect(writeStudioWetMixStoredTexture(TEXTURE, memory.resolve)).toBe(true);
    expect(memory.raw()).toBe(
      '{"version":1,"texture":{"dilution":0.3,"charge":0.8,"grade":0.2,"blur":0.4,"blurJitter":0.25,"wetnessJitter":0.6}}',
    );
    expect(readStudioWetMixStoredTexture(memory.resolve)).toEqual(TEXTURE);
  });

  it("한쪽을 써도 다른 쪽은 남고, 어느 쪽을 먼저 쓰든 같은 기록이 된다", () => {
    const modelFirst = memoryStorage();
    writeStudioWetMixStoredModel("ryb", modelFirst.resolve);
    writeStudioWetMixStoredTexture(TEXTURE, modelFirst.resolve);
    const textureFirst = memoryStorage();
    writeStudioWetMixStoredTexture(TEXTURE, textureFirst.resolve);
    writeStudioWetMixStoredModel("ryb", textureFirst.resolve);

    for (const memory of [modelFirst, textureFirst]) {
      expect(readStudioWetMixStoredModel(memory.resolve)).toBe("ryb");
      expect(readStudioWetMixStoredTexture(memory.resolve)).toEqual(TEXTURE);
    }
    expect(textureFirst.raw()).toBe(modelFirst.raw());

    writeStudioWetMixStoredModel("spectral-wgm", modelFirst.resolve);
    expect(readStudioWetMixStoredModel(modelFirst.resolve)).toBe("spectral-wgm");
    expect(readStudioWetMixStoredTexture(modelFirst.resolve)).toEqual(TEXTURE);
  });

  it("쓸 때마다 저장된 기록을 다시 읽어, 그 사이 다른 탭이 쓴 쪽을 덮지 않는다", () => {
    const memory = memoryStorage();
    writeStudioWetMixStoredModel("ryb", memory.resolve);
    // 다른 탭이 질감을 썼다.
    memory.storage.setItem(KEY, JSON.stringify({ version: 1, mixModel: "ryb", texture: TEXTURE }));
    writeStudioWetMixStoredModel("lerp", memory.resolve);
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("lerp");
    expect(readStudioWetMixStoredTexture(memory.resolve)).toEqual(TEXTURE);
  });

  it("읽은 값은 검증하지 않고 돌려준다 — 받아들일지는 각 선택 모듈이 정한다", () => {
    const memory = memoryStorage(JSON.stringify({ version: 1, mixModel: "kubelka", texture: { blur: "soft", extra: 7 } }));
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("kubelka");
    expect(readStudioWetMixStoredTexture(memory.resolve)).toEqual({ blur: "soft", extra: 7 });
    expect(readStudioWetMixStoredModel(memoryStorage('{"version":1,"mixModel":7}').resolve)).toBe(7);
  });
});

describe("혼색 선택 저장 계층 · 읽을 수 없는 기록", () => {
  it.each([
    ["깨진 JSON", "{not json"],
    ["빈 문자열", ""],
    ["null", "null"],
    ["배열", '[{"version":1,"mixModel":"ryb"}]'],
    ["숫자", "7"],
    ["문자열", '"ryb"'],
    ["버전 없음", '{"mixModel":"ryb","texture":{"blur":0.4}}'],
    ["다음 버전", '{"version":2,"mixModel":"ryb","texture":{"blur":0.4}}'],
    ["문자열 버전", '{"version":"1","mixModel":"ryb","texture":{"blur":0.4}}'],
  ])("%s 은 저장된 것이 없는 것과 같고, 그 위에 쓰면 새 기록이 된다", (_label, stored) => {
    const memory = memoryStorage(stored);
    expect(readStudioWetMixStoredModel(memory.resolve)).toBeUndefined();
    expect(readStudioWetMixStoredTexture(memory.resolve)).toBeUndefined();

    expect(writeStudioWetMixStoredModel("spectral-wgm", memory.resolve)).toBe(true);
    // 읽을 수 없던 기록의 항목은 옮기지 않는다.
    expect(memory.raw()).toBe('{"version":1,"mixModel":"spectral-wgm"}');
  });

  it.each([
    ["문자열", '{"version":1,"mixModel":"ryb","texture":"soft"}'],
    ["배열", '{"version":1,"mixModel":"ryb","texture":[0.4]}'],
    ["null", '{"version":1,"mixModel":"ryb","texture":null}'],
    ["숫자", '{"version":1,"mixModel":"ryb","texture":0.4}'],
  ])("객체가 아닌 질감(%s)은 없는 것으로 읽고, 같은 기록의 섞는 방식은 그대로 읽는다", (_label, stored) => {
    const memory = memoryStorage(stored);
    expect(readStudioWetMixStoredTexture(memory.resolve)).toBeUndefined();
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("ryb");
  });
});

describe("혼색 선택 저장 계층 · 다른 쪽 항목을 옮길 수 없을 때", () => {
  it.each([
    ["숫자", "7"],
    ["null", "null"],
    ["객체", '{"id":"ryb"}'],
    ["깊게 중첩된 배열", DEEP],
  ])("문자열이 아닌 섞는 방식(%s)은 질감을 쓸 때 옮기지 않고, 예외 없이 질감만 쓴다", (_label, mixModel) => {
    const memory = memoryStorage(`{"version":1,"mixModel":${mixModel},"texture":{"blur":0.4}}`);
    expect(writeStudioWetMixStoredTexture(TEXTURE, memory.resolve)).toBe(true);
    expect(memory.raw()).toBe(JSON.stringify({ version: 1, texture: TEXTURE }));
  });

  it.each([
    ["문자열", '"soft"'],
    ["배열", "[0.4]"],
    ["null", "null"],
    ["숫자", "0.4"],
    ["깊게 중첩된 배열", DEEP],
  ])("객체가 아닌 질감(%s)은 섞는 방식을 쓸 때 옮기지 않고, 예외 없이 섞는 방식만 쓴다", (_label, texture) => {
    const memory = memoryStorage(`{"version":1,"mixModel":"ryb","texture":${texture}}`);
    expect(writeStudioWetMixStoredModel("spectral-wgm", memory.resolve)).toBe(true);
    expect(memory.raw()).toBe('{"version":1,"mixModel":"spectral-wgm"}');
  });

  it("옮길지는 모양만 본다 — 알 수 없는 방식 이름(문자열)과 모르는 항목이 든 질감(객체)은 그대로 옮긴다", () => {
    const stored = '{"version":1,"mixModel":"kubelka","texture":{"blur":"soft","extra":[7]}}';
    const textureWritten = memoryStorage(stored);
    expect(writeStudioWetMixStoredTexture(TEXTURE, textureWritten.resolve)).toBe(true);
    expect(textureWritten.raw()).toBe(JSON.stringify({ version: 1, mixModel: "kubelka", texture: TEXTURE }));

    const modelWritten = memoryStorage(stored);
    expect(writeStudioWetMixStoredModel("ryb", modelWritten.resolve)).toBe(true);
    expect(modelWritten.raw()).toBe('{"version":1,"mixModel":"ryb","texture":{"blur":"soft","extra":[7]}}');
  });

  it("옮길 질감이 객체여도 그 안의 값 때문에 직렬화할 수 없으면, 질감을 빼고 섞는 방식을 쓴다", () => {
    const stored = `{"version":1,"mixModel":"ryb","texture":{"blur":0.4,"extra":${DEEP}}}`;
    // 깊은 값도 직렬화하는 런타임에서는 고칠 것이 없으므로 질감이 그대로 옮겨진다.
    const carriedOver = canSerialise(JSON.parse(stored));
    const memory = memoryStorage(stored);

    expect(writeStudioWetMixStoredModel("spectral-wgm", memory.resolve)).toBe(true);
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("spectral-wgm");
    expect(readStudioWetMixStoredTexture(memory.resolve)?.blur).toBe(carriedOver ? 0.4 : undefined);

    // 그 뒤로는 어느 쪽이든 계속 쓸 수 있다.
    expect(writeStudioWetMixStoredTexture(TEXTURE, memory.resolve)).toBe(true);
    expect(memory.raw()).toBe(JSON.stringify({ version: 1, mixModel: "spectral-wgm", texture: TEXTURE }));
  });

  it("쓰려는 값 자체를 직렬화할 수 없으면 예외 없이 false 를 돌려주고 기록을 그대로 둔다", () => {
    const stored = JSON.stringify({ version: 1, mixModel: "ryb", texture: TEXTURE });
    const memory = memoryStorage(stored);
    const cyclic: Record<string, unknown> = { blur: 0.4 };
    cyclic.self = cyclic;

    expect(writeStudioWetMixStoredTexture(cyclic, memory.resolve)).toBe(false);
    expect(memory.storage.setItem).not.toHaveBeenCalled();
    expect(memory.raw()).toBe(stored);
  });
});

describe("혼색 선택 저장 계층 · 저장소가 없거나 막혔을 때", () => {
  it("읽기·쓰기에서 예외를 던지는 저장소는 조용히 넘어간다", () => {
    const resolve: StorageResolver = () => throwingStorage;
    expect(() => readStudioWetMixStoredModel(resolve)).not.toThrow();
    expect(readStudioWetMixStoredModel(resolve)).toBeUndefined();
    expect(readStudioWetMixStoredTexture(resolve)).toBeUndefined();
    expect(writeStudioWetMixStoredModel("ryb", resolve)).toBe(false);
    expect(writeStudioWetMixStoredTexture(TEXTURE, resolve)).toBe(false);
  });

  it("쓰기만 막힌 저장소는 읽기는 되고, 쓰기는 false 를 돌려주며 기록을 바꾸지 않는다", () => {
    const memory = memoryStorage('{"version":1,"mixModel":"ryb"}');
    memory.storage.setItem.mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("ryb");
    expect(writeStudioWetMixStoredModel("lerp", memory.resolve)).toBe(false);
    expect(readStudioWetMixStoredModel(memory.resolve)).toBe("ryb");
  });

  it("저장소를 내주지 않거나 저장소 접근 자체가 예외를 던져도 넘어간다", () => {
    const blocked: StorageResolver = () => { throw new DOMException("denied", "SecurityError"); };
    for (const resolve of [(): undefined => undefined, blocked]) {
      expect(readStudioWetMixStoredModel(resolve)).toBeUndefined();
      expect(readStudioWetMixStoredTexture(resolve)).toBeUndefined();
      expect(writeStudioWetMixStoredModel("ryb", resolve)).toBe(false);
      expect(writeStudioWetMixStoredTexture(TEXTURE, resolve)).toBe(false);
    }
  });

  it("기본 해석기는 window 가 없으면 저장소 없음이고, 있으면 window.localStorage 를 쓴다", () => {
    expect(typeof window).toBe("undefined");
    expect(readStudioWetMixStoredModel()).toBeUndefined();
    expect(writeStudioWetMixStoredModel("ryb")).toBe(false);
    expect(writeStudioWetMixStoredTexture(TEXTURE)).toBe(false);

    const memory = memoryStorage();
    vi.stubGlobal("window", { localStorage: memory.storage });
    expect(writeStudioWetMixStoredModel("ryb")).toBe(true);
    expect(writeStudioWetMixStoredTexture(TEXTURE)).toBe(true);
    expect(readStudioWetMixStoredModel()).toBe("ryb");
    expect(readStudioWetMixStoredTexture()).toEqual(TEXTURE);
    expect(memory.raw()).toBe(JSON.stringify({ version: 1, mixModel: "ryb", texture: TEXTURE }));

    // 저장소 속성을 읽는 것부터 막힌 브라우저(샌드박스 프레임 등).
    vi.stubGlobal("window", { get localStorage(): Storage { throw new DOMException("denied", "SecurityError"); } });
    expect(readStudioWetMixStoredModel()).toBeUndefined();
    expect(writeStudioWetMixStoredModel("lerp")).toBe(false);
  });
});

/** 새로 평가한 두 선택 모듈(모듈 상태가 처음 그대로다). */
async function freshPreferenceModules() {
  vi.resetModules();
  const model = await import("./studio-wet-mix-model");
  const texture = await import("./studio-wet-mix-texture");
  return { model, texture };
}

type PreferenceModules = Awaited<ReturnType<typeof freshPreferenceModules>>;

/** 두 선택 모듈의 밖에서 보이는 동작을 정해진 순서로 돌려 기록한다(JSON 으로 옮길 수 있는 값만 남긴다). */
function recordObservableBehaviour({ model, texture }: PreferenceModules): unknown {
  const log: unknown[] = [];
  const attempt = (run: () => unknown): unknown => {
    try {
      return run();
    } catch (error) {
      return error instanceof Error
        ? { thrown: error.name, isTypeError: error instanceof TypeError, message: error.message }
        : { thrown: String(error) };
    }
  };

  let modelCalls = 0;
  const offModel = model.subscribeStudioWetMixModelPreference(() => { modelCalls += 1; });
  log.push(["model.initial", model.getStudioWetMixModelPreference()]);
  log.push(["model.set(spectral-wgm)", attempt(() => model.setStudioWetMixModelPreference("spectral-wgm")), modelCalls]);
  log.push(["model.get", model.getStudioWetMixModelPreference(), modelCalls]);
  log.push(["model.set(spectral-wgm) again", attempt(() => model.setStudioWetMixModelPreference("spectral-wgm")), modelCalls]);
  log.push(["model.set(kubelka)", attempt(() => model.setStudioWetMixModelPreference("kubelka")), modelCalls]);
  log.push(["model.set(undefined)", attempt(() => model.setStudioWetMixModelPreference(undefined)), modelCalls]);
  log.push(["model.set(null)", attempt(() => model.setStudioWetMixModelPreference(null)), modelCalls]);
  log.push(["model.set(7)", attempt(() => model.setStudioWetMixModelPreference(7)), modelCalls]);
  log.push(["model.get after rejects", model.getStudioWetMixModelPreference(), modelCalls]);
  log.push(["model.set(ryb)", attempt(() => model.setStudioWetMixModelPreference("ryb")), modelCalls]);
  log.push(["model.set(latent-pigment)", attempt(() => model.setStudioWetMixModelPreference("latent-pigment")), modelCalls]);
  log.push(["model.reset", attempt(() => model.resetStudioWetMixModelPreference()), model.getStudioWetMixModelPreference(), modelCalls]);
  log.push(["model.reset again", attempt(() => model.resetStudioWetMixModelPreference()), model.getStudioWetMixModelPreference(), modelCalls]);
  offModel();
  log.push(["model.set(ryb) after unsubscribe", attempt(() => model.setStudioWetMixModelPreference("ryb")), modelCalls]);
  model.resetStudioWetMixModelPreference();
  log.push(["model.constants", model.STUDIO_WET_MIX_MODELS, model.STUDIO_WET_MIX_MODEL_DEFAULT, Object.isFrozen(model.STUDIO_WET_MIX_MODELS)]);

  let textureCalls = 0;
  const offTexture = texture.subscribeStudioWetMixTexturePreference(() => { textureCalls += 1; });
  const defaults = texture.STUDIO_WET_MIX_TEXTURE_DEFAULT;
  const snap = (): unknown => {
    const value = texture.getStudioWetMixTexturePreference();
    return { value: { ...value }, isDefaultObject: value === defaults, frozen: Object.isFrozen(value), keys: Object.keys(value) };
  };
  log.push(["texture.initial", snap(), textureCalls]);
  log.push(["texture.settings initial", texture.getStudioWetMixTextureSettings()]);
  const first = texture.setStudioWetMixTexturePreference({ blur: 2, wetnessJitter: -1 });
  log.push(["texture.set({blur:2,wetnessJitter:-1})", { ...first }, first === texture.getStudioWetMixTexturePreference(), snap(), textureCalls]);
  const second = texture.setStudioWetMixTexturePreference({ blurJitter: Number.NaN });
  log.push(["texture.set({blurJitter:NaN})", second === first, snap(), textureCalls]);
  const third = texture.setStudioWetMixTexturePreference({ blur: 1 });
  log.push(["texture.set({blur:1}) same", third === first, textureCalls]);
  // 형 검사를 거치지 않은 값이 런타임에 들어와도 그 항목은 그대로 둔다.
  const setUnchecked: (patch: object) => unknown = texture.setStudioWetMixTexturePreference;
  const junk = { dilution: "0.5", charge: Number.POSITIVE_INFINITY, grade: null, blur: undefined };
  log.push(["texture.set(junk)", setUnchecked(junk) === first, textureCalls]);
  log.push(["texture.set({})", texture.setStudioWetMixTexturePreference({}) === first, textureCalls]);
  const fourth = texture.setStudioWetMixTexturePreference({ dilution: 0.3, charge: 0.8, grade: 0.2, blur: 0.4, blurJitter: 0.25, wetnessJitter: 0.6 });
  log.push(["texture.set(all)", { ...fourth }, snap(), textureCalls]);
  log.push(["texture.settings after all", texture.getStudioWetMixTextureSettings()]);
  log.push(["texture.settings pure(default)", texture.studioWetMixTextureSettings(defaults)]);
  const back = texture.setStudioWetMixTexturePreference({ ...defaults });
  log.push(["texture.set(default values)", back === defaults, { ...back }, snap(), textureCalls]);
  texture.resetStudioWetMixTexturePreference();
  log.push(["texture.reset", snap(), textureCalls]);
  texture.resetStudioWetMixTexturePreference();
  log.push(["texture.reset again", snap(), textureCalls]);
  offTexture();
  texture.setStudioWetMixTexturePreference({ grade: 1 });
  log.push(["texture.set({grade:1}) after unsubscribe", snap(), textureCalls]);
  texture.resetStudioWetMixTexturePreference();
  log.push(["texture.final", snap(), textureCalls, { ...defaults }, texture.STUDIO_WET_MIX_DEFAULT_LOAD_DEPLETION]);

  return JSON.parse(JSON.stringify(log));
}

const TEXTURE_KEYS = ["dilution", "charge", "grade", "blur", "blurJitter", "wetnessJitter"];
const DEFAULT_VALUE = { dilution: 0, charge: 0.5, grade: 0, blur: 0, blurJitter: 0, wetnessJitter: 0 };
const BLURRED_VALUE = { dilution: 0, charge: 0.5, grade: 0, blur: 1, blurJitter: 0, wetnessJitter: 0 };
const DEFAULT_SETTINGS = { loadDepletion: 0.06, solventDilution: 0, paperGrainDepth: 0, blur: 0, blurJitter: 0, wetnessJitter: 0 };
const rejected = (value: string) => ({ thrown: "TypeError", isTypeError: true, message: `알 수 없는 혼색 방식이에요(받은 값: ${value}).` });
const snapshot = (value: Record<string, number>, isDefaultObject: boolean) => ({ value, isDefaultObject, frozen: true, keys: TEXTURE_KEYS });

/**
 * 기억 기능을 넣기 전 코드(저장소를 전혀 쓰지 않던 모듈)에서 `recordObservableBehaviour` 와 같은 순서를 실행해 받아 둔 기록.
 * 값은 그때 출력 그대로이고, 되풀이되는 덩어리만 위 상수로 묶었다.
 */
const BEHAVIOUR_BEFORE_PERSISTENCE = [
  ["model.initial", "lerp"],
  ["model.set(spectral-wgm)", "spectral-wgm", 1],
  ["model.get", "spectral-wgm", 1],
  ["model.set(spectral-wgm) again", "spectral-wgm", 1],
  ["model.set(kubelka)", rejected("kubelka"), 1],
  ["model.set(undefined)", rejected("undefined"), 1],
  ["model.set(null)", rejected("null"), 1],
  ["model.set(7)", rejected("7"), 1],
  ["model.get after rejects", "spectral-wgm", 1],
  ["model.set(ryb)", "ryb", 2],
  ["model.set(latent-pigment)", "latent-pigment", 3],
  ["model.reset", null, "lerp", 4],
  ["model.reset again", null, "lerp", 4],
  ["model.set(ryb) after unsubscribe", "ryb", 4],
  ["model.constants", ["lerp", "spectral-wgm", "latent-pigment", "ryb"], "lerp", true],
  ["texture.initial", snapshot(DEFAULT_VALUE, true), 0],
  ["texture.settings initial", DEFAULT_SETTINGS],
  ["texture.set({blur:2,wetnessJitter:-1})", BLURRED_VALUE, true, snapshot(BLURRED_VALUE, false), 1],
  ["texture.set({blurJitter:NaN})", true, snapshot(BLURRED_VALUE, false), 1],
  ["texture.set({blur:1}) same", true, 1],
  ["texture.set(junk)", true, 1],
  ["texture.set({})", true, 1],
  ["texture.set(all)", TEXTURE, snapshot(TEXTURE, false), 2],
  ["texture.settings after all", { loadDepletion: 0.009599999999999996, solventDilution: 0.3, paperGrainDepth: 0.2, blur: 0.4, blurJitter: 0.25, wetnessJitter: 0.6 }],
  ["texture.settings pure(default)", DEFAULT_SETTINGS],
  ["texture.set(default values)", false, DEFAULT_VALUE, snapshot(DEFAULT_VALUE, false), 3],
  ["texture.reset", snapshot(DEFAULT_VALUE, true), 4],
  ["texture.reset again", snapshot(DEFAULT_VALUE, true), 4],
  ["texture.set({grade:1}) after unsubscribe", snapshot({ ...DEFAULT_VALUE, grade: 1 }, false), 4],
  ["texture.final", snapshot(DEFAULT_VALUE, true), 4, DEFAULT_VALUE, 0.06],
];

describe("혼색 선택 · 저장소가 없는 환경은 기억 기능을 넣기 전과 같다", () => {
  it("window 와 localStorage 가 없는 곳(Worker 와 같은 환경)", async () => {
    // node 시험 환경에는 window 가 없다. 전역 localStorage 를 주는 런타임에서도 같은 조건이 되게 비워 둔다.
    vi.stubGlobal("localStorage", undefined);
    expect(typeof window).toBe("undefined");
    expect(typeof localStorage).toBe("undefined");
    expect(recordObservableBehaviour(await freshPreferenceModules())).toEqual(BEHAVIOUR_BEFORE_PERSISTENCE);
  });

  it("저장소 접근이 막힌 브라우저", async () => {
    vi.stubGlobal("window", { get localStorage(): Storage { throw new DOMException("denied", "SecurityError"); } });
    expect(recordObservableBehaviour(await freshPreferenceModules())).toEqual(BEHAVIOUR_BEFORE_PERSISTENCE);
  });

  it("읽기·쓰기에서 예외를 던지는 저장소", async () => {
    vi.stubGlobal("window", { localStorage: throwingStorage });
    expect(recordObservableBehaviour(await freshPreferenceModules())).toEqual(BEHAVIOUR_BEFORE_PERSISTENCE);
  });

  it("비어 있는 저장소가 있을 때도 밖에서 보이는 동작은 같고, 마지막 선택이 기록으로 남는다", async () => {
    const memory = memoryStorage();
    vi.stubGlobal("window", { localStorage: memory.storage });
    expect(recordObservableBehaviour(await freshPreferenceModules())).toEqual(BEHAVIOUR_BEFORE_PERSISTENCE);
    expect(memory.raw()).toBe(JSON.stringify({ version: 1, mixModel: "lerp", texture: DEFAULT_VALUE }));
  });
});

describe("혼색 선택 · 모듈 평가와 Worker 경로는 저장소에 닿지 않는다", () => {
  it("선택 모듈·저장 계층·Worker 프로토콜을 평가하는 동안 localStorage 를 읽지 않고, 값을 처음 읽을 때 한 번 읽는다", async () => {
    const memory = memoryStorage(JSON.stringify({ version: 1, mixModel: "ryb", texture: TEXTURE }));
    const touch = vi.fn(() => memory.storage);
    vi.stubGlobal("window", { get localStorage() { return touch(); } });

    vi.resetModules();
    await import("./studio-wet-mix-preference-storage");
    await import("../workspace/retouch-worker-protocol");
    const model = await import("./studio-wet-mix-model");
    const texture = await import("./studio-wet-mix-texture");
    expect(touch).not.toHaveBeenCalled();
    expect(memory.storage.getItem).not.toHaveBeenCalled();

    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
    expect(model.getStudioWetMixModelPreference()).toBe("ryb");
    expect(memory.storage.getItem).toHaveBeenCalledTimes(1);
    expect(texture.getStudioWetMixTexturePreference()).toEqual(TEXTURE);
    expect(texture.getStudioWetMixTextureSettings().blur).toBe(0.4);
    expect(memory.storage.getItem).toHaveBeenCalledTimes(2);
    expect(memory.storage.setItem).not.toHaveBeenCalled();
  });

  it("Worker 가 실행하는 경로는 요청에 담긴 값만 쓰고, 저장된 선택을 읽지 않는다", () => {
    const memory = memoryStorage(JSON.stringify({ version: 1, mixModel: "spectral-wgm", texture: TEXTURE }));
    vi.stubGlobal("window", { localStorage: memory.storage });

    const width = 32, height = 24;
    const canvas = (): Uint8ClampedArray => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let index = 0; index < width * height; index += 1) {
        data.set(index % width < width / 2 ? [220, 30, 30, 255] : [30, 40, 220, 255], index * 4);
      }
      return data;
    };
    const points = [{ x: 4, y: 12 }, { x: 28, y: 12 }];
    const settings: WetMixSettings = {
      radiusPx: 6, hardness: 0.6, strength: 0.5, wetness: 0.8, pickup: 0.6, paintColor: { r: 240, g: 200, b: 40 },
    };
    const viaWorkerRuntime = (requestSettings: WetMixSettings): number[] =>
      Array.from(applyStudioRetouchWorkerRequest({ kind: "wet-mix", data: canvas(), w: width, h: height, points, settings: requestSettings }).data);
    const direct = (coreSettings: WetMixSettings): number[] => Array.from(wetMixStroke(canvas(), width, height, points, coreSettings));

    const plain = viaWorkerRuntime(settings);
    expect(plain).toEqual(direct(settings));
    expect(viaWorkerRuntime({ ...settings, mixModel: "ryb" })).toEqual(direct({ ...settings, mixModel: "ryb" }));
    // 저장된 선택(분광 물감·질감)을 읽었다면 결과가 달라졌을 것이다.
    expect(plain).not.toEqual(direct({ ...settings, mixModel: "spectral-wgm" }));
    expect(plain).not.toEqual(direct({ ...settings, blur: TEXTURE.blur, solventDilution: TEXTURE.dilution }));
    expect(memory.storage.getItem).not.toHaveBeenCalled();
    expect(memory.storage.setItem).not.toHaveBeenCalled();
  });
});
