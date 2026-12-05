// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAnimFrame } from "../studio-frame-animation";
import { StudioFrameSoundtrackBar } from "./StudioFrameSoundtrackBar";
import { createFrameSoundtrack } from "./studio-frame-soundtrack";

const soundtrack = createFrameSoundtrack({
  label: "발소리",
  mimeType: "audio/mpeg",
  durationMs: 1000,
  dataUrl: "data:audio/mpeg;base64,SUQz",
});

describe("StudioFrameSoundtrackBar", () => {
  afterEach(() => cleanup());

  it("붙은 소리를 끄거나 뺄 수 있다", () => {
    expect(soundtrack.ok).toBe(true);
    if (!soundtrack.ok) return;
    const onSoundtrackChange = vi.fn();
    render(
      <StudioFrameSoundtrackBar
        frames={[createAnimFrame("data:a", "a")]}
        fps={12}
        loop
        soundtrack={soundtrack.soundtrack}
        onSoundtrackChange={onSoundtrackChange}
        onActiveFrameChange={() => undefined}
      />,
    );
    expect(screen.getByTestId("frame-soundtrack-bar").textContent).toContain("발소리");
    fireEvent.click(screen.getByRole("button", { name: "소리 끄기" }));
    expect(onSoundtrackChange).toHaveBeenCalledWith({ ...soundtrack.soundtrack, muted: true });
    fireEvent.click(screen.getByRole("button", { name: "소리 빼기" }));
    expect(onSoundtrackChange).toHaveBeenCalledWith(null);
  });
});
