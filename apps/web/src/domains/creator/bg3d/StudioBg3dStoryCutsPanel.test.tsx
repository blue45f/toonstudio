// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as clipboard from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n-core";
import { useApp } from "@/shared/lib/store";
import * as raster from "../planning/story-beats/story-image-raster";
import { buildStoryImagePrompts } from "../scene-3d/story-scene-prompts";
import type { StorySceneCue } from "../scene-3d/story-scene-cues";
import * as server from "../workspace/server-ai-client";
import * as builders from "./studio-bg3d-story-cues";
import type { StudioBg3dInsertScenePrimitives } from "./studio-bg3d-workbench-insertion";
import {
  StudioBg3dStoryCutsPanel,
  type StudioBg3dStoryCutsPanelProps,
} from "./StudioBg3dStoryCutsPanel";

const first: StorySceneCue = {
  shotSize: "BustShot", angle: "EyeLevelAngle", position: "Front", lens: "Standard",
  light: "Ambient", backdrop: "interior", cast: 1, pose: "talk", expression: "joy",
};
const second: StorySceneCue = {
  shotSize: "LongShot", angle: "LowAngle", position: "FrontLeft", lens: "WideAngle",
  light: "Spot", backdrop: "urban", cast: 3, pose: "dash", expression: "focused",
};

function commands() {
  return {
    onApplyCamera: vi.fn<StudioBg3dStoryCutsPanelProps["onApplyCamera"]>(() => true),
    onApplyLighting: vi.fn<StudioBg3dStoryCutsPanelProps["onApplyLighting"]>(),
    onInsertScenePrimitives: vi.fn<StudioBg3dInsertScenePrimitives>(() => true),
  };
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.getState().setLang("ko");
});

