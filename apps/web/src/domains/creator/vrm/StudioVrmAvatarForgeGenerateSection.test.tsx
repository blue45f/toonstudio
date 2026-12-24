// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import {
  createStudioVrmGenerateExportMetaDraft,
  STUDIO_VRM_THUMBNAIL_MAX_BYTES,
  STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
  studioVrmExportProfileFromDraft,
  type StudioVrmExportProfile,
} from "./studio-vrm-generate-export-meta";
import { addStudioVrmCustomExpression } from "./studio-vrm-generate-expressions";
import { STUDIO_VRM_HAIR_SWAY_MAX_CHAINS, STUDIO_VRM_HAIR_SWAY_PRESETS } from "./studio-vrm-generate-hair-sway";
import { STUDIO_VRM_GENERATE_GENERATOR } from "./studio-vrm-generate-recipe";
import { renderStudioVrmGenerateThumbnail } from "./studio-vrm-generate-render-thumbnail";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { createStudioVrmProportions } from "./studio-vrm-proportion-core";
import { extractEmbeddedVrmThumbnailBytes } from "./vrm-library";
import { StudioVrmAvatarForgeGenerateSection } from "./StudioVrmAvatarForgeGenerateSection";

import type { StudioVrmExportProfileStore } from "./studio-vrm-export-profile-store";

// 3D 썸네일은 WebGL 이 있을 때만 렌더 모듈을 불러온다. jsdom 에는 WebGL 이 없으므로 렌더러만 바꿔 끼운다.
vi.mock("./studio-vrm-generate-render-thumbnail", () => ({ renderStudioVrmGenerateThumbnail: vi.fn() }));

afterEach(cleanup);

function authoringOf(state: AvatarForgeState | undefined) {
  return state ? readAvatarForgeVrmAuthoring(state) : undefined;
}

function memoryProfileStore(initial: StudioVrmExportProfile | null = null) {
  let stored = initial;
  const store: StudioVrmExportProfileStore = {
    load: vi.fn(async () => stored),
    save: vi.fn(async (profile: StudioVrmExportProfile) => {
      stored = profile;
      return true;
    }),
    clear: vi.fn(async () => {
      stored = null;
      return true;
    }),
  };
  return store;
}

function renderSection(options: {
  readonly state?: AvatarForgeState;
  readonly store?: StudioVrmExportProfileStore;
  readonly sessionKey?: string;
} = {}) {
  const changes: AvatarForgeState[] = [];
  const onGeneratedFile = vi.fn<(file: File) => void>();
  const store = options.store ?? memoryProfileStore();
  function Harness({ sessionKey }: { readonly sessionKey?: string }) {
    const [state, setState] = useState(options.state ?? createAvatarForgeState("pop-twin"));
    return (
      <StudioVrmAvatarForgeGenerateSection
        state={state}
        sessionKey={sessionKey}
        allowDefaultPreset
        exportProfileStore={store}
        onChange={(next) => {
          changes.push(next);
          setState(next);
        }}
        onGeneratedFile={onGeneratedFile}
      />
    );
  }
  const view = render(<Harness sessionKey={options.sessionKey} />);
  return {
    changes,
    onGeneratedFile,
    store,
    switchSession: (sessionKey: string) => view.rerender(<Harness sessionKey={sessionKey} />),
  };
}

async function readMeta(file: File): Promise<Record<string, unknown>> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
    extensions: { VRMC_vrm: { meta: Record<string, unknown> } };
  };
  return json.extensions.VRMC_vrm.meta;
}

