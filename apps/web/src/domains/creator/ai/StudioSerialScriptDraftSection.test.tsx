// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioSerialScriptDraftSection } from "./StudioSerialScriptDraftSection";

import type { SerialScriptDraftCompleter, SerialScriptDraftCompletion } from "./serial-script-draft";

import { useI18n } from "@/shared/lib/i18n";

const client = vi.hoisted(() => ({ complete: vi.fn() }));
vi.mock("./serial-script-draft-client", () => ({ completeSerialScriptDraft: client.complete }));

const SCENES = JSON.stringify({
  characterDescription: "",
  scenes: [
    { summary: "황녀가 대공의 성에 도착한다", imagePrompt: "눈 덮인 성문", dialogue: "황녀: 계약대로 왔어요." },
    { summary: "대공이 조건을 말한다", imagePrompt: "어두운 서재", dialogue: "" },
  ],
});
const LINES = ['황녀: "계약대로 왔어요." (황녀가 대공의 성에 도착한다)', "대공이 조건을 말한다"];
const OK: SerialScriptDraftCompletion = { ok: true, data: { content: SCENES, provider: "gemini", model: "gemini-flash" } };

function okCompleter(result: SerialScriptDraftCompletion = OK) {
  return vi.fn<SerialScriptDraftCompleter>(async () => result);
}

/** 실제 호스트처럼 onApplyScript를 받아 대본 상태를 바꾼다. accept=false면 받기만 하고 대본을 바꾸지 않는다. */
function Host({ complete, accept = true, onApply }: {
  readonly complete?: SerialScriptDraftCompleter;
  readonly accept?: boolean;
  readonly onApply: (next: string) => void;
}) {
  const [script, setScript] = useState("기존 대본 첫 줄");
  return (
    <>
      <StudioSerialScriptDraftSection
        scriptInput={script}
        complete={complete}
        onApplyScript={(next) => {
          onApply(next);
          if (accept) setScript(next);
        }}
      />
      <pre data-testid="host-script">{script}</pre>
      <button type="button" onClick={() => setScript((current) => `${current}\n사용자가 고친 줄`)}>
        host-edit
      </button>
    </>
  );
}

function status() {
  return screen.getByTestId("serial-script-draft-status");
}

