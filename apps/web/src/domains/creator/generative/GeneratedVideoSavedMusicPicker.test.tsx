// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultMusicBrief, MUSIC_TERMS_URL, type MusicTrackMetadata } from "@toonstudio/contracts/studio-music";
import { GeneratedVideoSavedMusicPicker } from "./GeneratedVideoSavedMusicPicker";

const mock = vi.hoisted(() => ({ owner: "owner", revision: 1, listeners: new Set<() => void>(), list: vi.fn<(ownerId: string) => Promise<MusicTrackMetadata[]>>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => mock.owner, getAuthSessionRevision: () => mock.revision, listeners: mock.listeners }));
vi.mock("../music/studio-music-library", () => ({ listMusicTrackMetadata: mock.list }));
const scope = { ownerId: "owner", projectId: "project" };
const track = (): MusicTrackMetadata => ({ id: "00000000-0000-4000-8000-000000000001", provider: "elevenlabs", model: "music_v1", format: "mp3_44100_128", createdAt: "2026-12-09T00:00:00.000Z", termsUrl: MUSIC_TERMS_URL, brief: { ...defaultMusicBrief(), title: "저장한 원본 음악", rightsConfirmed: true } });
beforeEach(() => { mock.owner = "owner"; mock.revision = 1; mock.list.mockReset(); mock.list.mockResolvedValue([track()]); });
afterEach(() => { cleanup(); mock.listeners.clear(); });
describe("영상에서 현재 계정의 저장 음악 선택", () => {
  it("목록만 읽고 선택한 원본 ID를 명시적인 추가 버튼으로 전달한다", async () => {
    const onAdd = vi.fn(); render(<GeneratedVideoSavedMusicPicker scope={scope} startSec={2} disabled={false} onAdd={onAdd} />);
    await screen.findByRole("option", { name: /저장한 원본 음악/u }); expect(mock.list).toHaveBeenCalledExactlyOnceWith("owner"); expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("저장한 음악 선택"), { target: { value: track().id } });
    fireEvent.click(screen.getByRole("button", { name: "선택한 음악 추가" })); expect(onAdd).toHaveBeenCalledExactlyOnceWith({ kind: "saved-music", id: track().id, startSec: 2 });
    expect(screen.getByRole("link", { name: "음악 제작실 새 창에서 열기" }).getAttribute("href")).toBe("/studio/assets/audio?workId=project");
  });
  it("렌더 전 계정 변경이나 같은 계정 재로그인 후의 오래된 선택을 거부한다", async () => {
    const onAdd = vi.fn(); render(<GeneratedVideoSavedMusicPicker scope={scope} startSec={0} disabled={false} onAdd={onAdd} />);
    await screen.findByRole("option", { name: /저장한 원본 음악/u }); fireEvent.change(screen.getByLabelText("저장한 음악 선택"), { target: { value: track().id } });
    mock.owner = "another"; mock.revision++; fireEvent.click(screen.getByRole("button", { name: "선택한 음악 추가" })); expect(onAdd).not.toHaveBeenCalled();
    mock.owner = "owner"; mock.revision++; fireEvent.click(screen.getByRole("button", { name: "선택한 음악 추가" })); expect(onAdd).not.toHaveBeenCalled();
    await act(async () => { for (const listener of mock.listeners) listener(); });
  });
  it("읽기 실패를 안내하고 명시 재시도로 빈 목록을 확인한다", async () => {
    mock.list.mockRejectedValueOnce(new Error("저장소 읽기 실패")).mockResolvedValueOnce([]);
    render(<GeneratedVideoSavedMusicPicker scope={scope} startSec={0} disabled={false} onAdd={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toBe("저장소 읽기 실패");
    fireEvent.click(screen.getByRole("button", { name: "음악 목록 다시 읽기" })); await screen.findByText("이 계정에 저장한 음악이 없어요.");
    expect(screen.queryByRole("alert")).toBeNull(); expect(screen.getByRole<HTMLButtonElement>("button", { name: "선택한 음악 추가" }).disabled).toBe(true);
  });
});