describe("StudioVrmAvatarForgeGenerateSection expression editing", () => {
  it("adds a custom expression from a template and tunes it with part sliders", () => {
    const { changes } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /표정 편집/u }));
    const region = screen.getByRole("region", { name: "표정 편집" });
    expect(within(region).getAllByRole("img")).toHaveLength(2);

    fireEvent.click(within(region).getByRole("button", { name: /윙크 커스텀 표정 추가/u }));
    expect(authoringOf(changes.at(-1))?.expressions?.custom?.map((entry) => entry.name)).toEqual(["wink"]);
    expect(within(region).getByRole("button", { name: "윙크" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(within(region).getByRole("slider", { name: "윙크 입꼬리" }), { target: { value: "0.9" } });
    expect(authoringOf(changes.at(-1))?.expressions?.custom?.[0]?.delta.mouthCurve).toBe(0.9);
    expect(screen.getByRole("button", { name: /표정 편집/u }).textContent).toContain("편집 1개");
  });

  it("edits a preset expression and offers only mouth sliders for lip-sync shapes", () => {
    const { changes } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /표정 편집/u }));
    const region = screen.getByRole("region", { name: "표정 편집" });
    fireEvent.change(within(region).getByRole("slider", { name: "행복 눈썹 높이" }), { target: { value: "0.5" } });
    expect(authoringOf(changes.at(-1))?.expressions?.presets?.happy).toEqual({ browRaise: 0.5 });

    fireEvent.click(within(region).getByRole("button", { name: "입모양 A" }));
    expect(within(region).queryByRole("slider", { name: "입모양 A 눈썹 높이" })).toBeNull();
    expect(within(region).getByRole("slider", { name: "입모양 A 입 벌림" })).toBeTruthy();
  });

  it("renames a custom expression to the key other apps will show, refusing preset names", () => {
    const { changes } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /표정 편집/u }));
    const region = screen.getByRole("region", { name: "표정 편집" });
    fireEvent.click(within(region).getByRole("button", { name: /윙크 커스텀 표정 추가/u }));

    const field = within(region).getByRole("textbox", { name: "윙크 이름" });
    fireEvent.change(field, { target: { value: "Happy" } });
    fireEvent.click(within(region).getByRole("button", { name: "이름 바꾸기" }));
    // 프리셋 이름은 바꾸지 않고 이유를 입력란에 붙여 알린다.
    expect(authoringOf(changes.at(-1))?.expressions?.custom?.map((entry) => entry.name)).toEqual(["wink"]);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(within(region).getByText("Happy은(는) VRM 기본 표정 이름이라 쓸 수 없어요.")).toBeTruthy();

    fireEvent.change(field, { target: { value: " 장난 윙크 " } });
    fireEvent.submit(field.closest("form")!);
    expect(authoringOf(changes.at(-1))?.expressions?.custom).toEqual([
      expect.objectContaining({ name: "장난 윙크", template: "wink" }),
    ]);
    // 칩·슬라이더 라벨이 새 이름을 따라가고, 선택도 그대로 남는다.
    expect(within(region).getByRole("button", { name: "장난 윙크" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(region).getByRole("slider", { name: "장난 윙크 입꼬리" })).toBeTruthy();
    expect(within(region).getByRole("textbox", { name: "장난 윙크 이름" })).toHaveProperty("value", "장난 윙크");
  });
});

