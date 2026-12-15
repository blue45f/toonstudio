import { describe, expect, it } from "vitest";

import { createAnimFrame } from "../timeline/frame-animation";
import {
  FRAME_SOUNDTRACK_MAX_BYTES,
  createFrameSoundtrack,
  frameIndexForSoundtrackTime,
  readFrameSoundtrack,
  soundtrackLabel,
} from "./studio-frame-soundtrack";

const DATA = "data:audio/mpeg;base64,SUQz";

describe("createFrameSoundtrack", () => {
  it("짧은 소리 파일을 셀 애니메이션에 붙일 수 있는 형태로 만든다", () => {
    const created = createFrameSoundtrack({
      label: "발소리.mp3",
      mimeType: "audio/mpeg",
      durationMs: 2400,
      dataUrl: DATA,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.soundtrack.label).toBe("발소리.mp3");
    expect(created.soundtrack.muted).toBe(false);
    expect(created.soundtrack.durationMs).toBe(2400);
  });

  it("소리 형식이 아니거나 너무 긴 클립은 거절한다", () => {
    expect(createFrameSoundtrack({
      label: "그림",
      mimeType: "image/png",
      durationMs: 1000,
      dataUrl: "data:image/png;base64,AAAA",
    })).toEqual({ ok: false, reason: "mime" });
    expect(createFrameSoundtrack({
      label: "긴 소리",
      mimeType: "audio/mpeg",
      durationMs: 11 * 60 * 1000,
      dataUrl: DATA,
    })).toEqual({ ok: false, reason: "duration" });
    const huge = `data:audio/wav;base64,${"A".repeat(FRAME_SOUNDTRACK_MAX_BYTES * 2)}`;
    expect(createFrameSoundtrack({
      label: "큰 소리",
      mimeType: "audio/wav",
      durationMs: 1000,
      dataUrl: huge,
    })).toEqual({ ok: false, reason: "payload" });
  });

  it("저장된 소리를 다시 읽을 때 음소거만 유지한다", () => {
    const created = createFrameSoundtrack({
      label: "  숨소리\n",
      mimeType: "audio/ogg",
      durationMs: 800.4,
      dataUrl: "data:audio/ogg;base64,T2dn",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const stored = { ...created.soundtrack, muted: true, extra: "nope" };
    expect(readFrameSoundtrack(stored)?.muted).toBe(true);
    expect(readFrameSoundtrack({ ...stored, mimeType: "text/plain" })).toBeNull();
    expect(soundtrackLabel("")).toBe("소리");
  });
});

describe("frameIndexForSoundtrackTime", () => {
  const frames = [
    { ...createAnimFrame("data:a", "a"), durationMs: 500 },
    { ...createAnimFrame("data:b", "b"), durationMs: 500 },
  ];
  const soundtrack = createFrameSoundtrack({
    label: "소리",
    mimeType: "audio/mpeg",
    durationMs: 1000,
    dataUrl: DATA,
  });

  it("소리 위치에 맞춰 셀 인덱스를 고른다", () => {
    expect(soundtrack.ok).toBe(true);
    if (!soundtrack.ok) return;
    expect(frameIndexForSoundtrackTime(frames, 12, false, soundtrack.soundtrack, 100)).toBe(0);
    expect(frameIndexForSoundtrackTime(frames, 12, false, soundtrack.soundtrack, 700)).toBe(1);
    expect(frameIndexForSoundtrackTime(frames, 12, false, { ...soundtrack.soundtrack, muted: true }, 700)).toBeNull();
  });
});
