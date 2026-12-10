// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunityCaptionDraft } from "./CommunityCaptionDraft";
import { buildCaptionDraft, prepareCaptionWave } from "./community-caption-draft";

const fixture = vi.hoisted(() => {
  const connection = { id: "service", baseUrl: "https://api.groq.com/openai/v1", apiKey: "test-token", enabled: true };
  const snapshot = { configuration: { connections: [connection] }, revision: 0 };
  const transcript = { segments: [{ startSeconds: 0.125, endSeconds: 1.45, text: "처음 <음성>" }] };
  const call = vi.fn(async (_file: File, _options: { signal: AbortSignal }) => transcript);
  return { actor: "A", connection, snapshot, transcript, call, route: { ...connection } };
});
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../components/community-draft-scope", () => ({
  getCommunityActorKey: () => fixture.actor, useCommunityActorKey: () => fixture.actor,
}));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => fixture.snapshot, getUserAiSnapshot: () => fixture.snapshot,
}));
vi.mock("@/domains/creator/public/transcription", () => ({
  resolveGroqTranscriptionRoute: () => fixture.route,
  transcribeAudioFileWithGroq: fixture.call,
}));
const video = {
  id: "49168244-6dfa-4392-bddf-bf9b7ffa1a1d", fileName: "둘째.장면.webm", contentType: "video/webm" as const,
  byteLength: 8, expiresAt: "2099-02-01T00:00:00.000Z",
};
const attach = vi.fn((_file: File) => true);
const editing = vi.fn();
const panel = () => <MemoryRouter>
  <CommunityCaptionDraft video={video} disabled={false} onAttach={attach} onEditing={editing} />
</MemoryRouter>;