describe("StudioVrmAvatarForgeGenerateSection hair sway", () => {
  it("applies a sway preset to the generate-only authoring state", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("hime-noble") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.click(screen.getByRole("button", { name: /거의 고정/u }));
    const still = STUDIO_VRM_HAIR_SWAY_PRESETS.find((preset) => preset.id === "still");
    expect(authoringOf(changes.at(-1))?.hairSway?.global).toEqual(still?.params);
    expect(screen.getByRole("button", { name: "앞머리" })).toBeTruthy();
  });

  it("widens the collision radius and keeps it when a sway preset is picked", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("hime-noble") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.change(screen.getByRole("slider", { name: "전체 충돌 반경" }), { target: { value: "1.5" } });
    expect(authoringOf(changes.at(-1))?.hairSway?.global).toEqual({ hitRadius: 1.5 });
    // 프리셋 판정은 움직임만 보므로 요약에 충돌 반경을 따로 적는다.
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).toContain("충돌 반경 1.50×");

    const presets = screen.getByRole("group", { name: "흔들림 프리셋" });
    fireEvent.click(within(presets).getByRole("button", { name: /찰랑찰랑/u }));
    const bouncy = STUDIO_VRM_HAIR_SWAY_PRESETS.find((preset) => preset.id === "bouncy");
    expect(authoringOf(changes.at(-1))?.hairSway?.global).toEqual({ ...bouncy?.params, hitRadius: 1.5 });
    expect(within(presets).getByRole("button", { name: /찰랑찰랑/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).toContain("찰랑찰랑 · 충돌 반경 1.50×");
  });

  it("tunes a single strand from the per-strand chips of a group", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("hime-noble") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.click(screen.getByRole("button", { name: "앞머리" }));
    const strands = screen.getByRole("group", { name: "앞머리 가닥별 조율" });
    fireEvent.click(within(strands).getByRole("button", { name: "앞머리 1번 가닥" }));
    fireEvent.change(screen.getByRole("slider", { name: "앞머리 1번 가닥 단단함" }), { target: { value: "2" } });

    const hairSway = authoringOf(changes.at(-1))?.hairSway;
    expect(hairSway?.groups).toBeUndefined();
    // 1번 칩은 화면 왼쪽 끝 가닥이다.
    expect(hairSway?.chains).toEqual({ "bang-blunt-0": { stiffness: 2 } });
    expect(within(strands).getByRole("button", { name: "앞머리 1번 가닥 (조정됨)" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).toContain("묶음·가닥 1곳");
  });

  it("points to strand numbers only for groups that show them", () => {
    // 포니테일(action-pony)의 묶음은 가닥이 하나라 번호 줄이 없다. 안내도 없는 번호를 가리키지 않아야 한다.
    renderSection({ state: createAvatarForgeState("action-pony") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.click(screen.getByRole("button", { name: "묶음·땋은 머리" }));
    expect(screen.queryByRole("group", { name: "묶음·땋은 머리 가닥별 조율" })).toBeNull();
    expect(screen.queryByText(/가닥 번호를 고르면/u)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "앞머리" }));
    expect(screen.getByRole("group", { name: "앞머리 가닥별 조율" })).toBeTruthy();
    expect(screen.getByText(/가닥 번호를 고르면/u)).toBeTruthy();
  });

  it("ignores strand tweaks the current hair does not have, so a new tweak still sticks", () => {
    // 이전 헤어들에서 쌓인 가닥 조정이 상한까지 차 있고, 지금 헤어(히메컷)에는 그 가닥들이 없다.
    const stale = Object.fromEntries(
      Array.from({ length: STUDIO_VRM_HAIR_SWAY_MAX_CHAINS }, (_unused, index) => [`aa-${index}`, { gravity: 2 }]),
    );
    const { changes } = renderSection({
      state: withAvatarForgeVrmAuthoring(createAvatarForgeState("hime-noble"), { hairSway: { chains: stale } }),
    });
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).not.toContain("묶음·가닥");

    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.click(screen.getByRole("button", { name: "앞머리" }));
    const strands = screen.getByRole("group", { name: "앞머리 가닥별 조율" });
    fireEvent.click(within(strands).getByRole("button", { name: "앞머리 1번 가닥" }));
    fireEvent.change(screen.getByRole("slider", { name: "앞머리 1번 가닥 단단함" }), { target: { value: "2" } });

    // 쌓인 조정에 밀려 버려지지 않고, 지금 헤어에 없는 가닥의 조정은 함께 걷힌다.
    expect(Object.values(authoringOf(changes.at(-1))?.hairSway?.chains ?? {})).toEqual([{ stiffness: 2 }]);
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).toContain("묶음·가닥 1곳");
  });

  it("sets a bone count per scope and drops it once it matches what the scope inherits", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("hime-noble") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    const global = screen.getByRole("slider", { name: "전체 본 수" });
    expect((global as HTMLInputElement).value).toBe("3");
    fireEvent.change(global, { target: { value: "5" } });
    expect(authoringOf(changes.at(-1))?.hairSway).toEqual({ global: { bones: 5 } });
    // 프리셋 판정은 움직임만 보므로 요약에 본 수를 따로 적는다.
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).toContain("자동 · 본 5개");

    // 묶음은 전체 값을 물려받고, 다르게 정한 값만 남긴다.
    fireEvent.click(screen.getByRole("button", { name: "앞머리" }));
    const bangs = screen.getByRole("slider", { name: "앞머리 본 수" });
    expect((bangs as HTMLInputElement).value).toBe("5");
    fireEvent.change(bangs, { target: { value: "3" } });
    expect(authoringOf(changes.at(-1))?.hairSway?.groups).toEqual({ bang: { bones: 3 } });
    fireEvent.change(screen.getByRole("slider", { name: "앞머리 본 수" }), { target: { value: "5" } });
    expect(authoringOf(changes.at(-1))?.hairSway?.groups).toBeUndefined();

    // 범위를 자동으로 되돌리면 본 수도 지운다.
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    fireEvent.click(screen.getByRole("button", { name: /전체 자동으로/u }));
    expect(authoringOf(changes.at(-1))?.hairSway).toBeUndefined();
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).not.toContain("본 ");
  });

  it("explains braids instead of offering a bone count they cannot take", () => {
    // braid-scholar 의 묶음·땋은 머리 묶음에는 땋은 머리 하나뿐이다. 구슬 하나에 본 하나라 본 수를 받지 않는다.
    renderSection({ state: createAvatarForgeState("braid-scholar") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    expect(screen.getByRole("slider", { name: "전체 본 수" })).toBeTruthy();
    expect(screen.getByText(/땋은 머리는 구슬 수를 그대로 써요/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "묶음·땋은 머리" }));
    expect(screen.queryByRole("slider", { name: "묶음·땋은 머리 본 수" })).toBeNull();
    expect(screen.getByRole("note").textContent).toContain("땋은 머리는 구슬 하나에 본이 하나라");
  });

  it("does not show a braid-only group as adjusted for a bone count braids cannot take", () => {
    // 묶은 머리에서 묶음 본 수를 정한 뒤 땋은 머리(braid-scholar)로 바꾼 상태다. 그 값은 효과도 표시도 없다.
    renderSection({
      state: withAvatarForgeVrmAuthoring(createAvatarForgeState("braid-scholar"), { hairSway: { groups: { tail: { bones: 6 } } } }),
    });
    expect(screen.getByRole("button", { name: /헤어 흔들림/u }).textContent).not.toContain("묶음·가닥");
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    fireEvent.click(screen.getByRole("button", { name: "묶음·땋은 머리" }));
    expect(screen.getByRole("button", { name: /묶음·땋은 머리 자동으로/u }).hasAttribute("disabled")).toBe(true);
  });

  it("offers only the hair groups that actually sway in the generated VRM", () => {
    // 정수리 번은 스프링 체인이 없다. 묶음 탭을 주면 배율을 바꿔도 아무것도 달라지지 않는다.
    renderSection({ state: createAvatarForgeState("elegant-bun") });
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/u }));
    const scopes = screen.getByRole("group", { name: "흔들림 조율 범위" });
    expect(within(scopes).getAllByRole("button").map((button) => button.textContent)).toEqual(["전체", "앞머리", "옆머리"]);
  });
});

