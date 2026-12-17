// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CutAltTextWorkspace } from "./CutAltTextWorkspace";

const originalLanguage = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: originalLanguage });
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("CutAltTextWorkspace", () => {
  it("컷을 입력하면 완성도와 누락 목록을 보여 준다", async () => {
    const { container } = render(<CutAltTextWorkspace />);

    expect(screen.getByText(/컷을 적으면 완성도와 누락 목록/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /대사 스크립트.*내려받기/ })).toBeNull();
    // 요약 한 줄만 라이브 리전으로 두고, 입력 전에도 자리는 있다.
    const liveRegions = container.querySelectorAll("[aria-live]");
    expect(liveRegions).toHaveLength(1);
    expect(liveRegions[0]?.getAttribute("aria-live")).toBe("polite");
    expect(liveRegions[0]?.textContent).toBe("");
    // 입력칸 설명은 결과 목록이 아니라 형식 안내를 가리킨다.
    const cutInput = screen.getByLabelText(/컷 목록/);
    expect(cutInput.getAttribute("aria-describedby")).toBe("cut-alt-text-format");
    expect(document.getElementById("cut-alt-text-format")?.textContent).toContain(
      "컷 이름 | 대체텍스트",
    );

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: {
        value: [
          "1컷 | 비 오는 골목을 달리는 주인공",
          "2컷 |",
          "3컷 | 짧음",
          "4컷 | (장식)",
        ].join("\n"),
      },
    });

    // 파생 계산은 deferred라 결과가 반영될 때까지 기다린다.
    // 장식 컷을 뺀 3컷 중 2컷에 대체텍스트가 있어 완성도는 67%다.
    const summary = await screen.findByText(
      /전체 4컷 · 완료 1 · 누락 1 · 확인 필요 1 · 완성도 67%/,
    );
    expect(summary.getAttribute("aria-live")).toBe("polite");
    expect(summary.getAttribute("aria-atomic")).toBe("true");
    // 누락 목록과 컷별 결과는 라이브 리전 밖에 있어 입력 중에 읽히지 않는다.
    expect(screen.getByText("대체텍스트 없는 컷: 2컷").closest("[aria-live]")).toBeNull();
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(screen.getByText(/2컷에 대체텍스트가 없어요/)).toBeTruthy();
    expect(screen.getByText(/3컷의 대체텍스트가 2자로 짧아요/)).toBeTruthy();
    expect(screen.getByText("장식 컷")).toBeTruthy();
  });

  it("대사를 입력하면 스크립트 미리보기와 내려받기 버튼이 나온다", async () => {
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: { value: "1컷 | 비 오는 골목을 달리는 주인공" },
    });
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: {
        value: ["1컷 | 주인공 | 늦겠다!", "1컷 | 효과음 | 쏴아", "형식 없는 줄"].join("\n"),
      },
    });

    const downloadButton = await screen.findByRole("button", {
      name: "대사 스크립트 내려받기 (텍스트 파일)",
    });
    // 접근성 이름이 보이는 글자(대사 스크립트 내려받기)로 시작해 음성 제어로도 부를 수 있다.
    expect(downloadButton.textContent).toBe("대사 스크립트 내려받기");
    const preview = screen.getByLabelText("대사 스크립트 미리보기");
    await waitFor(() => expect(preview.textContent).toContain("주인공: 늦겠다!"));
    expect(preview.textContent).toContain("[1컷]");
    expect(preview.textContent).toContain("효과음: 쏴아");
    // 미리보기는 스크롤 영역이라 키보드 포커스를 받을 수 있다.
    expect(preview.tabIndex).toBe(0);
    preview.focus();
    expect(document.activeElement).toBe(preview);
    // 형식 안내는 입력칸 설명으로 연결하고, 형식 오류는 입력 중 끼어들지 않는 status로 알린다.
    expect(screen.getByLabelText(/대사 목록/).getAttribute("aria-describedby")).toBe(
      "dialogue-script-format",
    );
    expect(document.getElementById("dialogue-script-format")?.textContent).toContain(
      "컷 이름 | 화자 | 대사",
    );
    expect(screen.getByText(/건너뛴 대사 1줄/).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("대체텍스트만 있어도 스크립트 컨트롤이 보이고, 넣기 전에는 내려받기가 꺼져 있다", async () => {
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: { value: "1컷 | 비 오는 골목을 달리는 주인공" },
    });

    const includeAltText = (await screen.findByLabelText(
      /스크립트에 대체텍스트도 넣기/,
    )) as HTMLInputElement;
    const download = screen.getByRole("button", {
      name: /대사 스크립트.*내려받기/,
    }) as HTMLButtonElement;
    const preview = screen.getByLabelText("대사 스크립트 미리보기");
    expect(includeAltText.checked).toBe(false);
    expect(preview.textContent).toContain("넣을 내용이 아직 없어요");
    expect(download.disabled).toBe(true);

    fireEvent.click(includeAltText);
    await waitFor(() =>
      expect(preview.textContent).toContain("(대체텍스트) 비 오는 골목을 달리는 주인공"),
    );
    expect(preview.textContent).toContain("[1컷]");
    expect(download.disabled).toBe(false);

    fireEvent.click(includeAltText);
    await waitFor(() => expect(download.disabled).toBe(true));
  });

  it("대사만 있는 컷도 누락 검사에 들어간다", async () => {
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: { value: "5컷 |  | 누구세요?" },
    });

    expect(await screen.findByText("대체텍스트 없는 컷: 5컷")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText("대사 스크립트 미리보기").textContent).toContain(
        "화자 미상: 누구세요?",
      ),
    );
  });

  it("영어 별칭 (decorative)를 장식 컷으로 받고 베타 표기는 반복하지 않는다", async () => {
    render(<CutAltTextWorkspace />);

    // 저장 범위: 계정·게스트 기록으로 남지 않는다고 적는다.
    expect(screen.getByText(/저장하지 않아요/)).toBeTruthy();
    expect(screen.getByText(/계정이나 게스트 기록으로 남지 않아요/)).toBeTruthy();
    expect(screen.queryByText(/베타/)).toBeNull();
    expect(document.getElementById("cut-alt-text-format")?.textContent).toContain(
      "(decorative)",
    );

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: {
        value: ["1컷 | 비 오는 골목을 달리는 주인공", "2컷 | (Decorative)"].join("\n"),
      },
    });

    expect(await screen.findByText("장식 컷")).toBeTruthy();
    expect(screen.getByText("대체텍스트가 없는 컷은 없어요.")).toBeTruthy();
    expect(screen.getByText(/전체 2컷 · 완료 1 · 누락 0/)).toBeTruthy();
  });

  it("영어 화자 종류 토큰을 한국어 토큰과 같은 종류로 나눈다", async () => {
    render(<CutAltTextWorkspace />);

    expect(document.getElementById("dialogue-script-format")?.textContent).toContain(
      "narration·sound-effect·direction",
    );

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: { value: "1컷 | 비 오는 골목을 달리는 주인공" },
    });
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: {
        value: [
          "1컷 | narration | 그날 비가 왔다",
          "1컷 | Sound Effect | 쏴아",
          "1컷 | direction | 문이 열린다",
          "1컷 | stage-direction | 주인공이 돌아본다",
        ].join("\n"),
      },
    });

    const preview = await screen.findByLabelText("대사 스크립트 미리보기");
    await waitFor(() => expect(preview.textContent).toContain("내레이션: 그날 비가 왔다"));
    expect(preview.textContent).toContain("효과음: 쏴아");
    expect(preview.textContent).toContain("(문이 열린다)");
    expect(preview.textContent).toContain("(주인공이 돌아본다)");
    expect(preview.textContent).not.toContain("narration:");
    expect(preview.textContent).not.toContain("direction:");
  });

  it("같은 컷 이름이 겹치면 경고하고 대사는 첫 번째 컷에만 붙는다", async () => {
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: {
        value: ["1컷 | 비 오는 골목을 달리는 주인공", "1컷 | 우산을 펼치는 주인공"].join("\n"),
      },
    });
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: { value: "1컷 | 주인공 | 늦겠다!" },
    });

    expect(await screen.findByText(/같은 컷 이름이 겹쳐요: 1컷/)).toBeTruthy();
    expect(screen.getByText(/대사는 첫 번째 컷에만 붙어요/)).toBeTruthy();
    const preview = screen.getByLabelText("대사 스크립트 미리보기");
    await waitFor(() =>
      expect(preview.textContent?.match(/주인공: 늦겠다!/g)).toHaveLength(1),
    );
  });

  it("결과 목록은 50컷만 그리고 요약은 전체로 계산한다", async () => {
    const { container } = render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: {
        value: Array.from({ length: 60 }, (_, index) => `${index + 1}컷 |`).join("\n"),
      },
    });

    expect(await screen.findByText(/전체 60컷 · 완료 0 · 누락 60/)).toBeTruthy();
    expect(container.querySelectorAll('li[tabindex="-1"]')).toHaveLength(50);
    // 누락 이름 줄도 길이를 제한하고 나머지는 개수로 알린다.
    expect(screen.getByText(/대체텍스트 없는 컷: .* 외 40컷/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /결과 더보기 \(50\/60컷 표시 · 10컷 남음\)/ }));
    expect(container.querySelectorAll('li[tabindex="-1"]')).toHaveLength(60);
    expect(screen.queryByRole("button", { name: /결과 더보기/ })).toBeNull();
    // 더보기 버튼이 사라지므로 새로 펼친 첫 결과로 포커스를 옮긴다.
    expect(document.activeElement?.textContent).toContain("51컷");
  });

  it("컷 이름을 비우면 화면 언어의 기본 라벨을 붙인다", async () => {
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/컷 목록/), {
      target: { value: ["| 비 오는 골목을 달리는 주인공", "|"].join("\n") },
    });

    expect(await screen.findByText("대체텍스트 없는 컷: 2컷")).toBeTruthy();
    expect(screen.getByText("1컷")).toBeTruthy();
    expect(screen.getByText(/전체 2컷 · 완료 1 · 누락 1/)).toBeTruthy();
  });

  it("영어 화면에서는 빈 컷 이름이 Cut 라벨이 된다", async () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<CutAltTextWorkspace />);

    fireEvent.change(screen.getByLabelText(/Cut list/), {
      target: { value: ["| The hero running through a rainy alley", "|"].join("\n") },
    });

    expect(await screen.findByText("Cuts without alt text: Cut 2")).toBeTruthy();
    expect(screen.getByText("Cut 1")).toBeTruthy();
    expect(screen.getByText(/2 cuts · 1 complete · 1 missing/)).toBeTruthy();
  });

  it("내려받기는 앵커를 DOM에 붙여 클릭하고 URL 해제를 늦춘다", async () => {
    const createObjectURL = vi.fn(() => "blob:dialogue-script");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    let anchorInDomAtClick = false;
    let downloadName = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      anchorInDomAtClick = document.body.contains(this);
      downloadName = this.download;
    });

    render(<CutAltTextWorkspace />);
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: { value: "1컷 | 주인공 | 늦겠다!" },
    });
    const download = await screen.findByRole("button", { name: /대사 스크립트.*내려받기/ });
    await waitFor(() => expect((download as HTMLButtonElement).disabled).toBe(false));

    // URL 해제 지연만 가짜 타이머로 확인한다.
    vi.useFakeTimers();
    fireEvent.click(download);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorInDomAtClick).toBe(true);
    expect(downloadName).toBe("대사-스크립트.txt");
    expect(document.querySelector('a[download="대사-스크립트.txt"]')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(30_000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:dialogue-script");
  });
});

