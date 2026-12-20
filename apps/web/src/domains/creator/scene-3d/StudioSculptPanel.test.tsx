// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioShaperPanel } from "./StudioSculptPanel";

describe("StudioShaperPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  it("몸과 손 열 가지의 미리보기가 프리셋마다 다른 관절을 그린다", () => {
    render(<StudioShaperPanel />);
    fireEvent.click(screen.getByRole("tab", { name: "추천·포즈" }));
    const cards = screen.getAllByRole("button", { name: /^(손 )?포즈: .* 선택$/u });
    expect(cards).toHaveLength(10);
    const lines = cards.map((card) => Array.from(card.querySelectorAll("polyline"), (line) => line.getAttribute("points")).join(" "));
    expect(lines.every((line) => line.length > 0 && !/NaN|Infinity/u.test(line))).toBe(true);
    expect(new Set(lines).size).toBe(cards.length);
  });

  const initialLanguage = useI18n.getState().lang;
  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: initialLanguage });
  });

  it.each(["ko", "en"] as const)("추천·포즈 탭에서 편집과 무관한 두 GLB 예제를 제공한다 (%s)", (lang) => {
    useI18n.setState({ lang });
    const ko = lang === "ko";
    render(<StudioShaperPanel supportedCategories={[]} />);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: ko ? "추천·포즈" : "Assist" }));
    expect(screen.getByText(ko ? /고정된 상세 예제 GLB 파일.*현재 편집한 값은 반영되지 않아요/
      : /fixed, detailed GLB samples.*do not include your edits/)).toBeTruthy();
    for (const [name, file] of [
      [ko ? "달리기 예제 GLB 다운로드" : "Download Running sample (GLB)", "mannequin-run.glb"],
      [ko ? "콘트라포스토 예제 GLB 다운로드" : "Download Contrapposto sample (GLB)", "mannequin-contrapposto.glb"],
    ] as const) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(`/assets/3d/studio-presets/${file}`);
      expect(link.hasAttribute("download")).toBe(true);
      link.focus();
      expect(document.activeElement).toBe(link);
    }
    fireEvent.click(screen.getByRole("tab", { name: ko ? "출력" : "Export" }));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("6개 작업 탭과 헤더, 첫 진입 가이드를 보여준다", () => {
    render(<StudioShaperPanel />);

    expect(screen.getByText("데생 인형 외형")).toBeTruthy();
    expect(screen.getByText("TOONSTUDIO")).toBeTruthy();
    for (const name of ["얼굴 레시피", "외형 코디", "체형", "표정", "추천·포즈", "출력"]) {
      expect(screen.getByRole("tab", { name })).toBeTruthy();
    }
    // 첫 진입 가이드 (localStorage toonstudio.shaper.guide.v1)
    expect(screen.getByText(/10초 사용법/)).toBeTruthy();
    expect(screen.getByText(/얼굴, 체형, 표정을 골라/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "가이드 닫기" }));
    expect(screen.queryByText(/10초 사용법/)).toBeNull();
    expect(window.localStorage.getItem("toonstudio.shaper.guide.v1")).toBe("1");
  });

  it("체형 프리셋·외형 코디 선택을 각 콜백으로 전달하고 VRM 전용 얼굴 옵션은 탭에 노출하지 않는다", () => {
    const onSelectionChange = vi.fn();
    const onAppearanceChange = vi.fn();
    render(
      <StudioShaperPanel
        onSelectionChange={onSelectionChange}
        onAppearanceChange={onAppearanceChange}
      />,
    );

    // 체형 프리셋 → selection.body 커밋 + 슬라이더 동기화
    fireEvent.click(screen.getByRole("tab", { name: "체형" }));
    fireEvent.click(screen.getByRole("button", { name: /SD 귀여운 3등신/ }));
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({ body: "body-chibi" }));

    // 외형 탭 헤어 선택 → onAppearanceChange
    fireEvent.click(screen.getByRole("tab", { name: "외형 코디" }));
    fireEvent.click(screen.getByRole("tab", { name: "헤어" }));
    fireEvent.click(screen.getByRole("button", { name: /시스루 뱅 단발/ }));
    expect(onAppearanceChange).toHaveBeenCalledWith(
      expect.objectContaining({ selection: expect.objectContaining({ hair: "hair-bob" }) }),
    );

    // 동공·입술·귀는 탭에 노출되지 않고 <details> 안내로만 제공
    expect(screen.queryByRole("tab", { name: "눈동자" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "입술" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "귀" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "얼굴 레시피" }));
    expect(screen.getByText(/VRM 전용 얼굴 옵션/)).toBeTruthy();
  });

  it("장르 레시피는 지원 범주만 적용하고 헤어는 기본값을 유지한다", () => {
    const onSelectionChange = vi.fn();
    render(<StudioShaperPanel onSelectionChange={onSelectionChange} />);

    fireEvent.click(screen.getByRole("tab", { name: "추천·포즈" }));
    fireEvent.click(screen.getByRole("button", { name: /학원 로맨스 주인공 지원 범주 적용/ }));

    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        face: "face-oval",
        eye: "eye-romance",
        nose: "nose-dot",
        body: "body-slim-female",
        bodypose: "pose-hip",
        hair: "hair-short",
      }),
    );
  });

  it("포즈 검수와 캔버스·PSD 출력을 실제 호스트 콜백으로 라우팅한다", () => {
    const onExportPsd = vi.fn();
    const onInsertCanvas = vi.fn();
    const onTriggerPoseScanner = vi.fn();
    render(
      <StudioShaperPanel
        onExportPsd={onExportPsd}
        onInsertCanvas={onInsertCanvas}
        onTriggerPoseScanner={onTriggerPoseScanner}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "추천·포즈" }));
    fireEvent.click(screen.getByRole("button", { name: "사진 위 랜드마크로 포즈 검수" }));
    expect(onTriggerPoseScanner).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("tab", { name: "출력" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 장면을 캔버스에 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "레이어드 PSD 내보내기" }));
    expect(onInsertCanvas).toHaveBeenCalledTimes(1);
    expect(onExportPsd).toHaveBeenCalledTimes(1);
  });

  it("콜백이 없으면 PSD 버튼을 비활성화하고 정직 문구를 보여준다", () => {
    render(<StudioShaperPanel />);
    fireEvent.click(screen.getByRole("tab", { name: "출력" }));

    expect((screen.getByRole("button", { name: "레이어드 PSD 내보내기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/가짜 픽셀이나 빈 PSD를 만들지 않아요/)).toBeTruthy();
    expect(screen.getByText(/데생 인형에는 존재하지 않는 UV 기능/)).toBeTruthy();
  });

  it("체형 슬라이더를 움직이면 인형 파라미터를 실시간 전달하고 사용자 지정 배지를 보여준다", () => {
    const onBodyParamsChange = vi.fn();
    render(<StudioShaperPanel onBodyParamsChange={onBodyParamsChange} />);

    fireEvent.click(screen.getByRole("tab", { name: "체형" }));
    const height = screen.getByLabelText(/키/) as HTMLInputElement;
    expect(height.disabled).toBe(false);
    fireEvent.change(height, { target: { value: "175" } });

    expect(onBodyParamsChange).toHaveBeenCalledWith(
      expect.objectContaining({ heightCm: 175, pelvisWidth: 1 }),
    );
    expect(screen.getByText("사용자 지정")).toBeTruthy();

    // 두신 프리셋 칩 → headCount 동기화
    fireEvent.click(screen.getByRole("button", { name: /SD · 3등신/ }));
    expect(onBodyParamsChange).toHaveBeenCalledWith(expect.objectContaining({ headCount: 3 }));
  });

  it("스타일 팩을 원클릭 적용하면 다섯 범주와 색상이 한 번에 콜백으로 전달된다", () => {
    const onAppearanceChange = vi.fn();
    render(<StudioShaperPanel onAppearanceChange={onAppearanceChange} />);

    fireEvent.click(screen.getByRole("tab", { name: "외형 코디" }));
    fireEvent.click(screen.getByRole("button", { name: "학원 로맨스 팩 적용" }));

    expect(onAppearanceChange).toHaveBeenCalledTimes(1);
    expect(onAppearanceChange).toHaveBeenCalledWith({
      selection: {
        hair: "hair-bob",
        accessories: "acc-none",
        top: "top-school",
        bottom: "bottom-skirt",
        shoes: "shoes-sneakers",
      },
      colors: expect.objectContaining({ "top-school": "#4f6fb3" }),
    });
    expect(screen.getByText(/'학원 로맨스' 팩을 적용했어요/)).toBeTruthy();
  });

  it("스타일 팩 미리보기는 바뀔 항목을 보여주고 현재 코디는 바꾸지 않는다", () => {
    const onAppearanceChange = vi.fn();
    render(<StudioShaperPanel onAppearanceChange={onAppearanceChange} />);

    fireEvent.click(screen.getByRole("tab", { name: "외형 코디" }));
    fireEvent.click(screen.getByRole("button", { name: "느와르 전문가 팩 미리보기" }));

    expect(onAppearanceChange).not.toHaveBeenCalled();
    expect(screen.getByText(/내추럴 숏컷 → 투블럭 댄디컷/)).toBeTruthy();
  });

  it("현재 코디를 내 팩으로 저장하면 목록과 저장소에 남고 공유 코드를 만들 수 있다", () => {
    render(<StudioShaperPanel />);

    fireEvent.click(screen.getByRole("tab", { name: "외형 코디" }));
    fireEvent.change(screen.getByLabelText("새 스타일 팩 이름"), {
      target: { value: "내 테스트 팩" },
    });
    fireEvent.click(screen.getByRole("button", { name: /현재 코디를 팩으로 저장/ }));

    expect(screen.getByRole("button", { name: "내 테스트 팩 팩 적용" })).toBeTruthy();
    const stored = window.localStorage.getItem("toonstudio.shaper.style-packs.v1") ?? "";
    expect(stored).toContain("내 테스트 팩");

    fireEvent.click(screen.getByRole("button", { name: "내 테스트 팩 팩 미리보기" }));
    fireEvent.click(screen.getByRole("button", { name: /공유 코드 만들기/ }));
    const codeInput = screen.getByLabelText("스타일 팩 공유 코드") as HTMLInputElement;
    expect(codeInput.value).toMatch(/^TSP1\./);

    // 받은 코드를 다시 가져오면 이미 있는 팩이라고 알려준다 (중복 저장 없음)
    fireEvent.click(screen.getByRole("button", { name: "코드로 가져오기" }));
    expect(screen.getByText(/이미 내 스타일 팩에 있는 팩이에요/)).toBeTruthy();
    expect(JSON.parse(stored)).toHaveLength(1);
  });

  it("표정 콤보 선택과 강도 조절을 onExpressionChange으로 전달한다", () => {
    const onExpressionChange = vi.fn();
    render(<StudioShaperPanel onExpressionChange={onExpressionChange} />);

    fireEvent.click(screen.getByRole("tab", { name: "표정" }));
    fireEvent.click(screen.getByRole("button", { name: "놀람 표정 선택" }));
    expect(onExpressionChange).toHaveBeenCalledWith({ comboId: "surprised", intensity: 60 });

    const intensity = screen.getByLabelText(/강도/) as HTMLInputElement;
    fireEvent.change(intensity, { target: { value: "80" } });
    expect(onExpressionChange).toHaveBeenCalledWith({ comboId: "surprised", intensity: 80 });

    // 정직 문구: 데생 인형에는 얼굴 리그가 없음
    expect(screen.getByText(/데생 인형에는 얼굴 리그가 없어/)).toBeTruthy();
  });
});
