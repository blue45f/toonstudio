// @vitest-environment jsdom
import { deflateRawSync } from "node:zlib";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  validateMotionEpisode,
  type MotionEpisode,
} from "./motion-webtoon-model";
import { emitSession, getAuthSession, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { StudioScenarioNodeWorkbench } from "./StudioScenarioNodeWorkbench";

const initialSession = getAuthSession();
const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
function authenticate(actor: string, generation: number): void {
  emitSession({ user: { id: actor }, token: null });
  useApp.setState({ userId: actor, authGeneration: initialAuth.authGeneration + generation, sessionToken: null });
}
function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? 0xedb8_8320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function makeDocxBytes(ooxml: string): Uint8Array {
  const enc = new TextEncoder();
  const pathBytes = enc.encode("word/document.xml");
  const raw = enc.encode(ooxml);
  const payload = new Uint8Array(deflateRawSync(raw));
  const sum = crc32(raw);

  const lh = new Uint8Array(30 + pathBytes.byteLength);
  const lv = new DataView(lh.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, 0x0800, true);
  lv.setUint16(8, 8, true);
  lv.setUint32(14, sum, true);
  lv.setUint32(18, payload.byteLength, true);
  lv.setUint32(22, raw.byteLength, true);
  lv.setUint16(26, pathBytes.byteLength, true);
  lh.set(pathBytes, 30);

  const chOffset = lh.byteLength + payload.byteLength;
  const ch = new Uint8Array(46 + pathBytes.byteLength);
  const cv = new DataView(ch.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0x0800, true);
  cv.setUint16(10, 8, true);
  cv.setUint32(16, sum, true);
  cv.setUint32(20, payload.byteLength, true);
  cv.setUint32(24, raw.byteLength, true);
  cv.setUint16(28, pathBytes.byteLength, true);
  cv.setUint32(42, 0, true);
  ch.set(pathBytes, 46);

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, ch.byteLength, true);
  ev.setUint32(16, chOffset, true);

  const out = new Uint8Array(chOffset + ch.byteLength + eocd.byteLength);
  out.set(lh, 0);
  out.set(payload, lh.byteLength);
  out.set(ch, chOffset);
  out.set(eocd, chOffset + ch.byteLength);
  return out;
}

