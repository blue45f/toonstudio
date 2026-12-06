// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMannequinHandReplaceDrop } from "./StudioMannequinHandReplaceDrop";

describe("StudioMannequinHandReplaceDrop", () => {
  afterEach(() => cleanup());

  it("손 모델을 고르면 주인공의 양손이 바뀐다", () => {
    const setFingerCurls = vi.fn();
    const setJointRotation = vi.fn();
    render(
      <StudioMannequinHandReplaceDrop
        scene={{ setFingerCurls, setJointRotation }}
      />,
    );
    fireEvent.change(screen.getByLabelText("바꿀 손 모델"), { target: { value: "point" } });
    fireEvent.click(screen.getByRole("button", { name: "양손 교체" }));
    expect(setFingerCurls.mock.calls.map((call) => call[0])).toEqual(["left", "right"]);
    expect(setJointRotation).toHaveBeenCalled();
  });
});