describe("StudioVrmAvatarForgeGenerateSection avatar info", () => {
  it("keeps the legacy default meta until the author fills the form", async () => {
    const { onGeneratedFile, store } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));
    await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
    const file = onGeneratedFile.mock.calls[0][0];
    expect(file.name).toBe("팝 트윈.vrm");
    expect((await readMeta(file)).authors).toEqual([STUDIO_VRM_GENERATE_GENERATOR]);
    expect(store.save).not.toHaveBeenCalled();
  });

  it("writes the same character name in the file as on the file, in the language shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    for (const [lang, button] of [["ko", "VRM 생성"], ["en", "Create VRM"]] as const) {
      setTestLanguage(lang);
      const { onGeneratedFile } = renderSection();
      fireEvent.click(screen.getByRole("button", { name: button }));
      await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
      const file = onGeneratedFile.mock.calls[0][0];
      const name = file.name.replace(/\.vrm$/u, "");
      expect(/[가-힣]/u.test(name), name).toBe(lang === "ko");
      expect((await readMeta(file)).name).toBe(name);
      cleanup();
    }
    setTestLanguage("ko");
    vi.unstubAllGlobals();
  });

  it("embeds the author's info, names the file after the avatar and remembers the profile", async () => {
    const { onGeneratedFile, store } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.change(screen.getByLabelText(/아바타 이름/u), { target: { value: "하늘 시노" } });
    fireEvent.change(screen.getByLabelText(/제작자\(쉼표로 여러 명\)/u), { target: { value: "하늘 작가, 바다" } });
    fireEvent.click(screen.getByRole("button", { name: /자유 이용/u }));
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));

    await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
    const file = onGeneratedFile.mock.calls[0][0];
    expect(file.name).toBe("하늘 시노.vrm");
    expect(await readMeta(file)).toMatchObject({
      name: "하늘 시노",
      authors: ["하늘 작가", "바다"],
      avatarPermission: "everyone",
      commercialUsage: "corporation",
      allowRedistribution: true,
    });
    await waitFor(() => expect(store.save).toHaveBeenCalledOnce());
    expect(vi.mocked(store.save).mock.calls[0][0]).toMatchObject({ authors: "하늘 작가, 바다", avatarPermission: "everyone" });
    expect(screen.getByRole("status").textContent).toContain("하늘 시노");
  });

  it("starts a new character's name and version on a new sculpt session but keeps the author", () => {
    const { switchSession } = renderSection({ sessionKey: "model-a" });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.change(screen.getByLabelText(/아바타 이름/u), { target: { value: "하늘 시노" } });
    fireEvent.change(screen.getByLabelText(/제작자\(쉼표로 여러 명\)/u), { target: { value: "하늘 작가" } });
    fireEvent.change(screen.getByLabelText(/버전/u), { target: { value: "1.2" } });

    switchSession("model-b");
    expect((screen.getByLabelText(/아바타 이름/u) as HTMLInputElement).value).toBe("팝 트윈");
    expect((screen.getByLabelText(/버전/u) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/제작자\(쉼표로 여러 명\)/u) as HTMLInputElement).value).toBe("하늘 작가");
  });

  it("does not export silently without a thumbnail when 'my image' has no image", async () => {
    const { onGeneratedFile } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.click(screen.getByRole("button", { name: "내 이미지" }));
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));
    expect(await screen.findByText(/썸네일로 쓸 이미지를 아직 고르지 않았어요/u)).toBeTruthy();
    expect(onGeneratedFile).not.toHaveBeenCalled();
  });

  it("refuses an oversized thumbnail before reading it into memory", async () => {
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.click(screen.getByRole("button", { name: "내 이미지" }));
    const file = new File([new Uint8Array(8)], "huge.png", { type: "image/png" });
    Object.defineProperty(file, "size", { value: STUDIO_VRM_THUMBNAIL_MAX_BYTES + 1 });
    const read = vi.spyOn(file, "arrayBuffer");
    const input = document.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("expected the thumbnail file input");
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON)).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });

  it("blocks generation and points at the field when a required value is missing", async () => {
    const { onGeneratedFile } = renderSection();
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    const authors = screen.getByLabelText(/제작자\(쉼표로 여러 명\)/u);
    fireEvent.change(authors, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));

    await waitFor(() => expect(document.querySelector("[data-studio-vrm-generate-meta-invalid]")).toBeTruthy());
    expect(screen.getByLabelText(/제작자\(쉼표로 여러 명\)/u).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("제작자를 한 명 이상 적어 주세요.")).toBeTruthy();
    expect(onGeneratedFile).not.toHaveBeenCalled();
  });

  it("uses the remembered profile automatically on the next character", async () => {
    const profile = studioVrmExportProfileFromDraft({
      ...createStudioVrmGenerateExportMetaDraft({ avatarName: "이전 캐릭터" }),
      authors: "하늘 작가",
    });
    const { onGeneratedFile } = renderSection({ store: memoryProfileStore(profile) });
    await waitFor(() => expect(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }).textContent).toContain("팝 트윈"));
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));
    await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
    expect((await readMeta(onGeneratedFile.mock.calls[0][0])).authors).toEqual(["하늘 작가"]);
  });

  it("stops remembering once the author clears the stored profile", async () => {
    const profile = studioVrmExportProfileFromDraft({
      ...createStudioVrmGenerateExportMetaDraft({ avatarName: "이전 캐릭터" }),
      authors: "하늘 작가",
    });
    const store = memoryProfileStore(profile);
    const { onGeneratedFile } = renderSection({ store });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.click(await screen.findByRole("button", { name: "기억한 제작자 정보 지우기" }));
    await waitFor(() => expect(store.clear).toHaveBeenCalledOnce());
    expect((screen.getByRole("checkbox", { name: /이 기기에 기억/u }) as HTMLInputElement).checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));
    await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
    // 이번 VRM 에는 입력한 정보가 들어가지만 이 기기에는 다시 저장하지 않는다.
    expect((await readMeta(onGeneratedFile.mock.calls[0][0])).authors).toEqual(["하늘 작가"]);
    expect(store.save).not.toHaveBeenCalled();
  });
});