describe("CutAltTextWorkspace 내려받기 실패", () => {
  it("내려받기를 시작하지 못하면 조용히 넘기지 않고 알린다", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => { throw new Error("blocked"); }),
    });
    render(<CutAltTextWorkspace />);
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: { value: "1컷 | 주인공 | 늦겠다!" },
    });
    const download = await screen.findByRole("button", { name: /대사 스크립트.*내려받기/ });
    await waitFor(() => expect((download as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(download);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/파일을 내려받지 못했어요/)).toBeTruthy();
  });
});

describe("CutAltTextWorkspace 붙여넣기 상한", () => {
  it("입력칸에 상한이 있고 닿으면 잘림을 알린다", async () => {
    render(<CutAltTextWorkspace />);
    const cutInput = screen.getByLabelText(/컷 목록/) as HTMLTextAreaElement;
    const dialogueInput = screen.getByLabelText(/대사 목록/) as HTMLTextAreaElement;
    expect(cutInput.maxLength).toBe(500_000);
    expect(dialogueInput.maxLength).toBe(500_000);
    expect(screen.queryByText(/500,000자 상한/)).toBeNull();

    fireEvent.change(dialogueInput, { target: { value: "가".repeat(500_000) } });
    expect(await screen.findByText(/500,000자 상한에 닿았어요/)).toBeTruthy();
  });
});

describe("CutAltTextWorkspace 대사 형식 경계", () => {
  it("컷 이름이나 대사 본문이 빈 줄은 건너뛴 줄 수에 함께 센다", async () => {
    render(<CutAltTextWorkspace />);
    fireEvent.change(screen.getByLabelText(/대사 목록/), {
      target: {
        value: ["| 주인공 | 이름 없는 컷 대사", "1컷 | 주인공 |", "1컷 | 주인공 | 늦겠다!"].join(
          "\n",
        ),
      },
    });
    await waitFor(() => expect(screen.getByText(/건너뛴 대사 2줄/)).toBeTruthy());
    const preview = screen.getByLabelText("대사 스크립트 미리보기");
    await waitFor(() => expect(preview.textContent).toContain("주인공: 늦겠다!"));
    expect(preview.textContent).not.toContain("이름 없는 컷 대사");
  });
});
