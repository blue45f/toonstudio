// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioExportBasicOptions } from "./StudioExportBasicOptions";
import { StudioExportPrimaryActionBar } from "./StudioExportPrimaryActionBar";

// 파일·클립보드 경계만 대체한다. 실제 UI·접기·요약·포커스 구현은 그대로 렌더한다.
vi.mock("./studio-export", () => ({
  EXPORT_FORMATS: ["png", "jpg", "webp"], EXPORT_SCALES: [1, 2, 3],
  exportFormatLabel: (format: string) => format === "jpg" ? "JPG" : format === "webp" ? "WebP" : "PNG",
  canCopyImageToClipboard: () => true,
}));

type Props = ComponentProps<typeof StudioExportBasicOptions> & { onDownloadCurrentPage?: () => void };
function props(overrides: Partial<Props> = {}): Props {
  return {
    canvasWidth: 800, canvasHeight: 1200, exportScale: 2, exportFormat: "png", exportTransparent: false,
    watermark: { enabled: false, text: "", position: "br", opacity: 0.55, size: 0.028 },
    isExporting: false, busy: false,
    setExportScale: vi.fn(), setExportFormat: vi.fn(), setExportTransparent: vi.fn(), setExportPresetId: vi.fn(),
    setWatermark: vi.fn(), onCopyToClipboard: vi.fn(), onDownloadCurrentPage: vi.fn(), ...overrides,
  };
}
/** 내보내기 패널과 같은 조립: 첫 화면 설정 + 시트 바닥 내려받기 행동 줄. */
function Sheet({ onDownloadCurrentPage, ...configuration }: Props) {
  const downloadRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <StudioExportBasicOptions {...configuration} downloadRef={onDownloadCurrentPage ? downloadRef : undefined} />
      {onDownloadCurrentPage ? <StudioExportPrimaryActionBar exportFormat={configuration.exportFormat} exportTransparent={configuration.exportTransparent}
        activePage={configuration.activePage} isExporting={configuration.isExporting} locked={configuration.busy || configuration.isExporting}
        buttonRef={downloadRef} onDownload={onDownloadCurrentPage} /> : null}
    </>
  );
}
function openAppearance(container: HTMLElement): HTMLDetailsElement {
  const details = appearance(container);
  const toggle = details.querySelector(":scope > summary");
  if (!(toggle instanceof HTMLElement)) throw new Error("배경·서명 펼침 누락");
  fireEvent.click(toggle);
  return details;
}
function appearance(container: HTMLElement): HTMLDetailsElement {
  const element = container.querySelector('[data-studio-export-section="appearance"]');
  if (!(element instanceof HTMLDetailsElement)) throw new Error("배경·서명 설정 누락");
  return element;
}
function summary(container: HTMLElement): HTMLElement {
  const element = container.querySelector("[data-studio-export-output-summary]");
  if (!(element instanceof HTMLElement)) throw new Error("출력 요약 누락");
  return element;
}
function openScale(container: HTMLElement): void {
  const manual = container.querySelector('[data-studio-export-manual="true"]');
  if (!(manual instanceof HTMLDetailsElement)) throw new Error("직접 고르기 펼침 누락");
  if (!manual.open) {
    const toggle = manual.querySelector(":scope > summary");
    if (!(toggle instanceof HTMLElement)) throw new Error("직접 고르기 요약 누락");
    fireEvent.click(toggle);
  }
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("모바일에서도 예측할 수 있는 이미지 내려받기", () => {
  it("상세 설정은 접고 실제 선택 형식·크기·배경·서명을 먼저 보여준 뒤 바닥 행동 줄에 내려받기를 둔다", () => {
    const { container } = render(<Sheet {...props()} />);
    expect(appearance(container).open).toBe(false);
    expect(summary(container).textContent).toContain("PNG · 1600 × 2400 px");
    expect(summary(container).textContent).toContain("배경 유지");
    expect(summary(container).textContent).toContain("사용 안 함");
    const download = screen.getByRole("button", { name: "PNG로 내려받기" });
    expect(summary(container).compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(download.closest("details")).toBeNull();
    expect(download.closest("[data-studio-export-primary-action]")).not.toBeNull();
  });
  it("배경·서명은 접힘 하나로만 들어간다 — 같은 뜻의 두 번째 단추가 없다", () => {
    const { container } = render(<Sheet {...props()} />);
    expect(screen.queryByRole("button", { name: /배경·서명 수정하기|서명 문구 입력하기/u })).toBeNull();
    expect(container.querySelectorAll('[data-studio-export-section="appearance"]')).toHaveLength(1);
    expect(summary(container).compareDocumentPosition(appearance(container)) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
  it.each([["png", "무손실"], ["jpg", "투명 배경 불가"], ["webp", "웹에서"]] as const)("%s의 차이를 파일명만이 아닌 설명으로 알린다", (exportFormat, explanation) => {
    render(<Sheet {...props({ exportFormat })} />);
    expect(screen.getByRole("group", { name: "파일 형식" }).textContent).toContain(explanation);
  });
  it("형식에 따라 내려받기 단추 이름이 바뀐다", () => {
    const view = render(<Sheet {...props({ exportFormat: "jpg" })} />);
    expect(screen.getByRole("button", { name: "JPG로 내려받기" })).toBeTruthy();
    view.rerender(<Sheet {...props({ exportFormat: "webp" })} />);
    expect(screen.getByRole("button", { name: "WebP로 내려받기" })).toBeTruthy();
  });
  it("JPG에서 투명도 요청을 숨기지 않고 PNG·WebP 선택 방법을 알린다", () => {
    const configuration = props({ exportFormat: "jpg", exportTransparent: true });
    const { container } = render(<Sheet {...configuration} />);
    expect(summary(container).textContent).toContain("JPG · 투명 배경 불가");
    expect(summary(container).textContent).toContain("PNG 또는 WebP");
    expect(configuration.setExportTransparent).not.toHaveBeenCalled();
    expect(configuration.setExportFormat).not.toHaveBeenCalled();
  });
  it("형식을 바꿔도 기존 투명 배경 요청을 지우지 않는다", () => {
    const configuration = props({ exportFormat: "jpg", exportTransparent: true });
    const view = render(<Sheet {...configuration} />);
    fireEvent.click(screen.getByRole("button", { name: "PNG" }));
    expect(configuration.setExportFormat).toHaveBeenCalledExactlyOnceWith("png");
    view.rerender(<Sheet {...configuration} exportFormat="png" />);
    expect(summary(view.container).textContent).toContain("투명 배경 켜짐");
    expect(configuration.setExportTransparent).not.toHaveBeenCalled();
  });
  it("배율은 기존 setter와 프리셋 해제 경로를 한 번만 호출한다", () => {
    const configuration = props(); const { container } = render(<Sheet {...configuration} />);
    openScale(container);
    fireEvent.click(screen.getByRole("button", { name: "3×" }));
    expect(configuration.setExportScale).toHaveBeenCalledExactlyOnceWith(3);
    expect(configuration.setExportPresetId).toHaveBeenCalledExactlyOnceWith(null);
  });
  it("배경·서명 설정을 펼치면 투명 배경과 서명 입력을 바로 쓸 수 있다", () => {
    const configuration = props(); const { container } = render(<Sheet {...configuration} />);
    expect(openAppearance(container).open).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "투명 배경 (PNG·WebP)" }));
    expect(configuration.setExportTransparent).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("빈 문구가 적용된 것처럼 보이지 않으며 펼치면 입력할 수 있다", () => {
    const configuration = props(); configuration.watermark.enabled = true;
    const { container } = render(<Sheet {...configuration} />);
    expect(summary(container).textContent).toContain("문구 없음");
    openAppearance(container);
    fireEvent.change(screen.getByRole("textbox", { name: "워터마크 문구" }), { target: { value: "서명" } });
    expect(configuration.setWatermark).toHaveBeenCalledWith({ ...configuration.watermark, text: "서명" });
  });
  it("설정 뒤 복귀는 파일을 생성하지 않고 바닥 내려받기 단추로 간다", () => {
    const configuration = props(); const { container } = render(<Sheet {...configuration} />);
    openAppearance(container);
    fireEvent.click(screen.getByRole("button", { name: "내려받기로 돌아가기" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "PNG로 내려받기" }));
    expect(configuration.onDownloadCurrentPage).not.toHaveBeenCalled();
  });
  it("파일 준비 중에는 설정 변경을 잠그되 패키지 취소는 잠그지 않는다", () => {
    const configuration = props({ busy: true }); const cancel = vi.fn();
    const { container } = render(<Sheet {...configuration}><button type="button" onClick={cancel}>패키지 취소</button></Sheet>);
    openScale(container);
    fireEvent.click(screen.getByRole("button", { name: "WebP" }));
    fireEvent.click(screen.getByRole("button", { name: "3×" }));
    fireEvent.click(screen.getByRole("button", { name: "PNG로 내려받기" }));
    expect(configuration.setExportFormat).not.toHaveBeenCalled();
    expect(configuration.setExportScale).not.toHaveBeenCalled();
    expect(configuration.onDownloadCurrentPage).not.toHaveBeenCalled();
    const cancelButton = screen.getByRole("button", { name: "패키지 취소" });
    expect(cancelButton.matches(":disabled")).toBe(false);
    fireEvent.click(cancelButton); expect(cancel).toHaveBeenCalledOnce();
    appearance(container).open = true;
    expect(screen.getByRole("checkbox", { name: "서명·워터마크" }).matches(":disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "내려받기로 돌아가기" }));
    expect(document.activeElement).toBe(summary(container));
  });
  it("부모 busy 전파 전이라도 isExporting이 참이면 설정을 잠근다", () => {
    render(<Sheet {...props({ isExporting: true, busy: false })} />);
    expect(screen.getByRole("button", { name: "PNG" }).matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "파일 준비 중…" }).getAttribute("aria-busy")).toBe("true");
  });
  it("준비가 끝나면 선택값을 바꾸지 않고 조작을 다시 열어 준다", () => {
    const configuration = props({ busy: true }); const view = render(<Sheet {...configuration} />);
    view.rerender(<Sheet {...configuration} busy={false} />);
    openScale(view.container);
    expect(screen.getByRole("button", { name: "2×" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "PNG" }).matches(":disabled")).toBe(false);
    expect(configuration.setExportScale).not.toHaveBeenCalled();
  });
  it("현재 페이지 내려받기는 기존 콜백을 한 번만 부른다", () => {
    const configuration = props(); render(<Sheet {...configuration} />);
    fireEvent.click(screen.getByRole("button", { name: "PNG로 내려받기" }));
    expect(configuration.onDownloadCurrentPage).toHaveBeenCalledOnce();
  });
  it("클립보드는 선택한 JPG가 아닌 실제 PNG 형식임을 명시한다", () => {
    const configuration = props({ exportFormat: "jpg" }); render(<Sheet {...configuration} />);
    const copy = screen.getByRole("button", { name: "현재 페이지 복사" });
    const description = document.getElementById(copy.getAttribute("aria-describedby") ?? "");
    expect(description?.textContent).toContain("PNG");
    fireEvent.click(copy); expect(configuration.onCopyToClipboard).toHaveBeenCalledOnce();
  });
  it("상업 권리가 막히면 클립보드 복사를 잠근다", () => {
    const configuration = props({ rightsBlocked: true });
    const view = render(<Sheet {...configuration} />);
    openAppearance(view.container);
    const copy = screen.getByRole("button", { name: "현재 페이지 복사" });
    expect(copy).toHaveProperty("disabled", true);
    fireEvent.click(copy);
    expect(configuration.onCopyToClipboard).not.toHaveBeenCalled();
  });
  it("내려받기 콜백이 없는 호스트에서도 복귀는 안전한 요약을 가리킨다", () => {
    const { container } = render(<Sheet {...props({ onDownloadCurrentPage: undefined })} />);
    openAppearance(container);
    fireEvent.click(screen.getByRole("button", { name: "내려받기로 돌아가기" }));
    expect(document.activeElement).toBe(summary(container));
  });
  it("두 패널이 함께 있어도 도움말 id와 펼침 대상이 섞이지 않는다", () => {
    const first = render(<Sheet {...props()} />);
    const second = render(<Sheet {...props()} />);
    const ids = Array.from(document.querySelectorAll("[id]"), (element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    openAppearance(second.container);
    expect(appearance(second.container).open).toBe(true);
    expect(appearance(first.container).open).toBe(false);
  });
  it.each([
    { canvasWidth: 800, canvasHeight: 1200, exportScale: 2, dimensions: "1600 × 2400 px", large: false },
    { canvasWidth: 1600, canvasHeight: 20000, exportScale: 1, dimensions: "1600 × 20000 px", large: false },
    { canvasWidth: 1601, canvasHeight: 1200, exportScale: 1, dimensions: "1601 × 1200 px", large: true },
    { canvasWidth: 800, canvasHeight: 20001, exportScale: 1, dimensions: "800 × 20001 px", large: true },
    { canvasWidth: 1200, canvasHeight: 9000, exportScale: 3, dimensions: "3600 × 27000 px", large: true },
  ] as const)("이미지 크기 $dimensions 안내는 권리·투고 규격 검사 완료를 주장하지 않는다", ({ dimensions, large, ...configuration }) => {
    const { container } = render(<Sheet {...props(configuration)} />);
    const output = summary(container);
    expect(output.textContent).toContain(dimensions);
    // 큰 이미지 경고는 접지 않은 요약에, 평소 안내는 `자세히` 안 출력 정보에 있다.
    const details = container.querySelector<HTMLElement>('[data-studio-export-more="true"] [data-studio-export-output-details="true"]');
    if (!details) throw new Error("출력 정보 누락");
    const guidance = container.querySelectorAll('[data-studio-export-size-guidance="true"]');
    expect(guidance).toHaveLength(1);
    expect((large ? output : details).contains(guidance[0] ?? null)).toBe(true);
    expect(guidance[0]?.textContent).toContain("이미지 크기 안내");
    expect(guidance[0]?.textContent).toContain(large
      ? "큰 이미지예요. 제출처의 가로·세로 제한을 확인하세요."
      : "선택한 이미지 크기예요.");
    expect(`${output.textContent} ${details.textContent}`).not.toMatch(/Rights BOM|규격 적합|자동 점검|자동 슬라이스/u);
  });
  it("상단 3종 투고처 원탭 카드와 단일 깊이 기본 접힘 직접 고르기를 제공하고 기존 형식을 깨지 않는다", () => {
    const configuration = props();
    render(<Sheet {...configuration} />);
    const destinations = screen.getByTestId("studio-export-destinations");
    const webtoonCard = screen.getByTestId("studio-export-destination-webtoon");
    const snsCard = screen.getByTestId("studio-export-destination-sns");
    const printCard = screen.getByTestId("studio-export-destination-print");
    expect(destinations.contains(webtoonCard)).toBe(true);
    expect(webtoonCard.textContent).toContain("웹툰 연재 투고");
    expect(snsCard.textContent).toContain("SNS 카드");
    expect(printCard.textContent).toContain("단행본 인쇄");
    for (const button of [webtoonCard, snsCard, printCard]) {
      expect(button.className).toContain("min-h-11");
      expect(button.getAttribute("aria-pressed")).toBe("false");
    }

    fireEvent.click(webtoonCard);
    expect(configuration.setExportFormat).toHaveBeenCalledWith("jpg");
    expect(configuration.setExportPresetId).toHaveBeenCalledWith("webtoon-canvas");
    expect(webtoonCard.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(snsCard);
    expect(configuration.setExportFormat).toHaveBeenLastCalledWith("png");
    expect(configuration.setExportPresetId).toHaveBeenLastCalledWith("instagram-square");
    expect(snsCard.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(printCard);
    expect(configuration.setExportFormat).toHaveBeenLastCalledWith("png");
    expect(configuration.setExportPresetId).toHaveBeenLastCalledWith(null);
    expect(printCard.getAttribute("aria-pressed")).toBe("true");

    const manual = screen.getByTestId("studio-export-manual-controls") as HTMLDetailsElement;
    expect(manual.tagName).toBe("DETAILS");
    expect(manual.open).toBe(false);
    expect(manual.querySelector("details")).toBeNull();
    expect(manual.querySelector("summary")?.textContent).toContain("직접 고르기");
    expect(manual.querySelector("summary")?.className).toContain("min-h-11");
  });
});