describe("StudioVrmAvatarForgeGenerateSection outfit", () => {
  const outfitButton = () => screen.getByRole("button", { name: /의상 · 하의/u });

  it("switches between the fitted bottoms and a skirt and tunes the skirt", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("natural-short") });
    expect(outfitButton().textContent).toContain("기본 하의");
    fireEvent.click(outfitButton());
    const group = screen.getByRole("radiogroup", { name: "하의 종류" });
    const [fitted, skirt] = within(group).getAllByRole("radio");
    expect(fitted!.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("slider", { name: "치마 길이" })).toBeNull();

    fireEvent.click(skirt!);
    expect(authoringOf(changes.at(-1))?.outfit).toEqual({ bottoms: { style: "skirt" } });
    expect(outfitButton().textContent).toContain("치마 · 길이 30%");
    expect(screen.getByText(/ · 치마/u)).toBeTruthy();

    fireEvent.change(screen.getByRole("slider", { name: "치마 길이" }), { target: { value: "0.8" } });
    fireEvent.change(screen.getByRole("slider", { name: "퍼짐" }), { target: { value: "0.4" } });
    expect(authoringOf(changes.at(-1))?.outfit).toEqual({ bottoms: { style: "skirt", length: 0.8, flare: 0.4 } });
    expect(outfitButton().textContent).toContain("치마 · 길이 80% · 퍼짐 40%");

    // 기본 하의로 돌아가면 키를 지워 치마 이전 조형과 같아진다.
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "하의 종류" })).getAllByRole("radio")[0]!);
    expect(changes.at(-1)?.authoring).toBeUndefined();
    expect(outfitButton().textContent).toContain("기본 하의");
  });

  it("moves through the bottoms choices with the arrow keys and keeps one tab stop", () => {
    const { changes } = renderSection({ state: createAvatarForgeState("natural-short") });
    fireEvent.click(outfitButton());
    const radios = () => within(screen.getByRole("radiogroup", { name: "하의 종류" })).getAllByRole("radio");
    expect(radios().map((radio) => radio.tabIndex)).toEqual([0, -1]);
    radios()[0]!.focus();
    fireEvent.keyDown(radios()[0]!, { key: "ArrowRight" });
    expect(authoringOf(changes.at(-1))?.outfit).toEqual({ bottoms: { style: "skirt" } });
    expect(document.activeElement).toBe(radios()[1]);
    expect(radios().map((radio) => radio.tabIndex)).toEqual([-1, 0]);
    fireEvent.keyDown(radios()[1]!, { key: "ArrowRight" });
    expect(changes.at(-1)?.authoring).toBeUndefined();
    expect(document.activeElement).toBe(radios()[0]);
    fireEvent.keyDown(radios()[0]!, { key: "End" });
    expect(authoringOf(changes.at(-1))?.outfit).toEqual({ bottoms: { style: "skirt" } });
  });

  it("locks the skirt length on short-legged bodies and says why", () => {
    const base = createAvatarForgeState("natural-short");
    const chibi = withAvatarForgeVrmAuthoring(
      sanitizeAvatarForgeState({ ...base, proportions: createStudioVrmProportions("sd-chibi-3") }),
      { outfit: { bottoms: { style: "skirt" } } },
    );
    renderSection({ state: chibi });
    expect(outfitButton().textContent).toContain("치마 · 길이 고정");
    fireEvent.click(outfitButton());
    expect((screen.getByRole("slider", { name: "치마 길이" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "퍼짐" }) as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole("note").textContent).toContain("치마 길이를 바꿀 수 없어요");
  });

  it("disables every outfit control while the section is disabled", () => {
    render(
      <StudioVrmAvatarForgeGenerateSection
        state={withAvatarForgeVrmAuthoring(createAvatarForgeState("natural-short"), { outfit: { bottoms: { style: "skirt" } } })}
        allowDefaultPreset
        disabled
        exportProfileStore={memoryProfileStore()}
        onChange={vi.fn()}
      />,
    );
    fireEvent.click(outfitButton());
    for (const radio of within(screen.getByRole("radiogroup", { name: "하의 종류" })).getAllByRole("radio")) {
      expect((radio as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole("slider", { name: "치마 길이" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "퍼짐" }) as HTMLInputElement).disabled).toBe(true);
  });
});

