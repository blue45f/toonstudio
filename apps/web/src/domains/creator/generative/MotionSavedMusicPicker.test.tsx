// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultMusicBrief, MUSIC_TERMS_URL, type MusicTrackMetadata } from "@toonstudio/contracts/studio-music";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { MotionSavedMusicPicker } from "./MotionSavedMusicPicker";

const mock = vi.hoisted(() => ({ owner: "owner", revision: 0, listeners: new Set<() => void>(), read: vi.fn(), list: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => mock.owner, getAuthSessionRevision: () => mock.revision, listeners: mock.listeners }));
vi.mock("../music/studio-music-library", () => ({ listMusicTrackMetadata: mock.list, readMusicTrack: mock.read }));
const bytes = new Uint8Array([73, 68, 51, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
const metadata: MusicTrackMetadata = {
  id: "00000000-0000-4000-8000-000000000001", provider: "elevenlabs", model: "music_v1", format: "mp3_44100_128",
  createdAt: "2026-12-09T00:00:00.000Z", termsUrl: MUSIC_TERMS_URL, sha256: sha256HexPortable(bytes),
  brief: { ...defaultMusicBrief(), title: "미공개 작품명", rightsConfirmed: true },
};
function audio(data = bytes) {
  const blob = new Blob([data], { type: "audio/mpeg" });
  return Object.assign(blob, { arrayBuffer: async () => data.slice().buffer });
}
const saved = { metadata, audio: audio(), ownerId: "owner" };
beforeEach(() => {
  mock.owner = "owner"; mock.revision = 0;
  mock.list.mockReset().mockResolvedValue([metadata]);
  mock.read.mockReset().mockResolvedValue(saved);
});
afterEach(() => { cleanup(); mock.listeners.clear(); });
async function choose() {
  const upload = vi.fn();
  const panel = render(<MotionSavedMusicPicker disabled={false} onUpload={upload} projectId="episode" />);
  expect(mock.list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "내 음악 보관함 열기" }));
  await screen.findByRole("option", { name: /미공개 작품명/u });
  fireEvent.change(screen.getByLabelText("저장한 음원"), { target: { value: metadata.id } });
  expect(mock.read).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
  const button = screen.getByRole("button", { name: "선택한 음원 업로드" });
  return { upload, button, panel };
}

describe("영상 제작에 보관 음원을 명시 전송", () => {
  it("선택한 파일만 확인해 제목 없는 파일명으로 한 번 전달한다", async () => {
    const { upload, button } = await choose();
    fireEvent.click(button); fireEvent.click(button);
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(mock.read).toHaveBeenCalledExactlyOnceWith("owner", metadata.id);
    expect(upload.mock.calls[0]?.[0]).toMatchObject({ name: "music.mp3", type: "audio/mpeg", size: bytes.length });
  });
  it.each(["owner", "revision", "project", "unmount"])("원본 조회 중 %s 변경 시 전송하지 않는다", async (change) => {
    const { upload, button, panel } = await choose();
    const loading = Promise.withResolvers<typeof saved>();
    mock.read.mockReturnValue(loading.promise);
    fireEvent.click(button);
    await waitFor(() => expect(mock.read).toHaveBeenCalledTimes(1));
    if (change === "owner") mock.owner = "other";
    if (change === "revision") mock.revision++;
    if (change === "project") panel.rerender(<MotionSavedMusicPicker disabled={false} onUpload={upload} projectId="other" />);
    if (change === "unmount") panel.unmount();
    await act(async () => { loading.resolve(saved); await loading.promise; });
    expect(upload).not.toHaveBeenCalled();
  });
  it.each([null, { ...saved, ownerId: "another" }, { ...saved, metadata: { ...metadata, id: "other" } },
    { ...saved, audio: audio(new Uint8Array([31, 2])) }, { ...saved, audio: audio(new Uint8Array(0)) },
    { ...saved, audio: new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: "audio/mpeg" }) },
  ])("누락·바뀐 원본·잘못된 크기를 거부한다 %#", async (track) => {
    mock.read.mockResolvedValue(track); const { upload, button } = await choose();
    fireEvent.click(button); await screen.findByRole("alert");
    expect(upload).not.toHaveBeenCalled();
  });
});