describe("StudioScenarioNodeWorkbench (5-module Scenario Node Graph & Motion Webtoon Bridge)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    emitSession(null);
  });

  afterEach(() => {
    cleanup();
    emitSession(initialSession);
    useApp.setState(initialAuth);
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it.each(["account-switch", "same-actor-auth"] as const)("실제 작업대 %s에서 미확정 본문을 유지하고 이전 계정 본문을 전환 프레임에 표시하지 않는다", async (transition) => {
    authenticate("actor-a", 1);
    let finishPosted: ((value: boolean) => void) | undefined;
    const posted = new Promise<boolean>((resolve) => { finishPosted = resolve; });
    deviceCompareAndSet.mockResolvedValue(false).mockImplementationOnce(() => posted);
    const otherAccountCommits: string[] = [];
    render(<Profiler id="scenario" onRender={() => {
      if (getAuthUserId() !== "actor-b") return;
      const controls = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea")].map((node) => node.value).join(" ");
      otherAccountCommits.push(`${document.body.textContent} ${controls}`);
    }}><StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} /></Profiler>);
    await waitFor(() => expect(screen.getByLabelText("작품 제목").matches(":disabled")).toBe(false));
    fireEvent.change(screen.getByLabelText("작품 제목"), { target: { value: "A의 첫 저장 대기 본문" } });
    await waitFor(() => expect(deviceCompareAndSet).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText("작품 제목"), { target: { value: "A에서만 복구할 비공개 최신 원고" } });
    act(() => { authenticate(transition === "account-switch" ? "actor-b" : "actor-a", 2); });
    await waitFor(() => expect(screen.getByLabelText("작품 제목").matches(":disabled")).toBe(false));
    if (transition === "account-switch") {
      expect(otherAccountCommits.length).toBeGreaterThan(0);
      expect(otherAccountCommits.every((text) => !text.includes("A에서만 복구할") && !text.includes("A의 첫 저장"))).toBe(true);
      expect((screen.getByLabelText("작품 제목") as HTMLInputElement).value).not.toContain("A에서만 복구할");
      expect(screen.getByText(/다른 계정에 저장을 확인하지 못한 편집본/u)).toBeTruthy();
    }
    await act(async () => { if (!finishPosted) throw new Error("저장 요청이 시작되지 않았어요."); finishPosted(false); });
    if (transition === "account-switch") act(() => { authenticate("actor-a", 3); });
    await waitFor(() => expect((screen.getByLabelText("작품 제목") as HTMLInputElement).value).toBe("A에서만 복구할 비공개 최신 원고"));
    await waitFor(() => expect(screen.getByText(/기기 저장을 완료하지 못했어요/u)).toBeTruthy());
    expect(await scenarioTestDatabase().kvGet("studio-scenario-node-drafts", JSON.stringify(["actor-b"]))).toBeNull();
    expect(await scenarioTestDatabase().kvGet("studio-scenario-node-drafts", JSON.stringify(["actor-a"]))).toBeNull();
  });

  it("renders 3 initial scene nodes, applies scoped AI chat to Scene 3 without altering Scene 1/2 or dialogue, and bridges into a valid MotionEpisode", () => {
    const openDraft = vi.fn<(episode: MotionEpisode) => void>();
    render(<StudioScenarioNodeWorkbench onOpenDraft={openDraft} />);

    fireEvent.click(screen.getByText("장면 한눈에"));
    expect(screen.getByText("장면 한눈에").closest("details")?.open).toBe(true);
    expect(screen.getByTestId("scenario-scene-node-1")).toBeTruthy();
    expect(screen.getByTestId("scenario-scene-node-2")).toBeTruthy();
    expect(screen.getByTestId("scenario-scene-node-3")).toBeTruthy();

    const scene1DialogueBefore = screen.getByTestId(
      "scene-node-dialogue-1"
    ).textContent;
    const scene2MoodBefore =
      screen.getByTestId("scene-node-mood-2").textContent;
    const scene3DialogueBefore = screen.getByTestId(
      "scene-node-dialogue-3"
    ).textContent;

    const chatInput = screen.getByTestId("scenario-scoped-chat-input");
    fireEvent.change(chatInput, {
      target: {
        value:
          "3씬 배경 밤으로 바꿔줘, 좀 더 어둡고 불안한 느낌으로, 대사는 그대로",
      },
    });
    fireEvent.click(screen.getByTestId("scenario-scoped-chat-submit"));

    expect(
      screen.getByTestId("scenario-chat-mutation-badge").textContent
    ).toContain("수정 완료 · 씬 3");
    expect(screen.getByTestId("scene-node-mood-3").textContent).toContain(
      "어둡고 불안한"
    );
    // Scene 1, Scene 2, and Scene 3 dialogue are 100% preserved
    expect(screen.getByTestId("scene-node-dialogue-1").textContent).toBe(
      scene1DialogueBefore
    );
    expect(screen.getByTestId("scene-node-mood-2").textContent).toBe(
      scene2MoodBefore
    );
    expect(screen.getByTestId("scene-node-dialogue-3").textContent).toBe(
      scene3DialogueBefore
    );

    // 1-click bridge to Motion Webtoon timeline
    fireEvent.click(screen.getByTestId("scenario-quick-open-timeline-btn"));
    const episode = openDraft.mock.calls[0]?.[0];
    if (!episode) throw new Error("타임라인 전달 결과가 없어요.");
    expect(episode.cuts).toHaveLength(3);
    expect(validateMotionEpisode(episode)).toEqual([]);
  });

  it("uploads a real Word .docx screenplay file, switches .ton style in Writer, exports ComfyUI JSON in Conti, and cycles Retake (◀/▶) in Director", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-export");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const downloads: { readonly href: string; readonly filename: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ href: this.href, filename: this.download });
    });

    const onOpenDraft = vi.fn();
    render(<StudioScenarioNodeWorkbench onOpenDraft={onOpenDraft} />);

    // 02 Project: analyze synopsis + upload binary Word .docx
    fireEvent.click(screen.getByTestId("scenario-analyze-synopsis-btn"));
    fireEvent.click(screen.getByText("세계관·등장인물"));
    expect(
      screen.getByTestId("scenario-treatment-result").textContent
    ).toContain("[기]");

    const docxBytes = makeDocxBytes(`<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>S#1. 옥상 정원 (밤)</w:t></w:r></w:p>
          <w:p><w:r><w:t>하린이 난간 너머 도시 불빛을 내려다본다.</w:t></w:r></w:p>
          <w:p><w:r><w:t>하린: &quot;워드 파일 그대로 올렸는데 씬이 나뉘었어.&quot;</w:t></w:r></w:p>
          <w:p><w:r><w:t>S#2. 지하 편집실 (실내)</w:t></w:r></w:p>
          <w:p><w:r><w:t>민재: &quot;이제 바로 콘티와 리테이크로 넘어가자.&quot;</w:t></w:r></w:p>
        </w:body>
      </w:document>`);

    const docxFile = new File(
      [docxBytes.slice().buffer],
      "harin-episode.docx",
      {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }
    );
    fireEvent.change(screen.getByLabelText("시나리오 파일 가져오기"), {
      target: { files: [docxFile] },
    });

    await waitFor(() => {
      expect(
        screen.getByTestId("scenario-workbench-status").textContent
      ).toContain("총 2개 씬");
    });
    fireEvent.click(screen.getByText("장면 한눈에"));
    expect(screen.getByTestId("scene-node-dialogue-1").textContent).toContain(
      "하린:"
    );

    // 03 Writer: select lyrical .ton profile and run sequential batch generation
    fireEvent.click(screen.getByTestId("scenario-tab-writer"));
    fireEvent.change(screen.getByTestId("writer-tone-select"), {
      target: { value: "ton-romance-lyrical" },
    });
    fireEvent.click(screen.getByTestId("writer-batch-generate-btn"));
    const beat1 = screen.getByTestId("writer-beat-prose-1");
    if (!(beat1 instanceof HTMLTextAreaElement))
      throw new Error("본문 입력란을 찾지 못했어요.");
    expect(beat1.value).toContain("옥상 정원");

    // 04 Conti: change camera rule, batch generate, export ComfyUI JSON
    fireEvent.click(screen.getByTestId("scenario-tab-conti"));
    fireEvent.change(screen.getByTestId("conti-camera-select"), {
      target: { value: "extreme-closeup" },
    });
    fireEvent.click(screen.getByTestId("conti-batch-generate-btn"));
    fireEvent.click(screen.getByTestId("conti-export-comfy-btn"));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(downloads[0]).toMatchObject({ href: "blob:test-export", filename: expect.stringMatching(/-sdxl-base\.json$/u) });

    // 05 Director: generate Retake, toggle ◀ / ▶, check yield %, open in timeline
    fireEvent.click(screen.getByTestId("scenario-tab-director"));
    expect(screen.getByTestId("director-retake-indicator-1").textContent).toBe(
      "테이크 1 / 1"
    );
    expect(screen.getByTestId("director-yield-badge").textContent).toContain(
      "100%"
    );

    fireEvent.click(screen.getByTestId("director-retake-add-1"));
    expect(screen.getByTestId("director-retake-indicator-1").textContent).toBe(
      "테이크 2 / 2"
    );
    expect(screen.getByTestId("director-yield-badge").textContent).toContain(
      "66.7%"
    );

    fireEvent.click(screen.getByTestId("director-retake-prev-1"));
    expect(screen.getByTestId("director-retake-indicator-1").textContent).toBe(
      "테이크 1 / 2"
    );

    fireEvent.click(screen.getByTestId("director-retake-next-1"));
    expect(screen.getByTestId("director-retake-indicator-1").textContent).toBe(
      "테이크 2 / 2"
    );

    fireEvent.click(screen.getByTestId("director-open-motion-timeline-btn"));
    expect(onOpenDraft).toHaveBeenCalledTimes(1);
  });

  it("edits one selected scene at a time and preserves its prose when moving between scene and module views", () => {
    render(<StudioScenarioNodeWorkbench onOpenDraft={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "대본" }));
    expect(screen.getAllByRole("textbox", { name: /소설 비트 본문/ })).toHaveLength(1);
    const sceneOne = screen.getByTestId("writer-beat-prose-1") as HTMLTextAreaElement;
    fireEvent.change(sceneOne, { target: { value: "첫 장면을 직접 다듬은 문장" } });
    fireEvent.change(screen.getByRole("combobox", { name: "장면" }), { target: { value: "2" } });
    expect(screen.queryByTestId("writer-beat-prose-1")).toBeNull();
    expect(screen.getByTestId("writer-beat-prose-2")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "영상" }));
    expect(screen.getByTestId("director-retake-add-2")).toBeTruthy();
    expect(screen.queryByTestId("director-retake-add-1")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "장면" }), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("tab", { name: "대본" }));
    expect((screen.getByTestId("writer-beat-prose-1") as HTMLTextAreaElement).value).toBe("첫 장면을 직접 다듬은 문장");
  });
});
