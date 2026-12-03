// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MmorpgRecruitmentPlazaPanel } from "./MmorpgRecruitmentPlazaPanel";

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MmorpgRecruitmentPlazaPanel", () => {
  it("객관 납품 신뢰 배지, 파티 매칭 검수방 연결, 실시간 대화 및 인계 툴킷(스타일시트·규격점검·합평반)을 제공한다", async () => {
    const onInvite = vi.fn();
    render(<MmorpgRecruitmentPlazaPanel onInviteMatchedAvatar={onInvite} />);

    // 1. 주관적 별점 대신 객관 납품 신뢰 배지 표시 확인
    expect(screen.getByTestId("objective-trust-badge-av-1").textContent).toContain(
      "안정 마감 마스터",
    );

    // 2. 추천 어시 즉시 파티 슬롯 매칭 및 공유 검수방 링크
    const inviteButtons = screen.getAllByRole("button", { name: "즉시 파티 초대" });
    const enabledInvite = inviteButtons.find((btn) => !(btn as HTMLButtonElement).disabled);
    expect(enabledInvite).toBeTruthy();
    if (enabledInvite) fireEvent.click(enabledInvite);

    expect(onInvite).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("plaza-handoff-room-link").getAttribute("href")).toContain(
      "/collaborate/workspace?party=",
    );

    // 3. 실시간 광장 라운지 메시지 전송
    const msgInput = screen.getByLabelText("광장 실시간 메시지 입력");
    fireEvent.change(msgInput, {
      target: { value: "클튜 EX 300dpi 원본으로 오늘 밤 마감 가능합니다." },
    });
    fireEvent.click(screen.getByTestId("plaza-send-message-btn"));
    expect(
      screen.getByText("클튜 EX 300dpi 원본으로 오늘 밤 마감 가능합니다."),
    ).toBeTruthy();

    // 4. 인계 툴킷: 스타일시트 인계 팩 다운로드 + 규격 점검 + 무상 합평반 개설
    fireEvent.click(screen.getByTestId("download-starter-kit-btn"));
    expect(screen.getByText(/인계 팩을 내려받았어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /규격 자동 점검/ }));
    fireEvent.change(screen.getByLabelText("미해결 필수 수정 핀 수"), {
      target: { value: "1" },
    });
    fireEvent.click(screen.getByTestId("run-manuscript-preflight-btn"));
    expect(
      (await screen.findByTestId("preflight-result-banner")).textContent,
    ).toContain("승인 보류");

    fireEvent.click(screen.getByRole("tab", { name: /무상 합평 보드/ }));
    fireEvent.change(screen.getByLabelText("교육기관·학과명"), {
      target: { value: "청강문화산업대 만화콘텐츠스쿨" },
    });
    fireEvent.change(screen.getByLabelText("합평 수업·기수명"), {
      target: { value: "졸업작품 주간 합평반" },
    });
    fireEvent.click(screen.getByTestId("create-academy-classroom-btn"));
    expect(await screen.findByText(/무상 합평 보드 \[졸업작품 주간 합평반\] 개설 완료/)).toBeTruthy();
  });

  it("2D 아바타 소싱 광장(6개 구역·WASD 이동·근접 감지·캠 폴백), 객관 기여도 보너스 티어, 글로벌 어시 브리지 및 SHA-256 영수증을 제공한다", async () => {
    render(<MmorpgRecruitmentPlazaPanel />);

    // 1. 2D 공간 광장 / 카메라는 기기 안에서만 쓴다는 사실 안내 / 정직한 예시 부스 라벨 확인
    // (화상 연결 기능이 없으므로 "WebRTC 직결·과금 0원" 같은 없는 기능 문구를 쓰지 않는다)
    expect(screen.getByTestId("plaza-spatial-floor-canvas")).toBeTruthy();
    expect(screen.getByTestId("plaza-webrtc-zero-cost-guard").textContent).toContain("이 기기 안에서만");
    expect(screen.getByTestId("plaza-webrtc-zero-cost-guard").textContent).not.toMatch(/WebRTC|STUN/u);
    expect(screen.getByTestId("plaza-presence-honest-badge").textContent).toContain("예시 부스 8곳");

    // 2. 구역 이동(동남아·글로벌 어시 온보딩 존) 및 WASD 키보드 이동으로 근접 부스 감지
    fireEvent.click(screen.getByTestId("plaza-zone-warp-sea-onboarding"));
    expect(screen.getByTestId("plaza-player-coords").textContent).toContain("동남아·글로벌 어시 온보딩 존");
    expect(screen.getByTestId("plaza-nearby-booth-av-sea-vn")).toBeTruthy();

    const mapSurface = screen.getByTestId("plaza-spatial-map-surface");
    fireEvent.keyDown(mapSurface, { key: "d" });
    expect(screen.getByTestId("plaza-player-coords").textContent).toContain("(56%, 74%)");

    // 3. JSDOM 환경에서 캠 미리보기 클릭 시 크래시 없이 텍스트 모드 폴백 안내 표시
    fireEvent.click(screen.getByTestId("plaza-toggle-cam-btn"));
    expect(await screen.findByTestId("plaza-media-fallback-notice")).toBeTruthy();

    // 4. 객관 기여도·신뢰도 점수(0~100) 및 티어별 직접 정산 권장 보너스 + 활동 크레딧 표시
    const anchorTier = screen.getByTestId("trust-bonus-tier-av-1").textContent ?? "";
    expect(anchorTier).toContain("기여 신뢰도");
    expect(anchorTier).toContain("당사자 직접 정산 권장 보너스 +10%");
    expect(anchorTier).toContain("+50C");

    // 5. 동남아·글로벌 어시 브리지: 시차 겹침 · 작업 지시서 채팅 투입 · 3컷 트라이얼 · SHA-256 영수증
    expect(screen.getByTestId("plaza-timezone-overlap-banner").textContent).toContain("실시간 동시 협업 적합");
    fireEvent.click(screen.getByTestId("plaza-insert-brief-to-chat-btn"));
    expect(screen.getByTestId("plaza-chat-bilingual-preview").textContent).toContain("공정 변환");

    fireEvent.click(screen.getByTestId("global-bridge-tab-trial"));
    expect(screen.getByTestId("plaza-trial-readiness-verdict").textContent).toContain("필수 검수 기준 1건");

    fireEvent.click(screen.getByTestId("global-bridge-tab-receipt"));
    fireEvent.click(screen.getByTestId("plaza-generate-sha256-receipt-btn"));
    const receiptOut = await screen.findByTestId("plaza-sha256-receipt-output");
    expect(receiptOut.textContent).toContain("중개 수수료 0%");
    expect(receiptOut.textContent).toMatch(/SHA-256:\s*[a-f0-9]{64}/u);
  });

  it("영어 화면에서 광장 머리·지도·구역 단추·입력·범위 조절을 영어로 보여 주고, 한국어만 있는 데이터는 먼저 알린다", () => {
    useI18n.setState({ lang: "en" });
    render(<MmorpgRecruitmentPlazaPanel />);
    expect(screen.getByRole("region", { name: "Recruiting plaza" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Recruiting plaza map" })).toBeTruthy();
    expect(screen.getByText("Plaza map")).toBeTruthy();
    expect(screen.getByText("Camera and mic stay on this device")).toBeTruthy();
    expect(screen.getByTestId("plaza-zone-warp-lineart").textContent).toBe("Line art zone");
    expect(screen.getByRole("button", { name: "Create party" })).toBeTruthy();
    expect(screen.getByLabelText("Adjust nearby range")).toBeTruthy();
    expect(screen.getByTestId("plaza-korean-only-note").textContent).toContain("Korean only");
    const chrome = screen.getByTestId("plaza-spatial-floor-canvas").querySelector('[role="group"]');
    expect(chrome?.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("한국어 화면에서는 한국어만 안내를 띄우지 않는다", () => {
    render(<MmorpgRecruitmentPlazaPanel />);
    expect(screen.queryByTestId("plaza-korean-only-note")).toBeNull();
    expect(screen.getByRole("region", { name: "MMORPG 구인 광장 실시간 매칭" })).toBeTruthy();
  });
});
