// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { classifyTextTone, findToneViolations } from "@/shared/language";

import { characterLensFocalToFovDeg } from "./character-camera-lens";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { CharacterCameraLensControl } from "./CharacterCameraLensControl";
import { CharacterShaperSessionSettingsProvider } from "./CharacterSculptSessionSettingsProvider";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmCameraSettings } from "../../vrm/studio-vrm-scene-document";

afterEach(cleanup);

function cameraWithFocal(focalMm: number): StudioVrmCameraSettings {
  return {
    projection: "perspective", position: [0, 1, 3], target: [0, 1, 0], up: [0, 1, 0],
    fovDegrees: characterLensFocalToFovDeg(focalMm), near: 0.1, far: 100,
  };
}

/** 뷰포트 API(카메라 읽기·복원)가 있는 작업실 호스트. 캐릭터가 없어 경계는 잴 수 없다. */
function viewportHost(focalMm: number) {
  let current = cameraWithFocal(focalMm);
  const restoreCamera = vi.fn((settings: StudioVrmCameraSettings, _options?: { readonly fitOrbitDistance?: boolean }) => {
    current = settings;
  });
  const api = { zoomBy: vi.fn(), readCamera: () => current, restoreCamera };
  const viewportApiRef = { current: api };
  const h = { status: "ready", activeCameraId: "front", viewportApiRef } as unknown as StudioVrmPoserHost;
  return { h, api, viewportApiRef, restoreCamera, camera: () => current };
}

function lensControl(h: StudioVrmPoserHost, disabled = false) {
  return (
    <CharacterShaperSessionSettingsProvider>
      <CharacterCameraLensControl h={h} disabled={disabled} />
    </CharacterShaperSessionSettingsProvider>
  );
}

function openLens() {
  const pill = screen.getByRole("button", { name: /^렌즈 초점거리/u });
  fireEvent.click(pill);
  return { pill, slider: screen.getByRole("slider", { name: "렌즈 초점거리" }) };
}

