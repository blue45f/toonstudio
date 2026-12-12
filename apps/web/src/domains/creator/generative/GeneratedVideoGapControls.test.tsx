// @vitest-environment jsdom
import { createElement, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeneratedVideoGapControls } from "./GeneratedVideoGapControls";
import { defaultGeneratedVideoEdit } from "./generated-video-edit";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import type { GeneratedVideoProject } from "./generated-video-project";

// 초기 로케일 경계는 CreatorMediaLocaleBoundary.test.tsx에서 실제 컴포넌트로 검증한다.
vi.mock("../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { readonly children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string) => key, translateNow: (key: string) => key }));
const auth = vi.hoisted(() => ({ revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthSessionRevision: () => auth.revision, listeners: auth.listeners }));
afterEach(() => { cleanup(); auth.revision = 1; auth.listeners.clear(); });
function project(): GeneratedVideoProject {
  return { clips: ["a", "b"].map((id) => ({ id, name: id, caption: "", blob: new Blob([id]),
    source: { durationSec: 2, width: 320, height: 192, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(2) })),
  audioTracks: [], captions: [], includeAudio: false, includeSourceAudio: false };
}

describe("실제 편집기의 빈 구간 입력", () => {
  it("선택한 구간 앞의 시간표를 바꾸고 동일 원본을 유지한 프로젝트를 부모에 전달한다", () => {
    const input = project(); const onApply = vi.fn((_value: GeneratedVideoProject) => undefined);
    function Parent() {
      const [current, setCurrent] = useState(input);
      return createElement(GeneratedVideoGapControls, { project: current, disabled: false, onApply: (next: GeneratedVideoProject) => { onApply(next); setCurrent(next); } });
    }
    render(createElement(Parent));
    fireEvent.change(screen.getByLabelText("creatorMedia.videoGap.beforeClip"), { target: { value: "b" } });
    fireEvent.change(screen.getByLabelText("creatorMedia.videoGap.seconds"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const output = onApply.mock.calls[0]?.[0]; if (!output) throw Error("applied project missing");
    expect(createGeneratedVideoComposition(output.clips).segments[1]?.startSec).toBe(3.5);
    expect(output.clips[1]?.blob).toBe(input.clips[1]?.blob);
    expect(screen.getByRole("status").textContent).toBe("creatorMedia.videoGap.applied");
  });

  it("비활성·잘못된 길이는 현재 원고를 적용하지 않으며 오류를 읽을 수 있다", () => {
    const input = project(); const onApply = vi.fn((_value: GeneratedVideoProject) => undefined);
    const view = render(createElement(GeneratedVideoGapControls, { project: input, disabled: true, onApply }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" })); expect(onApply).not.toHaveBeenCalled();
    view.rerender(createElement(GeneratedVideoGapControls, { project: input, disabled: false, onApply }));
    fireEvent.change(screen.getByLabelText("creatorMedia.videoGap.seconds"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" }));
    expect(onApply).not.toHaveBeenCalled(); expect(screen.getByRole("alert").textContent).toBe("creatorMedia.videoGap.invalidDuration");
  });

  it("실제 상위 상태에 반영된 삽입→길이 변경→삭제→마지막 삭제 되돌리기를 한 번만 수행한다", () => {
    const input = project(); const commits: GeneratedVideoProject[] = [];
    function Editor() {
      const [value, setValue] = useState(input);
      return createElement(GeneratedVideoGapControls, { project: value, disabled: false,
        onApply: (next: GeneratedVideoProject) => { commits.push(next); setValue(next); } });
    }
    render(createElement(Editor));
    const click = (key: string) => fireEvent.click(screen.getByRole("button", { name: `creatorMedia.videoGap.${key}` }));
    fireEvent.change(screen.getByLabelText("creatorMedia.videoGap.beforeClip"), { target: { value: "b" } });
    click("insert");
    fireEvent.change(screen.getByLabelText("creatorMedia.videoGap.seconds"), { target: { value: "1.75" } });
    click("resize"); expect(screen.getByRole("status").textContent).toBe("creatorMedia.videoGap.resized");
    click("remove"); expect(screen.getByRole("status").textContent).toBe("creatorMedia.videoGap.removed");
    click("undo"); click("undo");
    expect(commits.map((entry) => createGeneratedVideoComposition(entry.clips).segments[1]?.startSec)).toEqual([3, 3.75, 2, 3.75]);
    expect(commits[3]?.clips[1]?.blob).toBe(input.clips[1]?.blob);
    expect(screen.getByRole("status").textContent).toBe("creatorMedia.videoGap.undone");
  });

  it.each(["외부 편집 A→B→A", "인증 세션 변경"])("%s 뒤에는 예전 되돌리기가 원고를 덮어쓰지 않는다", (kind) => {
    const input = project(); const onApply = vi.fn((_value: GeneratedVideoProject) => undefined);
    function Parent({ external }: { readonly external?: GeneratedVideoProject }) {
      const [current, setCurrent] = useState(input);
      return createElement(GeneratedVideoGapControls, { project: external ?? current, disabled: false, onApply: (next: GeneratedVideoProject) => { onApply(next); setCurrent(next); } });
    }
    const view = render(createElement(Parent, {})); fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" }));
    const output = onApply.mock.calls[0]?.[0]; if (!output) throw Error("applied project missing");
    expect(screen.getByRole("button", { name: "creatorMedia.videoGap.undo" }).hasAttribute("disabled")).toBe(false);
    if (kind === "외부 편집 A→B→A") { view.rerender(createElement(Parent, { external: { ...output, includeAudio: true } })); view.rerender(createElement(Parent, { external: output })); }
    else act(() => { auth.revision += 1; for (const listener of auth.listeners) listener(); });
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.undo" }));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("부모 거절이나 다른 적용 결과를 성공으로 알리지 않는다", () => {
    const input = project(); const view = render(createElement(GeneratedVideoGapControls, { project: input, disabled: false, onApply: () => false }));
    const insert = () => fireEvent.click(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" }));
    insert(); expect(screen.getByRole("alert").textContent).toBe("creatorMedia.videoGap.changed"); expect(screen.queryByRole("status")).toBeNull();
    view.rerender(createElement(GeneratedVideoGapControls, { project: input, disabled: false, onApply: () => undefined })); insert();
    expect(screen.getByRole("button", { name: "creatorMedia.videoGap.insert" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("creatorMedia.videoGap.changed"); expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "creatorMedia.videoGap.undo" }).hasAttribute("disabled")).toBe(true);
  });
});