function audio(invalid = false) {
  const buffer = new ArrayBuffer(60);
  const v = new DataView(buffer);
  v.setUint32(0, 0x52494646);
  v.setUint32(4, 52, true);
  v.setUint32(8, 0x57415645);
  v.setUint32(12, 0x666d7420);
  v.setUint32(16, 16, true);
  v.setUint16(20, invalid ? 3 : 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  v.setUint32(36, 0x4c495354);
  v.setUint32(40, 4, true);
  v.setUint32(44, 0x4e414d45);
  v.setUint32(48, 0x64617461);
  v.setUint32(52, 4, true);
  v.setInt16(56, 1234, true);
  v.setInt16(58, -789, true);
  const file = new File([buffer], "개인-녹음.wav", { type: "audio/wav" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => buffer });
  return file;
}

function read(file: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result && typeof reader.result !== "string") resolve(reader.result);
      else reject(new Error("missing bytes"));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function open() {
  const view = render(panel());
  fireEvent.click(screen.getByText(/음성으로 자막 초안 만들기/u));
  return view;
}
function choose(file = audio()) {
  fireEvent.change(screen.getByLabelText(/음성 파일 ·/u), { target: { files: [file] } });
}
function consent() { fireEvent.click(screen.getByLabelText(/사용 권한/u)); }
function send() { fireEvent.click(screen.getByText("Groq에 음성 보내기")); }

beforeEach(() => {
  vi.clearAllMocks();
  fixture.connection.enabled = true;
  fixture.route.baseUrl = fixture.connection.baseUrl;
  fixture.actor = "A";
  fixture.snapshot.revision = 1;
});
afterEach(cleanup);

describe("그룹 영상의 자막 초안", () => {
  it("PCM 검증 후 원본 이름과 부가 정보가 빠진 새 파일을 만든다", async () => {
    const file = await prepareCaptionWave(audio());
    expect(file.name).toBe("speech.wav");
    expect(file.size).toBe(48);
    const bytes = new DataView(await read(file));
    expect(bytes.getUint32(4, true)).toBe(40);
    expect(bytes.getUint32(36)).toBe(0x64617461);
    expect(bytes.getInt16(44, true)).toBe(1234);
    expect(bytes.getInt16(46, true)).toBe(-789);
    await expect(prepareCaptionWave(audio(true))).rejects.toThrow();
    await expect(prepareCaptionWave(new File(["bad"], "movie.mp4"))).rejects.toThrow();
  });

  it("키가 있는 연결이 없으면 음성 선택 없이 설정으로 안내한다", () => {
    fixture.connection.enabled = false;
    open();
    expect(screen.getByText(/내 Groq 키 등록하기/u).getAttribute("href")).toBe("/settings/ai");
    expect(screen.queryByLabelText(/음성 파일 ·/u)).toBeNull();
    expect(fixture.call).not.toHaveBeenCalled();
  });

  it("Groq 호스트라도 다른 경로를 고른 경우 전송하지 않는다", async () => {
    fixture.route.baseUrl = "https://api.groq.com/other";
    open(); choose(); consent(); send();
    await screen.findByRole("alert");
    expect(fixture.call).not.toHaveBeenCalled();
  });

  it("선택·동의·전송·검토·첨부를 분리하고 검토한 WebVTT만 넘긴다", async () => {
    open();
    choose();
    send();
    expect(fixture.call).not.toHaveBeenCalled();
    consent();
    choose();
    send();
    expect(fixture.call).not.toHaveBeenCalled();
    consent();
    send();
    send();
    const edit = await screen.findByLabelText(/WebVTT 자막 검토/u);
    expect(fixture.call).toHaveBeenCalledTimes(1);
    expect(fixture.call.mock.calls[0]?.[0].name).toBe("speech.wav");
    expect(attach).not.toHaveBeenCalled();
    expect(edit.textContent).toContain("00:00:00.125 --> 00:00:01.450\n처음 &lt;음성&gt;");
    fireEvent.change(edit, { target: { value: "" } });
    fireEvent.click(screen.getByText("검토한 자막 첨부"));
    expect(attach).not.toHaveBeenCalled();
    const approved = "WEBVTT\n\n00:00.200 --> 00:00.800\n수정했어요.";
    fireEvent.change(edit, { target: { value: approved } });
    fireEvent.click(screen.getByText("검토한 자막 첨부"));
    expect(attach).toHaveBeenCalledOnce();
    const [caption] = attach.mock.calls[0];
    expect(caption.name).toBe("둘째.장면.vtt");
    expect(caption.type).toBe("text/vtt");
    expect(new TextDecoder().decode(await read(caption))).toBe(approved);
  });

  it("검토 중 게시를 보류하고 큐가 첨부를 거절해도 수정본을 유지한다", async () => {
    attach.mockReturnValueOnce(false);
    open(); choose(); consent(); send();
    const edit = await screen.findByLabelText(/WebVTT 자막 검토/u);
    const revised = "WEBVTT\n\n00:00.200 --> 00:00.800\n다시 수정했어요.";
    fireEvent.change(edit, { target: { value: revised } });
    fireEvent.click(screen.getByText("검토한 자막 첨부"));
    expect(edit).toHaveProperty("value", revised);
    expect(editing).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("alert").textContent).toContain("자막은 이 화면에");
    fireEvent.click(screen.getByText("검토한 자막 첨부"));
    expect(attach).toHaveBeenCalledTimes(2);
    expect(fixture.call).toHaveBeenCalledOnce();
    expect(editing).toHaveBeenLastCalledWith(false);
  });

  it.each(["actor", "settings", "cancel", "unmount"])("%s 변경 후 늦은 응답을 폐기한다", async (action) => {
    const wait = Promise.withResolvers<typeof fixture.transcript>();
    fixture.call.mockReturnValueOnce(wait.promise);
    const view = open();
    choose(); consent(); send();
    await waitFor(() => expect(fixture.call).toHaveBeenCalledOnce());
    if (action === "actor") fixture.actor = "B";
    if (action === "settings") fixture.snapshot.revision++;
    if (action === "unmount") view.unmount();
    else if (action === "cancel") fireEvent.click(screen.getByText("전사 중단"));
    else view.rerender(panel());
    expect(fixture.call.mock.calls[0]?.[1].signal.aborted).toBe(true);
    await act(async () => { wait.resolve(fixture.transcript); await wait.promise; });
    expect(screen.queryByLabelText(/WebVTT 자막 검토/u)).toBeNull();
    expect(attach).not.toHaveBeenCalled();
  });

  it("잘못된 오디오는 보내지 않으며 오류 후 재동의를 받는다", async () => {
    open(); choose(audio(true)); consent(); send();
    await screen.findByRole("alert");
    send();
    expect(fixture.call).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/사용 권한/u)).toHaveProperty("checked", false);
  });

  it("잘못된 시간, 키 유출, 빈 결과를 거부한다", () => {
    const one = fixture.transcript.segments[0];
    for (const segments of [[], [{ ...one, startSeconds: 2 }], [{ ...one, endSeconds: NaN }], [{ ...one, text: "test-token" }]]) {
      expect(() => buildCaptionDraft(segments, "test-token")).toThrow();
    }
  });
});
