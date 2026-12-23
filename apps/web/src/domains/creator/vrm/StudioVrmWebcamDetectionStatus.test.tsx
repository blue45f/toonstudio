// @vitest-environment jsdom
/** 웹캠이 지금 보는 것을 알리는 문구와, 그것으로 무엇을 고정하는지 적은 단추가 서로 맞는지 확인한다. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { poserTestHost } from "./studio-vrm-poser-host.test-fixture";
import { StudioVrmPoserPanelBodyD } from "./StudioVrmPoserPanelBodyD";
import { StudioVrmWebcamDetectionStatus } from "./StudioVrmWebcamDetectionStatus";
import { StudioVrmWebcamFreezeButton } from "./StudioVrmWebcamFreezeButton";

afterEach(cleanup);

it.each([
  ["", "사람을 찾는 중", "포즈 고정"],
  ["손", "손 감지됨", "손 포즈 고정"],
  ["몸", "몸 감지됨", "포즈 고정"],
  ["몸 손", "몸과 손 감지됨", "포즈·손 고정"],
  ["얼굴", "얼굴 감지됨", "포즈·표정 고정"],
  ["얼굴 몸", "얼굴 감지됨", "포즈·표정 고정"],
  ["얼굴 몸 손", "얼굴과 손 감지됨", "포즈·표정·손 고정"],
])("보이는 것이 「%s」이면 「%s」이라 알리고 단추는 「%s」이다", (visible, status, label) => {
  const seen = { face: visible.includes("얼굴"), body: visible.includes("몸"), hand: visible.includes("손") };
  const onClick = vi.fn();
  render(<><StudioVrmWebcamDetectionStatus {...seen} /><StudioVrmWebcamFreezeButton {...seen} className="" onClick={onClick} /></>);
  expect(screen.getByRole("status").textContent).toBe(status);
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(onClick).toHaveBeenCalledTimes(visible ? 1 : 0);
});

describe("고급 편집의 웹캠 칸", () => {
  const openPanel = (seen: object) => {
    const h = poserTestHost({
      vrm: {}, hideOnTab: (tab: string) => tab !== "face", springJointCount: 0, activeProps: [], propAttachments: {},
      webcamActive: true, videoRef: { current: null },
      trackingOptions: { mirrorMode: true, gazeLock: false, fingerTracking: false, sensitivity: 1, smoothing: 0.5 },
      handleCapturePose: vi.fn(), faceDetected: false, faceLostLong: true, ...seen,
    });
    render(<StudioVrmPoserPanelBodyD h={h} />);
    return h;
  };
  const COME_CLOSER = "얼굴이 보이지 않아요. 카메라 정면으로 와 주세요";

  it("멀리 서서 얼굴이 인식되지 않아도 몸이 보이면 포즈를 고정하고, 가까이 오라고 하지 않는다", () => {
    const h = openPanel({ bodyDetected: true });
    expect(screen.getByText("몸 감지됨")).toBeTruthy();
    expect(screen.queryByText(COME_CLOSER)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "포즈 고정", hidden: true }));
    expect(h.handleCapturePose).toHaveBeenCalledTimes(1);
  });

  it("얼굴도 몸도 오래 보이지 않으면 카메라 앞으로 오라고 한다", () => {
    openPanel({ bodyDetected: false });
    expect(screen.getByText(COME_CLOSER)).toBeTruthy();
    expect(screen.getByRole("button", { name: "포즈 고정", hidden: true })).toHaveProperty("disabled", true);
  });
});