describe("StudioVrmAvatarForgeGenerateSection 3D thumbnail", () => {
  const webgl = globalThis as { WebGL2RenderingContext?: unknown };

  afterEach(() => {
    delete webgl.WebGL2RenderingContext;
    vi.mocked(renderStudioVrmGenerateThumbnail).mockReset();
  });

  async function generatedThumbnail(onGeneratedFile: ReturnType<typeof renderSection>["onGeneratedFile"]) {
    fireEvent.click(screen.getByRole("button", { name: "VRM 생성" }));
    await waitFor(() => expect(onGeneratedFile).toHaveBeenCalledOnce());
    const file = onGeneratedFile.mock.calls[0]![0];
    return extractEmbeddedVrmThumbnailBytes(new Uint8Array(await file.arrayBuffer()));
  }

  it("embeds a 3D shot of the character it is about to generate as the automatic thumbnail", async () => {
    webgl.WebGL2RenderingContext = class {};
    const shot = {
      mimeType: "image/png" as const,
      bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]),
      width: 1024,
      height: 1024,
    };
    let sourceBytes = 0;
    vi.mocked(renderStudioVrmGenerateThumbnail).mockImplementation(async (source) => {
      sourceBytes = source().byteLength;
      return shot;
    });
    const { onGeneratedFile } = renderSection({ state: createAvatarForgeState("natural-short") });
    expect(await generatedThumbnail(onGeneratedFile)).toEqual({ mimeType: "image/png", bytes: shot.bytes });
    expect(renderStudioVrmGenerateThumbnail).toHaveBeenCalledOnce();
    // 렌더러는 지금 생성할 캐릭터의 VRM 을 받는다.
    expect(sourceBytes).toBeGreaterThan(100_000);
  });

  it("falls back to the shaping preview when the 3D shot fails, and never loads the renderer without WebGL", async () => {
    webgl.WebGL2RenderingContext = class {};
    vi.mocked(renderStudioVrmGenerateThumbnail).mockResolvedValue(null);
    const first = renderSection({ state: createAvatarForgeState("natural-short") });
    // jsdom 에서는 미리보기 그림도 그릴 수 없어 썸네일 없이 만든다 — 생성은 막히지 않는다.
    expect(await generatedThumbnail(first.onGeneratedFile)).toBeNull();
    expect(renderStudioVrmGenerateThumbnail).toHaveBeenCalledOnce();
    cleanup();

    delete webgl.WebGL2RenderingContext;
    vi.mocked(renderStudioVrmGenerateThumbnail).mockClear();
    const second = renderSection({ state: createAvatarForgeState("natural-short") });
    expect(await generatedThumbnail(second.onGeneratedFile)).toBeNull();
    expect(renderStudioVrmGenerateThumbnail).not.toHaveBeenCalled();
  });

  it("shoots with the chosen expression, shows the preview, and reuses it for the VRM", async () => {
    webgl.WebGL2RenderingContext = class {};
    const shot = {
      mimeType: "image/png" as const,
      bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3, 3]),
      width: 1024,
      height: 1024,
    };
    vi.mocked(renderStudioVrmGenerateThumbnail).mockResolvedValue(shot);
    const { onGeneratedFile } = renderSection({ state: createAvatarForgeState("natural-short") });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    const expressions = screen.getByRole("group", { name: "썸네일 표정" });
    expect(within(expressions).getByRole("button", { name: "기본" }).getAttribute("aria-pressed")).toBe("true");
    // 입모양 표정은 썸네일 표정 목록에 없다.
    expect(within(expressions).queryByRole("button", { name: /입모양/u })).toBeNull();
    fireEvent.click(within(expressions).getByRole("button", { name: "행복" }));
    fireEvent.click(screen.getByRole("button", { name: "미리 찍어 보기" }));
    const preview = await screen.findByRole("img", { name: "3D 썸네일 미리보기" });
    expect(preview.getAttribute("src")).toMatch(/^data:image\/png;base64,/u);
    expect(vi.mocked(renderStudioVrmGenerateThumbnail).mock.calls[0]?.[1]).toEqual({ expression: "happy" });

    // 조형·표정이 그대로면 미리 찍은 사진을 다시 찍지 않고 넣는다.
    expect(await generatedThumbnail(onGeneratedFile)).toEqual({ mimeType: "image/png", bytes: shot.bytes });
    expect(renderStudioVrmGenerateThumbnail).toHaveBeenCalledOnce();
  });

  it("reshoots when the expression changes after a preview and lists edited custom expressions", async () => {
    webgl.WebGL2RenderingContext = class {};
    vi.mocked(renderStudioVrmGenerateThumbnail).mockResolvedValue({
      mimeType: "image/png",
      bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5]),
      width: 1024,
      height: 1024,
    });
    const { authoring } = addStudioVrmCustomExpression(undefined, "wink");
    const customName = authoring?.custom?.[0]?.name;
    expect(customName).toBeTruthy();
    const edited = withAvatarForgeVrmAuthoring(createAvatarForgeState("natural-short"), { expressions: authoring });
    const { onGeneratedFile } = renderSection({ state: edited });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    const expressions = screen.getByRole("group", { name: "썸네일 표정" });
    fireEvent.click(screen.getByRole("button", { name: "미리 찍어 보기" }));
    await screen.findByRole("img", { name: "3D 썸네일 미리보기" });
    expect(vi.mocked(renderStudioVrmGenerateThumbnail).mock.calls[0]?.[1]).toEqual({});
    const custom = within(expressions).getAllByRole("button").slice(6);
    expect(custom).toHaveLength(1);
    fireEvent.click(custom[0]!);
    // 표정을 바꾸면 미리 찍은 사진은 더 이상 지금 상태가 아니라 숨기고, 만들 때 새로 찍는다.
    expect(screen.queryByRole("img", { name: "3D 썸네일 미리보기" })).toBeNull();
    await generatedThumbnail(onGeneratedFile);
    expect(renderStudioVrmGenerateThumbnail).toHaveBeenCalledTimes(2);
    expect(vi.mocked(renderStudioVrmGenerateThumbnail).mock.calls[1]?.[1]).toEqual({ expression: customName });
  });

  it("says when the preview shot fails and when the device cannot shoot at all", async () => {
    webgl.WebGL2RenderingContext = class {};
    vi.mocked(renderStudioVrmGenerateThumbnail).mockResolvedValue(null);
    renderSection({ state: createAvatarForgeState("natural-short") });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.click(screen.getByRole("button", { name: "미리 찍어 보기" }));
    await waitFor(() => expect(screen.getByText(/3D 로 찍지 못했어요/u).getAttribute("role")).toBe("status"));
    expect(screen.queryByRole("img", { name: "3D 썸네일 미리보기" })).toBeNull();
    cleanup();

    delete webgl.WebGL2RenderingContext;
    renderSection({ state: createAvatarForgeState("natural-short") });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    expect(screen.getByRole("note").textContent).toContain("3D 로 찍을 수 없어");
    expect(screen.queryByRole("group", { name: "썸네일 표정" })).toBeNull();
    expect(screen.queryByRole("button", { name: "미리 찍어 보기" })).toBeNull();
  });

  it("does not shoot a thumbnail when the author picked none", async () => {
    webgl.WebGL2RenderingContext = class {};
    const { onGeneratedFile } = renderSection({ state: createAvatarForgeState("natural-short") });
    fireEvent.click(screen.getByRole("button", { name: /아바타 정보·이용 조건/u }));
    fireEvent.click(screen.getByRole("button", { name: "넣지 않음" }));
    expect(await generatedThumbnail(onGeneratedFile)).toBeNull();
    expect(renderStudioVrmGenerateThumbnail).not.toHaveBeenCalled();
  });
});