describe("스토리 컷에서 3D 장면으로 적용", () => {
  it("컷이 없으면 패널과 장면 명령을 만들지 않는다", () => {
    const host = commands();
    const { container } = render(<StudioBg3dStoryCutsPanel cuts={[]} disabled={false} {...host} />);
    expect(container.childElementCount).toBe(0);
    for (const command of Object.values(host)) expect(command).not.toHaveBeenCalled();
  });

  it("처음 열거나 컷을 바꿀 때는 요약만 갱신하고 누른 항목의 실제 생성 결과만 전달한다", () => {
    const camera = vi.spyOn(builders, "buildStoryCamera");
    const cast = vi.spyOn(builders, "buildStoryCast");
    const backdrop = vi.spyOn(builders, "buildStoryBackdrop");
    const lighting = vi.spyOn(builders, "buildStoryLighting");
    const host = commands();
    render(<StudioBg3dStoryCutsPanel cuts={[first, second]} disabled={false} {...host} />);

    const selector = screen.getByRole("combobox", { name: "스토리 컷" });
    expect(selector).toHaveProperty("value", "0");
    expect(screen.getByText("인물 1명 · 실내 · 환경광")).toBeTruthy();
    fireEvent.change(selector, { target: { value: "1" } });
    expect(screen.getByText("롱 샷 · 로우 앵글 · 좌전방 · 광각 렌즈")).toBeTruthy();
    expect(screen.getByText("인물 3명 · 도심 · 야간 강조광")).toBeTruthy();
    for (const fn of [camera, cast, backdrop, lighting, ...Object.values(host)]) {
      expect(fn).not.toHaveBeenCalled();
    }

    click("카메라 적용");
    expect(camera).toHaveBeenCalledExactlyOnceWith(second);
    expect(host.onApplyCamera).toHaveBeenCalledExactlyOnceWith(camera.mock.results[0]?.value);
    expect(host.onInsertScenePrimitives).not.toHaveBeenCalled();
    expect(host.onApplyLighting).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("카메라 구도를 적용했어요");

    click("인물 배치");
    expect(cast).toHaveBeenCalledExactlyOnceWith(second);
    expect(host.onInsertScenePrimitives.mock.calls[0]?.[0].length).toBeGreaterThan(0);
    expect(host.onInsertScenePrimitives).toHaveBeenCalledExactlyOnceWith(
      cast.mock.results[0]?.value, "스토리 2컷 인물 배치",
    );
    expect(backdrop).not.toHaveBeenCalled();

    click("배경 배치");
    expect(backdrop).toHaveBeenCalledExactlyOnceWith(second);
    expect(host.onInsertScenePrimitives.mock.calls[1]?.[0].length).toBeGreaterThan(0);
    expect(host.onInsertScenePrimitives).toHaveBeenNthCalledWith(
      2, backdrop.mock.results[0]?.value, "스토리 2컷 배경 배치",
    );
    expect(lighting).not.toHaveBeenCalled();

    click("조명 적용");
    expect(lighting).toHaveBeenCalledExactlyOnceWith(second);
    expect(host.onApplyLighting).toHaveBeenCalledExactlyOnceWith(lighting.mock.results[0]?.value);
    expect(screen.getByRole("status").textContent).toBe("조명 적용을 요청했어요.");
    expect(host.onApplyCamera).toHaveBeenCalledTimes(1);
    expect(host.onInsertScenePrimitives).toHaveBeenCalledTimes(2);

    fireEvent.change(selector, { target: { value: "0" } });
    expect(screen.queryByRole("status")).toBeNull();
    expect(host.onApplyLighting).toHaveBeenCalledTimes(1);
  });

  it("편집 잠금과 배치 명령 미연결을 구분한다", () => {
    const host = commands();
    const cuts = [first, second];
    const view = render(<StudioBg3dStoryCutsPanel cuts={cuts} disabled {...host} />);
    expect(screen.getByRole("combobox")).toHaveProperty("disabled", true);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveProperty("disabled", true);
      fireEvent.click(button);
    }
    for (const command of Object.values(host)) expect(command).not.toHaveBeenCalled();
    view.rerender(
      <StudioBg3dStoryCutsPanel
        cuts={cuts}
        disabled={false}
        onApplyCamera={host.onApplyCamera}
        onApplyLighting={host.onApplyLighting}
      />,
    );
    expect(screen.getByRole("button", { name: "인물 배치" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "배경 배치" })).toHaveProperty("disabled", true);
    click("카메라 적용");
    click("조명 적용");
    expect(host.onApplyCamera).toHaveBeenCalledTimes(1);
    expect(host.onApplyLighting).toHaveBeenCalledTimes(1);
  });

  it("카메라와 배치 명령이 거절되면 직전 성공 메시지를 지우고 다시 시도할 수 있다", () => {
    const host = commands();
    render(<StudioBg3dStoryCutsPanel cuts={[first]} disabled={false} {...host} />);
    click("카메라 적용");
    expect(screen.getByRole("status").textContent).toContain("적용했어요");
    host.onApplyCamera.mockReturnValueOnce(false);
    host.onInsertScenePrimitives.mockReturnValue(false);
    for (const name of ["카메라 적용", "인물 배치", "배경 배치"]) {
      click(name);
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.getByRole("alert").textContent).toContain("다시 시도해 주세요");
    }
    expect(host.onInsertScenePrimitives).toHaveBeenCalledTimes(2);
    host.onInsertScenePrimitives.mockReturnValue(true);
    click("배경 배치");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("배경을 배치했어요.");
  });

  it.each(["카메라 적용", "인물 배치", "배경 배치", "조명 적용"])(
    "%s 명령 예외를 처리하고 성공이나 완료를 표시하지 않는다",
    (name) => {
      const fail = () => { throw new Error("private host error"); };
      render(
        <StudioBg3dStoryCutsPanel
          cuts={[first]}
          disabled={false}
          onInsertScenePrimitives={fail}
          onApplyCamera={fail}
          onApplyLighting={fail}
        />,
      );
      click(name);
      expect(screen.getByRole("alert").textContent).toContain("요청을 처리하지 못했어요");
      expect(screen.getByRole("alert").textContent).not.toContain("private host error");
      expect(screen.queryByRole("status")).toBeNull();
    },
  );

  it("동일한 컷 목록의 재렌더에서는 선택을 유지하고 새 목록에서는 실행 결과를 초기화한다", () => {
    const host = commands();
    const view = render(<StudioBg3dStoryCutsPanel cuts={[first, second]} disabled={false} {...host} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    click("카메라 적용");
    view.rerender(<StudioBg3dStoryCutsPanel cuts={[{ ...first }, { ...second }]} disabled={false} {...host} />);
    expect(screen.getByRole("combobox")).toHaveProperty("value", "1");
    expect(screen.getByRole("status").textContent).toContain("카메라");
    view.rerender(<StudioBg3dStoryCutsPanel cuts={[second]} disabled={false} {...host} />);
    expect(screen.getByRole("combobox")).toHaveProperty("value", "0");
    expect(screen.queryByRole("status")).toBeNull();
    expect(host.onApplyCamera).toHaveBeenCalledTimes(1);
  });

  it("영어 UI에서도 같은 컷과 요청 상태를 유지한다", () => {
    const host = commands();
    render(<StudioBg3dStoryCutsPanel cuts={[first, second]} disabled={false} {...host} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    click("조명 적용");
    act(() => { useI18n.getState().setLang("en"); });
    expect(screen.getByRole("combobox", { name: "Story cut" })).toHaveProperty("value", "1");
    expect(screen.getByText("3 characters · City · Night lighting")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Lighting change requested.");
    expect(screen.getByRole("button", { name: "Apply camera" })).toBeTruthy();
    expect(host.onApplyLighting).toHaveBeenCalledTimes(1);
  });
});

const initialAuth = (() => {
  const { userId, authGeneration } = useApp.getState();
  return { userId, authGeneration };
})();

function promptPanel(cuts: readonly StorySceneCue[], signedIn = false) {
  useApp.setState({ userId: signedIn ? "story-cut-owner" : null, authGeneration: initialAuth.authGeneration + 1 });
  const view = render(<StudioBg3dStoryCutsPanel cuts={cuts} disabled={false} {...commands()} />);
  fireEvent.click(screen.getByTestId("bg3d-story-image-prompts"));
  return view;
}

function freeImageTools() {
  const data = { dataUrl: "data:image/png;base64,aW1hZ2U=", width: 1024, height: 1024, provider: "test", model: "test" };
  const generate = vi.spyOn(server, "generateStudioServerFreeImage").mockResolvedValue({ ok: true, data });
  const decode = vi.spyOn(raster, "decodeStoryImage").mockResolvedValue({ width: 1024, height: 1024 });
  return { data, generate, decode };
}

describe("컷 프롬프트와 무료 이미지", () => {
  afterEach(() => { useApp.setState(initialAuth); });

  it("원문 필드는 무시하고 전체 60컷과 현재 컷의 번호·공통 스타일·개별 지시를 구분한다", () => {
    const privateCue = { ...first, storyboardContent: "private-manuscript", characterNames: ["private-name"] };
    const cues = [...Array.from({ length: 59 }, () => privateCue), second];
    const options = { commonStyle: "Blue ink", commonNotes: "Rain", cutNotes: { 59: "Red scarf" }, selectedIndex: null };
    const prompts = buildStoryImagePrompts(cues, options);
    expect(prompts).toHaveLength(60);
    expect(prompts.every(({ prompt }) => prompt.includes("Blue ink") && prompt.includes("Rain"))).toBe(true);
    expect(JSON.stringify(prompts)).not.toContain("private-");
    expect(prompts[0]?.prompt).not.toContain("Red scarf");
    expect(prompts[59]?.prompt).toContain("Red scarf");
    expect(prompts[59]?.cut).toBe(60);
    expect(buildStoryImagePrompts(cues, { ...options, selectedIndex: 59 })).toEqual([prompts[59]]);
    expect(buildStoryImagePrompts([...cues, second], options)).toEqual([]);
    expect(buildStoryImagePrompts(cues, { ...options, selectedIndex: 60 })).toEqual([]);
  });

  it("로그인 전에도 두 컷을 검토·복사하고 실패 시 수동 복사를 안내하며 생성 요청은 보내지 않는다", async () => {
    const { generate } = freeImageTools();
    const copy = vi.spyOn(clipboard, "copyStudioText").mockResolvedValueOnce(false).mockResolvedValue(true);
    promptPanel([first, second]);
    fireEvent.change(screen.getByLabelText("공통 그림체"), { target: { value: "Watercolor" } });
    fireEvent.change(screen.getByLabelText("공통 추가 지시"), { target: { value: "misty" } });
    fireEvent.change(screen.getByLabelText("1컷 추가 지시"), { target: { value: "blue umbrella" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    const preview = screen.getByLabelText<HTMLTextAreaElement>("프롬프트 미리보기");
    expect(preview.value).toContain("3 characters");
    expect(preview.value).not.toContain("blue umbrella");
    click("전체 2컷");
    expect(preview.value.match(/Watercolor/gu)).toHaveLength(2);
    expect(preview.value.match(/misty/gu)).toHaveLength(2);
    expect(preview.value.match(/blue umbrella/gu)).toHaveLength(1);
    expect(preview.value).toContain("[Cut 2]");
    click("프롬프트 복사");
    expect((await screen.findByRole("alert")).textContent).toContain("직접 복사");
    click("프롬프트 복사");
    expect(await screen.findByText("복사했어요")).toBeTruthy();
    expect(copy).toHaveBeenLastCalledWith(preview.value);
    expect(screen.getByTestId("bg3d-story-generate-images")).toHaveProperty("disabled", true);
    expect(generate).not.toHaveBeenCalled();
  });

  it("명시적 요청 뒤에만 실행하고 한도에서 멈춘 다음 완성된 컷을 제외하고 이어서 만든다", async () => {
    const { data, generate, decode } = freeImageTools();
    generate.mockResolvedValueOnce({ ok: true, data: { ...data, userRemaining: 0 } });
    promptPanel([first, second], true);
    click("전체 2컷");
    expect(generate).not.toHaveBeenCalled();
    click("무료 이미지 2장 생성");
    expect((await screen.findByRole("alert")).textContent).toContain("한도");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0].prompt).toContain("1 character, speaking");
    expect(screen.getByRole("link", { name: "1컷 내려받기" }).getAttribute("download")).toBe("story-cut-1.png");
    click("무료 이미지 1장 생성");
    expect(await screen.findByRole("link", { name: "2컷 내려받기" })).toBeTruthy();
    expect(generate).toHaveBeenCalledTimes(2);
    expect(decode).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]?.[0].prompt).toContain("3 characters, running");
    expect(screen.getByRole("status").textContent).toContain("내려받아 주세요");
  });

  it("해독하지 못한 결과는 완료로 표시하거나 다음 컷으로 진행하지 않는다", async () => {
    const { generate, decode } = freeImageTools();
    decode.mockRejectedValueOnce(new Error("bad image"));
    promptPanel([first, second], true);
    click("전체 2컷");
    click("무료 이미지 2장 생성");
    expect((await screen.findByRole("alert")).textContent).toContain("만들지 못했어요");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each(["사용자 중단", "계정 전환"])("%s 이후 늦은 응답과 후속 요청을 차단한다", async (reason) => {
    const { data, generate, decode } = freeImageTools();
    let resolveImage: (() => void) | undefined;
    generate.mockImplementationOnce(() => new Promise((resolve) => {
      resolveImage = () => resolve({ ok: true, data });
    }));
    promptPanel([first, second], true);
    click("전체 2컷");
    click("무료 이미지 2장 생성");
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    const signal = generate.mock.calls[0]?.[1];
    if (reason === "사용자 중단") {
      fireEvent.click(screen.getByRole("button", { name: /생성 중단/u }));
    } else {
      act(() => { useApp.setState({ userId: "different-account", authGeneration: initialAuth.authGeneration + 2 }); });
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => { resolveImage?.(); });
    expect(decode).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