describe("카메라 렌즈 조절", () => {
  it("알약 버튼과 렌즈 창이 이름·역할을 갖고 슬라이더 값 설명에 mm와 세로 화각을 함께 알린다", () => {
    const { h } = viewportHost(35);
    render(lensControl(h));
    const pill = screen.getByRole("button", { name: /^렌즈 초점거리/u });
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pill.getAttribute("aria-controls")).toBeNull();

    const { slider } = openLens();
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(pill.getAttribute("aria-label")).toBe("렌즈 초점거리 35mm");
    const panel = screen.getByRole("group", { name: "렌즈 설정" });
    expect(pill.getAttribute("aria-controls")).toBe(panel.id);
    expect(document.activeElement).toBe(slider);
    expect(slider.getAttribute("aria-valuetext")).toBe("35mm · 세로 화각 37.8°");
    expect(slider.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "초점거리(mm)" })).toHaveProperty("value", "35");
    expect(screen.getByTestId("shaper-camera-fov-readout").textContent).toBe("세로 화각 37.8°");
    expect(screen.getByRole("switch", { name: "피사체 크기 유지" }).getAttribute("aria-checked")).toBe("true");

    const standards = within(screen.getByRole("group", { name: "표준 초점거리" })).getAllByRole("button");
    expect(standards.map((button) => button.textContent)).toEqual(["14mm", "24mm", "35mm", "50mm", "85mm", "135mm", "200mm"]);
    expect(standards.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false", "false", "false", "false"]);
  });

  it("슬라이더 키보드: 화살표 1mm, Shift+화살표와 PageUp·PageDown은 표준 초점거리, Home·End는 양 끝", async () => {
    const { h, restoreCamera, camera } = viewportHost(50);
    render(lensControl(h));
    const { slider } = openLens();
    const focalShown = () => slider.getAttribute("aria-valuetext")?.split(" · ")[0];

    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider.getAttribute("aria-valuetext")).toBe("51mm · 세로 화각 26.5°");
    fireEvent.keyDown(slider, { key: "ArrowUp", shiftKey: true });
    expect(focalShown()).toBe("85mm");
    fireEvent.keyDown(slider, { key: "PageDown" });
    expect(focalShown()).toBe("50mm");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(focalShown()).toBe("49mm");
    fireEvent.keyDown(slider, { key: "PageUp" });
    expect(focalShown()).toBe("50mm");
    fireEvent.keyDown(slider, { key: "ArrowDown", shiftKey: true });
    expect(focalShown()).toBe("35mm");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuetext")).toBe("12mm · 세로 화각 90.0°");
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuetext")).toBe("200mm · 세로 화각 6.9°");
    expect(slider).toHaveProperty("value", "1000");

    // 빠르게 바뀐 값은 마지막 값만 카메라에 적용된다.
    await waitFor(() => expect(camera().fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(200), 9));
    expect(restoreCamera).toHaveBeenLastCalledWith(expect.objectContaining({ fovDegrees: camera().fovDegrees }), { fitOrbitDistance: true });
    expect(restoreCamera.mock.calls.length).toBeLessThan(8);
  });

  it("숫자 입력은 Enter나 초점이 빠질 때 적용하고, 12~200mm로 맞추며, 좌우 화살표는 글자 이동에 남겨 둔다", () => {
    const { h } = viewportHost(50);
    render(lensControl(h));
    const { slider } = openLens();
    const input = screen.getByRole("spinbutton", { name: "초점거리(mm)" });

    fireEvent.change(input, { target: { value: "28" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("50mm · 세로 화각 27.0°");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(slider.getAttribute("aria-valuetext")).toBe("28mm · 세로 화각 46.4°");

    fireEvent.change(input, { target: { value: "500" } });
    fireEvent.blur(input);
    expect(input).toHaveProperty("value", "200");

    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveProperty("value", "41");
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    fireEvent.keyDown(input, { key: "End" });
    expect(input).toHaveProperty("value", "41");
    fireEvent.keyDown(input, { key: "PageDown" });
    expect(input).toHaveProperty("value", "35");
  });

  it("「피사체 크기 유지」를 켜면 카메라를 시선 축으로 옮기고, 끄면 화각만 바꾼다", async () => {
    const { h, restoreCamera } = viewportHost(50);
    render(lensControl(h));
    openLens();

    fireEvent.click(screen.getByRole("button", { name: "24mm" }));
    await waitFor(() => expect(restoreCamera).toHaveBeenCalledTimes(1));
    const [moved, options] = restoreCamera.mock.calls[0] ?? [];
    expect(options).toEqual({ fitOrbitDistance: true });
    expect(moved?.fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(24), 9);
    // 캐릭터 경계를 모르면 회전 중심까지의 거리 3m를 24/50배로 줄인다.
    expect(moved?.position[2]).toBeCloseTo((3 * 24) / 50, 9);
    expect(moved?.target).toEqual([0, 1, 0]);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("궤도 회전 중심을 기준으로 화면 크기를 지켰어요."));
    expect(screen.getByRole("button", { name: "24mm" }).getAttribute("aria-pressed")).toBe("true");

    const keep = screen.getByRole("switch", { name: "피사체 크기 유지" });
    fireEvent.click(keep);
    expect(keep.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "85mm" }));
    await waitFor(() => expect(restoreCamera).toHaveBeenCalledTimes(2));
    expect(restoreCamera.mock.calls[1]?.[0].position).toEqual(moved?.position);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("화각만 바꿨어요. 카메라 위치는 그대로예요."));
  });

  it("경계 계산 중 뷰포트가 교체되면 이전 렌즈 요청을 버리고 새 카메라의 화각을 보여 준다", async () => {
    const first = viewportHost(50);
    const second = viewportHost(35);
    render(lensControl(first.h));
    const { pill } = openLens();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "85mm" }));
      first.viewportApiRef.current = second.api;
    });

    expect(first.restoreCamera).not.toHaveBeenCalled();
    expect(second.restoreCamera).not.toHaveBeenCalled();
    expect(pill.getAttribute("aria-label")).toBe("렌즈 초점거리 35mm");
  });

  it("Esc는 렌즈 창만 닫고 입력 중이던 숫자는 버리며 알약 버튼으로 초점을 돌려준다", () => {
    const shell = vi.fn(() => true);
    const release = pushCharacterShaperKeyLayer(shell, window);
    try {
      const { h, restoreCamera } = viewportHost(50);
      render(lensControl(h));
      const { pill } = openLens();
      const input = screen.getByRole("spinbutton", { name: "초점거리(mm)" });
      input.focus();
      fireEvent.change(input, { target: { value: "135" } });
      fireEvent.keyDown(window, { key: "Escape" });

      expect(shell).not.toHaveBeenCalled();
      expect(screen.queryByRole("group", { name: "렌즈 설정" })).toBeNull();
      expect(document.activeElement).toBe(pill);
      expect(pill.getAttribute("aria-label")).toBe("렌즈 초점거리 50mm");
      expect(restoreCamera).not.toHaveBeenCalled();

      fireEvent.keyDown(window, { key: "Escape" });
      expect(shell).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it("commits a typed focal length exactly once before an outside pointer closes the lens panel", async () => {
    const { h, restoreCamera } = viewportHost(50);
    render(lensControl(h));
    const { pill } = openLens();
    const input = screen.getByRole("spinbutton", { name: "초점거리(mm)" });
    input.focus();
    fireEvent.change(input, { target: { value: "85" } });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("group", { name: "렌즈 설정" })).toBeNull();
    await waitFor(() => expect(restoreCamera).toHaveBeenCalledTimes(1));
    expect(restoreCamera.mock.calls[0]?.[0].fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(85), 9);
    fireEvent.click(pill);
    expect(screen.getByRole("spinbutton", { name: "초점거리(mm)" })).toHaveProperty("value", "85");
    expect(restoreCamera).toHaveBeenCalledTimes(1);
  });

  it("렌즈 창 밖을 누르면 닫힌다", () => {
    const { h } = viewportHost(50);
    render(lensControl(h));
    openLens();
    fireEvent.pointerDown(screen.getByRole("slider", { name: "렌즈 초점거리" }));
    expect(screen.getByRole("group", { name: "렌즈 설정" })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("group", { name: "렌즈 설정" })).toBeNull();
  });

  it("뷰포트 API가 없으면 캡처 카메라의 화각만 바꾸고, 카메라가 없으면 적용하지 않았다고 알린다", async () => {
    const camera = { fov: characterLensFocalToFovDeg(50), updateProjectionMatrix: vi.fn() };
    const invalidateViewport = vi.fn();
    const withCamera = { status: "ready", captureRef: { current: { camera } }, invalidateViewport } as unknown as StudioVrmPoserHost;
    const view = render(lensControl(withCamera));
    openLens();
    fireEvent.click(screen.getByRole("button", { name: "135mm" }));
    await waitFor(() => expect(camera.fov).toBeCloseTo(characterLensFocalToFovDeg(135), 9));
    expect(camera.updateProjectionMatrix).toHaveBeenCalled();
    expect(invalidateViewport).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("카메라를 옮길 기준이 없어 화각만 바꿨어요.");
    view.unmount();

    const withoutCamera = { status: "ready" } as unknown as StudioVrmPoserHost;
    render(lensControl(withoutCamera));
    openLens();
    fireEvent.click(screen.getByRole("button", { name: "85mm" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("3D 카메라가 아직 없어 초점거리를 적용하지 않았어요."));
  });

  it("조작이 잠기면 알약 버튼을 막고 열린 창을 닫으며, 잠금이 풀려도 저절로 다시 열지 않는다", () => {
    const { h, restoreCamera } = viewportHost(50);
    const view = render(lensControl(h));
    openLens();
    const input = screen.getByRole("spinbutton", { name: "초점거리(mm)" });
    input.focus();
    fireEvent.change(input, { target: { value: "85" } });
    view.rerender(lensControl(h, true));
    const pill = screen.getByRole("button", { name: /^렌즈 초점거리/u });
    expect(pill).toHaveProperty("disabled", true);
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "렌즈 설정" })).toBeNull();
    view.rerender(lensControl(h));
    expect(screen.queryByRole("group", { name: "렌즈 설정" })).toBeNull();
    openLens();
    expect(screen.getByRole("spinbutton", { name: "초점거리(mm)" })).toHaveProperty("value", "50");
    expect(restoreCamera).not.toHaveBeenCalled();
  });

  it("안내 문구는 해요체 문장이다", async () => {
    const { h } = viewportHost(50);
    render(lensControl(h));
    const { pill } = openLens();
    fireEvent.click(screen.getByRole("button", { name: "85mm" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).not.toBe(""));
    const panel = screen.getByRole("group", { name: "렌즈 설정" });
    const texts = [pill.title, ...Array.from(panel.querySelectorAll("p"), (paragraph) => paragraph.textContent ?? "")];
    expect(texts.length).toBeGreaterThanOrEqual(3);
    for (const text of texts) {
      expect(findToneViolations(text, "polite")).toEqual([]);
      expect(classifyTextTone(text).filter((sentence) => sentence.tone === "plain")).toEqual([]);
    }
  });
});
