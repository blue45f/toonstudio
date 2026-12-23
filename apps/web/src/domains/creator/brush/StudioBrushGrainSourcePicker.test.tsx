// @vitest-environment jsdom
/** 질감 고르기: 고른 이름이 그레인에 적히고, 지금 쓰는 질감이 눌려 보인다. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { StudioBrushGrainImageError, readStudioBrushGrainImage, type StudioBrushGrainImage } from "./studio-brush-grain-image-tile";
import { STUDIO_BRUSH_GRAIN_SOURCES } from "./studio-brush-grain-source-catalog";
import { encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";
import { bakeStudioBrushPatternTileBytes, bakeStudioPaperMediaTileBytes } from "./studio-brush-grain-tile-fields";
import { StudioBrushGrainSourcePicker } from "./StudioBrushGrainSourcePicker";

import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";

vi.mock("./studio-brush-grain-tile-fields", async (importOriginal) => {
  const original = await importOriginal<typeof import("./studio-brush-grain-tile-fields")>();
  return {
    ...original,
    bakeStudioBrushPatternTileBytes: vi.fn(original.bakeStudioBrushPatternTileBytes),
    bakeStudioPaperMediaTileBytes: vi.fn(original.bakeStudioPaperMediaTileBytes),
  };
});

vi.mock("./studio-brush-grain-image-tile", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-brush-grain-image-tile")>(),
  readStudioBrushGrainImage: vi.fn(),
}));

afterEach(cleanup);

type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;

/** 작품에 저장된 파일을 가리키는 질감과, 예전 편집기가 파일 참조로 적어 둔 내장 질감. */
function fileSource(assetId: string) {
  return {
    kind: "r8-texture-v1",
    asset: {
      assetId,
      encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${"d".repeat(64)}`,
      byteLength: 64,
      mediaType: "image/png",
      width: 16,
      height: 16,
      channel: "luminance",
      encoding: "r8-unorm",
    },
  } as const;
}

const brushWith = (grain: StudioBrushGrainSettings) => updateStudioBrushDynamicsGrain(
  studioBrushDynamicsPresetSettings("ink-particle"),
  { amount: 0.6, source: null, texture: null, ...grain },
);

function Host({ grain, onSettingsChange }: { grain: StudioBrushGrainSettings; onSettingsChange: SettingsListener }) {
  const [settings, setSettings] = useState(() => brushWith(grain));
  return (
    <>
      <button type="button" onClick={() => setSettings((current) => updateStudioBrushDynamicsGrain(current, { contrast: 0.9 }))}>대비 바꾸기</button>
      <button type="button" onClick={() => setSettings((current) => updateStudioBrushDynamicsGrain(current, { amount: 0.7 }))}>진하기 70%</button>
      <button type="button" onClick={() => setSettings((current) => updateStudioBrushDynamicsGrain(current, { texture: { mode: "height", depth: 0.5 } }))}>높이로 섞기</button>
      <button type="button" onClick={() => setSettings(brushWith({ tile: { kind: "builtin", id: "pattern:halftone-dots" } }))}>다른 브러시</button>
      <StudioBrushGrainSourcePicker
        settings={settings}
        onSettingsChange={(next) => {
          onSettingsChange(next);
          setSettings(next);
        }}
      />
    </>
  );
}

function setup(grain: StudioBrushGrainSettings = {}) {
  const onSettingsChange = vi.fn<SettingsListener>();
  const { unmount } = render(<Host grain={grain} onSettingsChange={onSettingsChange} />);
  return { grainNow: () => onSettingsChange.mock.lastCall?.[0].grain, onSettingsChange, unmount };
}

const checked = () => screen.getAllByRole("radio", { checked: true }).map((radio) => radio.textContent);
const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

describe("질감 고르기", () => {
  it("절차적 노이즈와 내장 질감 열 가지를 보이고, 고르면 이름만 적는다", () => {
    const { grainNow } = setup();
    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "절차적 노이즈",
      ...STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => entry.label),
    ]);
    expect(checked()).toEqual(["절차적 노이즈"]);

    pick("패턴 · 캔버스 직조");
    expect(grainNow()).toMatchObject({ amount: 0.6, tile: { kind: "builtin", id: "pattern:canvas-weave" } });
    expect(grainNow()).not.toHaveProperty("source");
    expect(checked()).toEqual(["패턴 · 캔버스 직조"]);
    expect(screen.getByText("적용 중인 종이 결: 패턴 · 캔버스 직조")).toBeTruthy();

    pick("수채 황목");
    expect(grainNow()?.tile).toEqual({ kind: "builtin", id: "paper:watercolor-rough" });
    expect(checked()).toEqual(["수채 황목"]);

    pick("절차적 노이즈");
    expect(grainNow()).not.toHaveProperty("tile");
    expect(checked()).toEqual(["절차적 노이즈"]);
    expect(screen.queryByText(/적용 중인 종이 결/u)).toBeNull();
  });

  it("열고 고르는 동안 그림을 굽지 않는다", () => {
    setup();
    for (const { label } of STUDIO_BRUSH_GRAIN_SOURCES) pick(label);
    expect(bakeStudioPaperMediaTileBytes).not.toHaveBeenCalled();
    expect(bakeStudioBrushPatternTileBytes).not.toHaveBeenCalled();
  });

  it("예전에 저장한 브러시도 고른 질감이 눌려 보인다", () => {
    setup({ source: fileSource("studio-brush-pattern-v1.halftone-dots.256") });
    expect(checked()).toEqual(["패턴 · 망점 도트"]);
  });

  it("작품에 저장된 파일을 쓰는 브러시를 절차적 노이즈로 보이지 않고, 내장 질감을 고르면 파일 대신 그것을 쓴다", () => {
    const { grainNow } = setup({ source: fileSource("work.paper.scan") });
    expect(screen.queryAllByRole("radio", { checked: true })).toEqual([]);
    pick("켄트지");
    expect(grainNow()).toMatchObject({ tile: { kind: "builtin", id: "paper:kent" } });
    expect(grainNow()).not.toHaveProperty("source");
  });
});

describe("질감을 옮길 때의 진하기", () => {
  it("절차적 노이즈에서 옅게 쓰던 진하기는 그림이 보이는 만큼 올리고, 돌아오면 되돌린다", () => {
    const { grainNow } = setup({ amount: 0.18 });
    pick("켄트지");
    expect(grainNow()).toMatchObject({ amount: 0.5, tile: { id: "paper:kent" } });
    pick("신문지");
    expect(grainNow()?.amount).toBe(0.5);
    pick("절차적 노이즈");
    expect(grainNow()).toEqual(brushWith({ amount: 0.18 }).grain);
  });

  it("그림에서 진하기를 고쳤어도 노이즈로 돌아오면 노이즈의 진하기로 되돌린다", () => {
    const { grainNow } = setup({ amount: 0.18 });
    pick("켄트지");
    fireEvent.click(screen.getByRole("button", { name: "진하기 70%" }));
    pick("신문지");
    expect(grainNow()?.amount).toBe(0.7);
    pick("절차적 노이즈");
    expect(grainNow()?.amount).toBe(0.18);
  });

  it("꺼 두었던 노이즈는 그림을 보고 돌아와도 꺼져 있다", () => {
    const { grainNow } = setup({ amount: 0 });
    pick("켄트지");
    expect(grainNow()?.amount).toBe(0.5);
    pick("절차적 노이즈");
    expect(grainNow()).toEqual(brushWith({ amount: 0 }).grain);
  });

  it.each<[string, StudioBrushGrainSettings, Partial<StudioBrushGrainSettings>]>([
    ["이미 진한 노이즈", { amount: 0.8 }, { amount: 0.8 }],
    ["옅은 그림", { amount: 0.2, tile: { kind: "builtin", id: "pattern:halftone-dots" } }, { amount: 0.2 }],
    // 높이 계열의 진하기는 붓이 종이에 눌리는 깊이라, 얕아야 결이 보인다.
    ["높이로 섞는 노이즈", { amount: 0.2, texture: { mode: "height", depth: 0.2 } }, { amount: 0.2, texture: { mode: "height", depth: 0.2 } }],
  ])("%s에서 옮기면 진하기를 그대로 둔다", (_name, grain, expected) => {
    const { grainNow } = setup(grain);
    pick("켄트지");
    expect(grainNow()).toMatchObject({ ...expected, tile: { id: "paper:kent" } });
  });

  it("그림에서 높이로 섞게 바꿨으면 노이즈로 돌아와도 눌리는 깊이를 지킨다", () => {
    const { grainNow } = setup({ amount: 0 });
    pick("켄트지");
    fireEvent.click(screen.getByRole("button", { name: "높이로 섞기" }));
    pick("절차적 노이즈");
    expect(grainNow()).toMatchObject({ amount: 0.5, texture: { mode: "height", depth: 0.5 } });
  });

  it("그사이 다른 브러시로 바뀌었으면 앞 브러시의 진하기를 옮겨 오지 않는다", () => {
    const { grainNow } = setup({ amount: 0.18 });
    pick("켄트지");
    fireEvent.click(screen.getByRole("button", { name: "다른 브러시" }));
    pick("절차적 노이즈");
    expect(grainNow()?.amount).toBe(0.6);
  });
});

/** 가운데 절반과 바깥의 줄무늬 굵기가 다른 그림. 쓸 넓이를 줄이면 다른 타일이 된다. */
const stripes: StudioBrushGrainImage = {
  size: 192,
  luminance: Uint8Array.from({ length: 192 * 192 }, (_, index) => {
    const x = index % 192, y = Math.floor(index / 192), inside = Math.abs(x - 95.5) < 48 && Math.abs(y - 95.5) < 48;
    return (inside ? x % 12 < 6 : x % 24 < 12) ? 30 : 230;
  }),
};

describe("내 그림으로 질감 만들기", () => {
  const read = vi.mocked(readStudioBrushGrainImage);
  const file = new File([new Uint8Array(8)], "canvas.jpg", { type: "image/jpeg" });
  beforeEach(() => {
    read.mockReset();
  });

  /** 파일을 고르고, 읽기가 끝나는 순간을 시험이 정한다. */
  function chooseFile() {
    let finish: (image: StudioBrushGrainImage) => void = () => undefined, fail: (error: unknown) => void = () => undefined;
    read.mockReturnValueOnce(new Promise((resolve, reject) => { finish = resolve; fail = reject; }));
    fireEvent.change(screen.getByLabelText("질감으로 쓸 그림 고르기"), { target: { files: [file] } });
    return { finish: (image: StudioBrushGrainImage) => act(async () => finish(image)), fail: (error: unknown) => act(async () => fail(error)) };
  }

  it("고른 그림을 이어지는 타일로 적고, 이어 붙인 모습을 보인다", async () => {
    const { grainNow } = setup({ amount: 0 });
    const { finish } = chooseFile();
    expect(screen.getByRole("button", { name: "질감 만드는 중…" }).getAttribute("aria-busy")).toBe("true");
    await finish(stripes);
    expect(grainNow()).toMatchObject({ tile: { kind: "picture", width: 192, height: 192 } });
    expect(grainNow()).not.toHaveProperty("source");
    // 꺼져 있던 질감도 켜져야 고른 그림이 보인다.
    expect(grainNow()!.amount).toBeGreaterThan(0);
    expect(checked()).toEqual(["내 그림"]);
    expect(screen.getByText("적용 중인 종이 결: 내 그림")).toBeTruthy();
    expect(screen.getByRole("img", { name: "이어 붙인 질감 미리보기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "내 그림으로 질감 만들기" })).toBeTruthy();
  });

  it("고른 그림도 보이는 진하기로 적고, 넓이를 바꾸는 동안 고친 진하기를 지키며, 노이즈로 돌아오면 되돌린다", async () => {
    const { grainNow } = setup({ amount: 0.18 });
    await chooseFile().finish(stripes);
    expect(grainNow()?.amount).toBe(0.5);
    fireEvent.click(screen.getByRole("button", { name: "진하기 70%" }));
    fireEvent.change(screen.getByRole("slider", { name: "그림에서 쓸 넓이" }), { target: { value: "0.5" } });
    expect(grainNow()).toMatchObject({ amount: 0.7, tile: { kind: "picture" } });
    pick("절차적 노이즈");
    expect(grainNow()).toEqual(brushWith({ amount: 0.18 }).grain);
  });

  it("그림에서 쓸 넓이를 바꾸면 같은 그림에서 다시 만든다", async () => {
    const { grainNow } = setup();
    await chooseFile().finish(stripes);
    const whole = grainNow()?.tile;
    fireEvent.change(screen.getByRole("slider", { name: "그림에서 쓸 넓이" }), { target: { value: "0.5" } });
    expect(grainNow()?.tile).toMatchObject({ kind: "picture", width: 96, height: 96 });
    expect(grainNow()?.tile).not.toEqual(whole);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("쓸 넓이에 무늬가 없으면 알리고, 만들어 둔 질감을 그대로 둔다", async () => {
    const { grainNow } = setup();
    // 가운데만 빈 그림.
    await chooseFile().finish({ ...stripes, luminance: stripes.luminance.map((value, index) => {
      const x = index % 192, y = Math.floor(index / 192);
      return Math.abs(x - 95.5) < 48 && Math.abs(y - 95.5) < 48 ? 200 : value;
    }) });
    const whole = grainNow()?.tile;
    const coverage = () => screen.getByRole<HTMLInputElement>("slider", { name: "그림에서 쓸 넓이" });
    fireEvent.change(coverage(), { target: { value: "0.4" } });
    expect(screen.getByRole("alert").textContent).toContain("무늬가 거의 없어요");
    expect(coverage().value).toBe("0.4");
    expect(grainNow()?.tile).toEqual(whole);
    fireEvent.change(coverage(), { target: { value: "0.8" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(grainNow()?.tile).not.toEqual(whole);
  });

  it("작은 무늬 한 장은 통째로 쓰므로 쓸 넓이를 묻지 않는다", async () => {
    setup();
    await chooseFile().finish({ size: 48, luminance: Uint8Array.from({ length: 48 * 48 }, (_, index) => (index % 12 < 6 ? 30 : 230)) });
    expect(checked()).toEqual(["내 그림"]);
    expect(screen.queryByRole("slider", { name: "그림에서 쓸 넓이" })).toBeNull();
  });

  it.each<[string, StudioBrushGrainSettings, string]>([
    ["곱하기", {}, "밝은 곳에 색이 더 묻어요."],
    ["뒤집은 곱하기", { texture: { mode: "multiply", depth: 0.6, invert: true } }, "어두운 곳에 색이 더 묻어요."],
    ["빼기", { texture: { mode: "subtract", depth: 0.6 } }, "어두운 곳에 색이 더 묻어요."],
    ["높이", { texture: { mode: "height", depth: 0.2 } }, "어두운 곳에 색이 더 묻어요."],
    ["뒤집은 선형 높이", { texture: { mode: "linear-height", depth: 0.2, invert: true } }, "밝은 곳에 색이 더 묻어요."],
  ])("%s에서 색이 어디에 묻는지 알려 준다", async (_name, grain, message) => {
    setup(grain);
    await chooseFile().finish(stripes);
    expect(screen.getByText(message)).toBeTruthy();
  });

  it("다른 질감을 골랐다가 내 그림으로 돌아올 수 있다", async () => {
    const { grainNow } = setup();
    await chooseFile().finish(stripes);
    const own = grainNow()?.tile;
    pick("켄트지");
    expect(checked()).toEqual(["켄트지"]);
    pick("내 그림");
    expect(grainNow()?.tile).toEqual(own);
    expect(checked()).toEqual(["내 그림"]);
  });

  it("읽는 동안 고친 다른 값은 되돌리지 않는다", async () => {
    const { grainNow } = setup();
    const { finish } = chooseFile();
    fireEvent.click(screen.getByRole("button", { name: "대비 바꾸기" }));
    await finish(stripes);
    expect(grainNow()).toMatchObject({ contrast: 0.9, tile: { kind: "picture" } });
  });

  it("읽는 동안 다른 질감을 고르면 늦게 온 그림으로 바꾸지 않는다", async () => {
    const { grainNow } = setup();
    const { finish } = chooseFile();
    pick("켄트지");
    await finish(stripes);
    expect(grainNow()?.tile).toEqual({ kind: "builtin", id: "paper:kent" });
    expect(checked()).toEqual(["켄트지"]);
    expect(screen.getByRole("button", { name: "내 그림으로 질감 만들기" }).getAttribute("aria-busy")).toBe("false");
  });

  it("연달아 고르면 나중에 고른 그림을 쓴다", async () => {
    const { grainNow } = setup();
    const first = chooseFile(), second = chooseFile();
    await second.finish(stripes);
    const chosen = grainNow()?.tile;
    await first.finish({ size: 48, luminance: Uint8Array.from({ length: 48 * 48 }, (_, index) => (index % 12 < 6 ? 30 : 230)) });
    expect(grainNow()?.tile).toEqual(chosen);
  });

  it("읽는 동안 편집기를 닫으면 브러시를 바꾸지 않는다", async () => {
    const { onSettingsChange, unmount } = setup();
    const { finish } = chooseFile();
    unmount();
    await finish(stripes);
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("만들지 못하면 까닭을 알리고 쓰던 질감을 그대로 둔다", async () => {
    const { grainNow } = setup({ tile: { kind: "builtin", id: "paper:kent" } });
    await chooseFile().fail(new StudioBrushGrainImageError("type"));
    expect(screen.getByRole("alert").textContent).toContain("PNG, JPG, WebP");
    expect(checked()).toEqual(["켄트지"]);
    await chooseFile().finish({ size: 96, luminance: new Uint8Array(96 * 96).fill(200) });
    expect(screen.getByRole("alert").textContent).toContain("무늬가 거의 없어요");
    expect(grainNow()).toBeUndefined();
    await chooseFile().finish(stripes);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("저장해 둔 브러시의 그림도 눌려 보이고, 원본이 없으면 쓸 넓이는 묻지 않는다", () => {
    setup({ tile: encodeStudioBrushGrainPicture(16, 16, Uint8Array.from({ length: 256 }, (_, index) => (index % 2 ? 255 : 0))) });
    expect(checked()).toEqual(["내 그림"]);
    expect(screen.getByRole("img", { name: "이어 붙인 질감 미리보기" })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "그림에서 쓸 넓이" })).toBeNull();
  });
});
