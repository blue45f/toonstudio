// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dStoryCamera } from "./StudioBg3dStoryCamera";
import {
  createStudioBg3dCameraUpForDutchRoll,
  readStudioBg3dCameraDutchRollDegrees,
} from "./studio-bg3d-camera-orientation";
import { projectStudioBg3dStoryCamera, readStudioBg3dStoryCamera } from "./studio-bg3d-story-camera";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

afterEach(cleanup);

const camera: StudioBg3dCameraSettings = {
  position: [1, 2, 13],
  target: [1, 2, 3],
  fovDegrees: 45,
  projection: "perspective",
  nearClip: 0.1,
  zoom: 1.25,
  lensShift: [0.1, -0.1],
};
const story = { focalMm: 24, azimuth: 90, elevation: 30 };
const route = "/studio/bg3d?focalMm=24&azimuth=90&elevation=30";
type CameraPatch = (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>;

describe("콘티 카메라 인계", () => {
  it.each([
    "",
    "?stage=layout",
    "?focalMm=24&azimuth=0",
    "?focalMm=&azimuth=0&elevation=0",
    "?focalMm=24&azimuth=0&azimuth=0&elevation=0",
    "?focalMm=24&azimuth=0&elevation=%20",
    "?focalMm=24&azimuth=0x10&elevation=6",
    "?focalMm=NaN&azimuth=0&elevation=6",
    "?focalMm=23&azimuth=0&elevation=0",
    "?focalMm=86&azimuth=0&elevation=0",
    "?focalMm=50&azimuth=161&elevation=0",
    "?focalMm=50&azimuth=-161&elevation=0",
    "?focalMm=50&azimuth=0&elevation=-31",
    "?focalMm=50&azimuth=0&elevation=61",
  ])("누락·중복·범위 오류가 있으면 제안하지 않는다 (%s)", (search) => {
    expect(readStudioBg3dStoryCamera(search)).toBeNull();
  });

  it("stage와 공존하며 슬라이더 양 끝 값을 받는다", () => {
    expect(readStudioBg3dStoryCamera("?stage=layout&focalMm=85&azimuth=-160&elevation=60"))
      .toEqual({ focalMm: 85, azimuth: -160, elevation: 60 });
    expect(readStudioBg3dStoryCamera("?focalMm=24&azimuth=160&elevation=-30"))
      .toEqual({ focalMm: 24, azimuth: 160, elevation: -30 });
  });

  it("카메라를 회전하되 주시점과 거리, 기존 줌·롤·시프트를 보존한다", () => {
    const up = createStudioBg3dCameraUpForDutchRoll(camera, -15);
    if (!up) throw new Error("초기 카메라 롤 오류");
    const before = { ...camera, up };
    const next = projectStudioBg3dStoryCamera(before, story);
    if (!next) throw new Error("유효한 콘티 카메라 거부");
    expect(next.position[0]).toBeCloseTo(9.660254);
    expect(next.position[1]).toBeCloseTo(7);
    expect(next.position[2]).toBeCloseTo(3);
    expect(next.fovDegrees).toBeCloseTo(53.130102);
    expect(next).toMatchObject({ target: [1, 2, 3], zoom: 1.25, lensShift: [0.1, -0.1], nearClip: 0.1 });
    expect(readStudioBg3dCameraDutchRollDegrees(next)).toBeCloseTo(-15);
    expect(before.position).toEqual([1, 2, 13]);
    expect(before.fovDegrees).toBe(45);
  });

  it("직교·거리 오류·좌표 범위 초과를 적용하지 않는다", () => {
    const invalid: StudioBg3dCameraSettings[] = [
      { ...camera, projection: "orthographic" },
      { ...camera, position: camera.target },
      { ...camera, position: [1, 2, 3.05] },
      { ...camera, position: [NaN, 2, 3] },
      { ...camera, position: [9999, 2, 13], target: [9999, 2, 3] },
    ];
    for (const live of invalid) expect(projectStudioBg3dStoryCamera(live, story)).toBeNull();
  });

  it("잠금 중에는 실행하지 않고 명령의 거부를 성공으로 표시하지 않는다", () => {
    const updateCameraLens = vi.fn((patch: CameraPatch) => { patch(camera); return false; });
    const prompt = (disabled: boolean) => (
      <MemoryRouter initialEntries={[route]}>
        <StudioBg3dStoryCamera disabled={disabled} updateCameraLens={updateCameraLens} />
      </MemoryRouter>
    );
    const { rerender } = render(prompt(true));
    const apply = screen.getByRole("button", { name: "콘티 카메라 적용" });
    fireEvent.click(apply);
    expect(updateCameraLens).not.toHaveBeenCalled();
    rerender(prompt(false));
    fireEvent.click(apply);
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("적용하지 못했어요");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("닫으면 2D 복귀 후 재사용할 주소에서 콘티 값만 제거한다", async () => {
    function Address() {
      const location = useLocation();
      return <code data-testid="address">{JSON.stringify([
        location.pathname, location.search, location.hash, location.state,
      ])}</code>;
    }
    const updateCameraLens = vi.fn();
    render(
      <MemoryRouter initialEntries={[{
        pathname: "/studio/bg3d",
        search: "?stage=layout&focalMm=24&azimuth=0&elevation=0&cut=3",
        hash: "#scene",
        state: { from: "story" },
      }]}>
        <Address />
        <StudioBg3dStoryCamera disabled={false} updateCameraLens={updateCameraLens} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "콘티 카메라 안내 닫기" }));
    await waitFor(() => expect(screen.getByTestId("address").textContent).toBe(
      JSON.stringify(["/studio/bg3d", "?stage=layout&cut=3", "#scene", { from: "story" }]),
    ));
    expect(updateCameraLens).not.toHaveBeenCalled();
  });

  it("직교 시점은 보존하고 안내를 닫아도 카메라를 갱신하지 않는다", () => {
    const updateCameraLens = vi.fn((patch: CameraPatch) => {
      expect(patch({ ...camera, projection: "orthographic" })).toEqual({});
      return true;
    });
    render(
      <MemoryRouter initialEntries={[route]}>
        <StudioBg3dStoryCamera disabled={false} updateCameraLens={updateCameraLens} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "콘티 카메라 적용" }));
    expect(screen.getByRole("alert").textContent).toContain("원근 투시");
    fireEvent.click(screen.getByRole("button", { name: "콘티 카메라 안내 닫기" }));
    expect(screen.queryByRole("button", { name: "콘티 카메라 적용" })).toBeNull();
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
  });
});