async function draftFromPlot(plot = "회귀한 황녀의 계약 결혼") {
  fireEvent.change(screen.getByTestId("serial-script-draft-plot"), { target: { value: plot } });
  fireEvent.click(screen.getByTestId("serial-script-draft-generate"));
  await screen.findByTestId("serial-script-draft-preview");
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("콘티 카드의 대본 초안 칸", () => {
  it("줄거리가 없으면 만들 수 없고, 상태 영역은 늘 있고 만들기 단추가 그 영역을 설명으로 가리킨다", () => {
    const onApply = vi.fn();
    render(<Host complete={okCompleter()} onApply={onApply} />);
    const generate = screen.getByTestId("serial-script-draft-generate");
    expect(generate.hasAttribute("disabled")).toBe(true);
    expect(status().getAttribute("role")).toBe("status");
    expect(status().getAttribute("aria-live")).toBe("polite");
    expect(generate.getAttribute("aria-describedby")).toBe(status().id);
    expect(status().textContent).toBe("줄거리를 한 줄 이상 적어 주세요.");
    expect(screen.queryByTestId("serial-script-draft-append")).toBeNull();
    fireEvent.click(generate);
    expect(onApply).not.toHaveBeenCalled();
  });

  it("AI 초안은 미리보기만 하고, 붙이기를 눌러야 기존 대본 끝에 붙는다", async () => {
    const onApply = vi.fn();
    const complete = okCompleter();
    render(<Host complete={complete} onApply={onApply} />);
    await draftFromPlot();

    expect(complete).toHaveBeenCalledTimes(1);
    expect(within(screen.getByTestId("serial-script-draft-preview")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(LINES);
    expect(status().textContent).toBe("초안 2줄을 만들었어요. 아직 대본에는 넣지 않았어요.");
    expect(screen.getByTestId("serial-script-draft-source").textContent).toBe("만든 곳: gemini · gemini-flash");
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByTestId("host-script").textContent).toBe("기존 대본 첫 줄");

    fireEvent.click(screen.getByTestId("serial-script-draft-append"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(`기존 대본 첫 줄\n${LINES.join("\n")}`);
    expect(screen.getByTestId("host-script").textContent).toBe(`기존 대본 첫 줄\n${LINES.join("\n")}`);
    expect(status().textContent).toBe("대본 끝에 2줄을 붙였어요.");
    expect(screen.queryByTestId("serial-script-draft-append")).toBeNull();

    fireEvent.click(screen.getByTestId("serial-script-draft-remove"));
    expect(onApply).toHaveBeenLastCalledWith("기존 대본 첫 줄");
    expect(screen.getByTestId("host-script").textContent).toBe("기존 대본 첫 줄");
    expect(status().textContent).toBe("붙였던 초안을 뺐어요. 대본이 붙이기 전으로 돌아왔어요.");
    expect(screen.queryByTestId("serial-script-draft-remove")).toBeNull();
    expect(screen.getByTestId("serial-script-draft-append")).toBeTruthy();
  });

  it("호스트가 대본을 바꾸지 않으면 붙였다고 말하지 않는다", async () => {
    const onApply = vi.fn();
    render(<Host complete={okCompleter()} accept={false} onApply={onApply} />);
    await draftFromPlot();
    fireEvent.click(screen.getByTestId("serial-script-draft-append"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(status().textContent).toBe("대본에 붙이지 못했어요. 대본은 그대로예요. 붙이기 버튼을 다시 눌러 주세요.");
    expect(screen.queryByTestId("serial-script-draft-remove")).toBeNull();
  });

  it("붙인 뒤 대본이 바뀌면 빼기를 숨기고 사용자의 고친 대본을 건드리지 않는다", async () => {
    const onApply = vi.fn();
    render(<Host complete={okCompleter()} onApply={onApply} />);
    await draftFromPlot();
    fireEvent.click(screen.getByTestId("serial-script-draft-append"));
    fireEvent.click(screen.getByText("host-edit"));
    expect(status().textContent).toBe("붙인 뒤 대본이 바뀌어서 초안 빼기는 쓸 수 없어요. 대본에서 직접 고쳐 주세요.");
    expect(screen.queryByTestId("serial-script-draft-remove")).toBeNull();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("host-script").textContent).toBe(`기존 대본 첫 줄\n${LINES.join("\n")}\n사용자가 고친 줄`);
  });

  it("로그인이 필요하면 안내를 보이고 대본은 그대로 둔다", async () => {
    const onApply = vi.fn();
    const complete = okCompleter({ ok: false, code: "login_required", error: "로그인하면 무료 AI를 쓸 수 있어요." });
    render(<Host complete={complete} onApply={onApply} />);
    fireEvent.change(screen.getByTestId("serial-script-draft-plot"), { target: { value: "줄거리" } });
    fireEvent.click(screen.getByTestId("serial-script-draft-generate"));
    await waitFor(() => expect(status().textContent).toBe("대본 초안을 만들지 못했어요. 대본은 그대로예요. 아래 안내를 확인해 주세요."));
    const notice = document.querySelector("[data-ai-recovery-notice]");
    expect(notice?.getAttribute("data-ai-recovery-notice")).toBe("login_required");
    expect(notice?.textContent).toContain("로그인하면 무료 AI를 쓸 수 있어요.");
    expect(screen.queryByTestId("serial-script-draft-append")).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });

  it("읽을 수 없는 답은 다시 시도를 안내하고, 다시 시도하면 같은 줄거리로 한 번 더 부른다", async () => {
    const complete = okCompleter({ ok: true, data: { content: "장면 없음", provider: "gemini", model: "gemini-flash" } });
    render(<Host complete={complete} onApply={vi.fn()} />);
    fireEvent.change(screen.getByTestId("serial-script-draft-plot"), { target: { value: "줄거리" } });
    fireEvent.click(screen.getByTestId("serial-script-draft-generate"));
    const notice = await screen.findByText("AI 답을 대본 줄로 읽지 못했어요. 대본은 그대로예요. 다시 시도해 주세요.");
    expect(notice.closest("[data-ai-recovery-notice]")?.getAttribute("role")).toBe("alert");
    fireEvent.click(screen.getByRole("button", { name: /다시 시도/u }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
  });

  it("멈추면 늦게 온 결과를 버리고 대본은 그대로 둔다", async () => {
    const onApply = vi.fn();
    let resolveLate: (value: SerialScriptDraftCompletion) => void = () => undefined;
    const complete = vi.fn<SerialScriptDraftCompleter>(() => new Promise((resolve) => {
      resolveLate = resolve;
    }));
    render(<Host complete={complete} onApply={onApply} />);
    fireEvent.change(screen.getByTestId("serial-script-draft-plot"), { target: { value: "줄거리" } });
    fireEvent.click(screen.getByTestId("serial-script-draft-generate"));
    expect(status().textContent).toBe("대본 초안을 만드는 중이에요…");
    expect(screen.getByTestId("serial-script-draft-generate").hasAttribute("disabled")).toBe(true);
    // 장면 코덱을 불러온 뒤에 AI를 부르므로, 요청이 실제로 나간 다음에 멈춘다.
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("serial-script-draft-stop"));
    expect(vi.mocked(complete).mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(status().textContent).toBe("만들기를 멈췄어요. 대본은 그대로예요.");
    await act(async () => {
      resolveLate(OK);
      await Promise.resolve();
    });
    expect(screen.queryByTestId("serial-script-draft-preview")).toBeNull();
    expect(status().textContent).toBe("만들기를 멈췄어요. 대본은 그대로예요.");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("장면 코덱을 불러오는 사이에 멈추면 AI를 부르지 않고 대본은 그대로 둔다", async () => {
    const onApply = vi.fn();
    const complete = okCompleter();
    render(<Host complete={complete} onApply={onApply} />);
    fireEvent.change(screen.getByTestId("serial-script-draft-plot"), { target: { value: "줄거리" } });
    fireEvent.click(screen.getByTestId("serial-script-draft-generate"));
    fireEvent.click(screen.getByTestId("serial-script-draft-stop"));
    expect(status().textContent).toBe("만들기를 멈췄어요. 대본은 그대로예요.");
    // 코덱이 뒤늦게 도착해도 요청은 나가지 않는다.
    await act(async () => {
      await import("../workspace/scenario-scenes");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(complete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("serial-script-draft-preview")).toBeNull();
    expect(status().textContent).toBe("만들기를 멈췄어요. 대본은 그대로예요.");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("대본을 받을 호스트가 없으면 붙이기 대신 복사 안내를 보인다", async () => {
    render(<StudioSerialScriptDraftSection scriptInput="" complete={okCompleter()} />);
    await draftFromPlot();
    expect(screen.queryByTestId("serial-script-draft-append")).toBeNull();
    expect(screen.getByText("이 화면에서는 대본에 붙일 수 없어요. 초안을 직접 복사해서 쓰세요.")).toBeTruthy();
  });

  it("호출자를 주입하지 않으면 누를 때 무료 우선 서버 AI 클라이언트를 불러와 쓴다", async () => {
    client.complete.mockResolvedValue({ ...OK, data: { ...OK.data, provider: "user", model: "my-model" } });
    render(<Host onApply={vi.fn()} />);
    await draftFromPlot();
    expect(client.complete).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("serial-script-draft-source").textContent).toBe("만든 곳: 내 API 키 · my-model");
  });

  it("영어 화면의 고정 문구에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    render(<Host complete={okCompleter()} onApply={vi.fn()} />);
    const section = screen.getByTestId("serial-script-draft-section");
    expect(section.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("serial-script-draft-plot").getAttribute("placeholder")).not.toMatch(/[가-힣]/u);
    await draftFromPlot();
    // 미리보기 줄(AI가 한국어로 쓴 초안)과 줄거리 칸(사용자가 적은 내용)은 고정 문구가 아니라 검사에서 뺀다.
    const fixed = section.cloneNode(true);
    if (!(fixed instanceof HTMLElement)) throw new Error("섹션 복제 실패");
    fixed.querySelector("[data-testid='serial-script-draft-preview']")?.remove();
    fixed.querySelector("[data-testid='serial-script-draft-plot']")?.remove();
    expect(fixed.textContent).not.toMatch(/[가-힣]/u);
    expect(status().textContent).toBe("Lines drafted: 2. Nothing has been added to your script yet.");
  });
});
