// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_RENDER_FAILURE_EVENT } from "@/shared/lib/render-failure-event";
import { QualityToolsPanelErrorBoundary } from "../ProductionLandingPage";
import { ProductionQualityGapsPanel } from "./ProductionQualityGapsPanel";
import {
  QUALITY_TOOLS_STATE_STORAGE_KEY,
  createDefaultQualityToolsState,
  qualityToolsStateBackupStorageKey,
  qualityToolsStateStorageKey,
  serializeQualityToolsState,
} from "./quality-tools-state-model";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function seedSoftLockOn(key: string) {
  const state = createDefaultQualityToolsState();
  localStorage.setItem(
    key,
    serializeQualityToolsState({
      ...state,
      softLockPresenceSettings: { ...state.softLockPresenceSettings, softLockEnabled: true },
    }),
  );
}

function seedCommentState(key: string, softLockEnabled = false) {
  const state = createDefaultQualityToolsState();
  localStorage.setItem(
    key,
    serializeQualityToolsState({
      ...state,
      commentTriageItems: [
        {
          id: "c1",
          title: "말풍선 위치",
          authorId: "reviewer-1",
          severity: "fix-required",
          status: "untriaged",
          createdAt: "2026-12-17T10:00:00+09:00",
        },
      ],
      softLockPresenceSettings: { ...state.softLockPresenceSettings, softLockEnabled },
    }),
  );
}

describe("ProductionQualityGapsPanel", () => {
  it("품질 도구 열네 개와 베타 시범 서비스 안내를 보여 준다", () => {
    render(<ProductionQualityGapsPanel />);

    const panelTitle = screen.getByRole("heading", { name: "제작 품질 도구" });
    expect(panelTitle).toBeTruthy();
    // 랜딩 앵커로 들어올 때 고정 헤더에 가리지 않게 여백을 둔다.
    expect(panelTitle.id).toBe("production-quality-gaps-title");
    expect(panelTitle.className).toContain("scroll-mt-24");
    expect(screen.getByText(/베타 시범 서비스/)).toBeTruthy();
    expect(
      screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-expanded")),
    ).toHaveLength(14);
    expect(screen.getByRole("heading", { name: "댓글 트리아지" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "컷 대체텍스트와 대사 스크립트" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: /소프트 락/ })).toBeTruthy();
    // 상단 바로가기 칩 세 개가 각 작업 공간 앵커를 가리킨다.
    expect(screen.getByRole("link", { name: "댓글 트리아지" }).getAttribute("href")).toBe(
      "#quality-comment-triage",
    );
    expect(screen.getByRole("link", { name: "컷 대체텍스트" }).getAttribute("href")).toBe(
      "#quality-cut-alt-text",
    );
    expect(screen.getByRole("link", { name: "설정" }).getAttribute("href")).toBe(
      "#quality-tools-settings",
    );
    // 연결 안 된 도구 열 개는 접힌 묶음 안에 있다.
    const preparingGroup = screen.getByText("준비 중 도구 10개").closest("details");
    expect(preparingGroup).toBeTruthy();
    expect(preparingGroup?.open).toBe(false);
    expect(screen.getByText(/상태 관리 · 댓글 트리아지 포함/)).toBeTruthy();
  });

  it("연결 안 된 도구는 준비 중으로, 설정 도구는 저장만 된다고 표기한다", () => {
    render(<ProductionQualityGapsPanel />);

    expect(screen.getAllByText(/준비 중 · 화면 연결 예정/)).toHaveLength(10);
    expect(screen.queryByText(/판정 모델/)).toBeNull();
    expect(screen.getAllByText(/설정만 저장돼요/)).toHaveLength(2);
    expect(screen.getAllByText(/지금 쓸 수 있어요/)).toHaveLength(2);
  });

  it("도구를 누르면 설명이 펼쳐지고 aria-controls가 영역을 가리킨다", () => {
    render(<ProductionQualityGapsPanel />);

    const button = screen.getByRole("button", { name: /댓글 심각도와 트리아지/ });
    const regionId = button.getAttribute("aria-controls");
    expect(regionId).toBeTruthy();
    expect(document.getElementById(regionId ?? "")?.hidden).toBe(true);

    fireEvent.click(button);

    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(regionId ?? "")?.hidden).toBe(false);
    expect(screen.getByText(/해결 표시와 검증을 분리해요\. 같은 역할로는 검증할 수 없어요/)).toBeTruthy();
    expect(screen.getByText(/역할은 직접 고르는 값이에요/)).toBeTruthy();
  });

  it("설정 토글을 켜고 끄면 스위치 상태가 바뀐다", () => {
    render(<ProductionQualityGapsPanel />);

    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    const quietHours = screen.getByRole("switch", { name: /조용한 시간 오후 10:00–오전 8:00/ });
    expect(softLock.getAttribute("aria-checked")).toBe("false");
    expect(quietHours.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(softLock);
    fireEvent.click(quietHours);

    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(quietHours.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(softLock);
    fireEvent.click(quietHours);

    expect(softLock.getAttribute("aria-checked")).toBe("false");
    expect(quietHours.getAttribute("aria-checked")).toBe("false");
    // 다시 켜도 쓰던 구간이 라벨에 그대로 남는다.
    expect(screen.getByRole("switch", { name: /조용한 시간 오후 10:00–오전 8:00/ })).toBeTruthy();
  });

  it("초기화는 인라인 확인을 거쳐야 적용되고 취소하면 그대로 둔다", () => {
    render(<ProductionQualityGapsPanel />);

    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    fireEvent.click(softLock);
    expect(softLock.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();
    expect(softLock.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText(/초기화할까요/)).toBeNull();
    expect(softLock.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));
    expect(screen.queryByText(/초기화할까요/)).toBeNull();
    expect(softLock.getAttribute("aria-checked")).toBe("false");
  });

  it("저장 상태는 계정별로 나뉘고 예전 고정 키는 읽지 않는다", () => {
    seedSoftLockOn(qualityToolsStateStorageKey("user-a"));
    seedSoftLockOn(QUALITY_TOOLS_STATE_STORAGE_KEY);

    const { rerender } = render(<ProductionQualityGapsPanel userId="user-a" />);
    // 첫 렌더부터 저장값이 보인다(동기 초기화).
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe("true");

    rerender(<ProductionQualityGapsPanel userId="user-b" />);
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe("false");

    rerender(<ProductionQualityGapsPanel />);
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("변경은 자기 계정 키에만 저장된다", () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    fireEvent.click(screen.getByRole("switch", { name: /소프트 락/ }));

    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"softLockEnabled":true',
    );
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-b"))).toBeNull();
    expect(localStorage.getItem(qualityToolsStateStorageKey(null))).toBeNull();
    expect(localStorage.getItem(QUALITY_TOOLS_STATE_STORAGE_KEY)).toBeNull();
  });

  it("도구 설명에서 패널 안 작업 공간 앵커로 이동할 수 있다", () => {
    render(<ProductionQualityGapsPanel />);

    fireEvent.click(screen.getByRole("button", { name: /댓글 심각도와 트리아지/ }));
    const triageLink = screen.getByRole("link", { name: "댓글 트리아지로 이동" });
    expect(triageLink.getAttribute("href")).toBe("#quality-comment-triage");
    expect(document.getElementById("quality-comment-triage")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /컷 대체텍스트와 대사 스크립트/ }));
    expect(screen.getByRole("link", { name: "컷 대체텍스트로 이동" }).getAttribute("href")).toBe(
      "#quality-cut-alt-text",
    );
    expect(document.getElementById("quality-cut-alt-text")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /소프트 락과 프레즌스/ }));
    expect(screen.getByRole("link", { name: "소프트 락 설정으로 이동" }).getAttribute("href")).toBe(
      "#quality-tools-settings",
    );
    expect(document.getElementById("quality-tools-settings")).toBeTruthy();
  });

  it("앵커를 누르면 대상 자리로 포커스도 옮겨간다", () => {
    render(<ProductionQualityGapsPanel />);

    // 바로가기 칩: 대상은 탭 순서에 끼지 않는 tabIndex=-1 자리다.
    fireEvent.click(screen.getByRole("link", { name: "설정" }));
    const settingsTarget = document.getElementById("quality-tools-settings");
    expect(settingsTarget?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(settingsTarget);

    fireEvent.click(screen.getByRole("link", { name: "컷 대체텍스트" }));
    expect(document.activeElement).toBe(document.getElementById("quality-cut-alt-text"));

    // 도구 설명 안 이동 링크도 마찬가지다.
    fireEvent.click(screen.getByRole("button", { name: /댓글 심각도와 트리아지/ }));
    fireEvent.click(screen.getByRole("link", { name: "댓글 트리아지로 이동" }));
    const triageTarget = document.getElementById("quality-comment-triage");
    expect(triageTarget?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(triageTarget);

    // 랜딩 해시로 들어오는 패널 제목 자리도 포커스를 받을 수 있다.
    expect(screen.getByRole("heading", { name: "제작 품질 도구" }).getAttribute("tabindex")).toBe(
      "-1",
    );
  });

  it("저장소가 없는 환경에서 바꾸면 저장 실패 안내가 뜬다", () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: /소프트 락/ }));

    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("조용한 시간 시작·종료를 time 입력으로 바꿀 수 있다", () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);

    const start = screen.getByLabelText("조용한 시간 시작") as HTMLInputElement;
    const end = screen.getByLabelText("조용한 시간 종료") as HTMLInputElement;
    expect(start.type).toBe("time");
    expect(end.type).toBe("time");
    expect(start.value).toBe("22:00");
    expect(end.value).toBe("08:00");

    // 꺼져 있을 때 바꾼 구간은 켤 때 그대로 쓰인다.
    fireEvent.change(start, { target: { value: "23:30" } });
    const quietHours = screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 8:00/ });
    expect(quietHours.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(quietHours);
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"startMinuteOfDay":1410',
    );

    fireEvent.change(end, { target: { value: "07:15" } });
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"endMinuteOfDay":435',
    );
    expect(screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 7:15/ })).toBeTruthy();

    // 시작과 종료가 같아지면 적용하지 않고 알린다.
    fireEvent.change(end, { target: { value: "23:30" } });
    expect(screen.getByText(/시작과 종료가 같으면/)).toBeTruthy();
    expect(end.value).toBe("07:15");
  });

  it("꺼 둔 조용한 시간 구간은 새로고침 뒤에도 그대로 남는다", () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);

    // 꺼진 채로 바꾼 구간이 상태에 저장된다.
    fireEvent.change(screen.getByLabelText("조용한 시간 시작"), {
      target: { value: "23:30" },
    });
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"rememberedQuietHours":{"startMinuteOfDay":1410,"endMinuteOfDay":480}',
    );
    expect(
      screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 8:00/ }).getAttribute("aria-checked"),
    ).toBe("false");

    // 새로고침(다시 마운트)해도 꺼진 상태와 구간이 유지된다.
    cleanup();
    render(<ProductionQualityGapsPanel userId="user-a" />);
    expect((screen.getByLabelText("조용한 시간 시작") as HTMLInputElement).value).toBe("23:30");
    const quietHours = screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 8:00/ });
    expect(quietHours.getAttribute("aria-checked")).toBe("false");

    // 켜서 종료를 바꾸고 다시 꺼도 마지막 구간이 남는다.
    fireEvent.click(quietHours);
    fireEvent.change(screen.getByLabelText("조용한 시간 종료"), {
      target: { value: "07:15" },
    });
    fireEvent.click(screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 7:15/ }));
    cleanup();
    render(<ProductionQualityGapsPanel userId="user-a" />);
    expect(
      screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 7:15/ }).getAttribute("aria-checked"),
    ).toBe("false");
    expect((screen.getByLabelText("조용한 시간 종료") as HTMLInputElement).value).toBe("07:15");

    // 초기화하면 기억 구간도 사라져 기본 구간으로 돌아간다.
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));
    expect(screen.getByRole("switch", { name: /조용한 시간 오후 10:00–오전 8:00/ })).toBeTruthy();
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).not.toContain(
      "rememberedQuietHours",
    );
  });

  it("기억 구간이 없던 기존 상태로 켜져 있었으면 끌 때 그 구간을 기억한다", () => {
    const state = createDefaultQualityToolsState();
    localStorage.setItem(
      qualityToolsStateStorageKey("user-a"),
      serializeQualityToolsState({
        ...state,
        notificationPolicy: {
          ...state.notificationPolicy,
          quietHours: { startMinuteOfDay: 21 * 60, endMinuteOfDay: 6 * 60 },
        },
      }),
    );
    render(<ProductionQualityGapsPanel userId="user-a" />);

    const quietHours = screen.getByRole("switch", { name: /조용한 시간 오후 9:00–오전 6:00/ });
    expect(quietHours.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(quietHours);

    cleanup();
    render(<ProductionQualityGapsPanel userId="user-a" />);
    expect(
      screen.getByRole("switch", { name: /조용한 시간 오후 9:00–오전 6:00/ }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("다른 탭에서 같은 계정 키가 바뀌면 상태를 다시 읽는다", () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    expect(softLock.getAttribute("aria-checked")).toBe("false");

    seedSoftLockOn(qualityToolsStateStorageKey("user-a"));
    fireEvent(window, new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-b") }));
    expect(softLock.getAttribute("aria-checked")).toBe("false");

    fireEvent(window, new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }));
    expect(softLock.getAttribute("aria-checked")).toBe("true");

    localStorage.removeItem(qualityToolsStateStorageKey("user-a"));
    fireEvent(window, new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }));
    expect(softLock.getAttribute("aria-checked")).toBe("false");
  });

  it("가져오기 확인에 가져올 댓글 수와 버려진 항목 수를 보여 준다", async () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const valid = {
      id: "c1",
      title: "가져온 댓글",
      authorId: "reviewer-1",
      severity: "blocker",
      status: "untriaged",
      createdAt: "2026-12-17T10:00:00+09:00",
    };
    const file = new File(
      [
        JSON.stringify({
          version: 1,
          commentTriageItems: [
            valid,
            { ...valid, id: "bad", severity: "urgent" },
            { ...valid, title: "중복 댓글" },
          ],
          rememberedQuietHours: { startMinuteOfDay: 1410, endMinuteOfDay: 435 },
        }),
      ],
      "state.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });

    expect(await screen.findByText(/‘state\.json’ 파일의 상태로 바꿀까요/)).toBeTruthy();
    expect(screen.getByText(/댓글 1개를 가져와요/)).toBeTruthy();
    expect(screen.getByText(/버려지는 항목은 2개예요/)).toBeTruthy();
    expect(screen.queryByText(/가져올 댓글이 없어요/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "덮어쓰고 가져오기" }));
    expect(screen.getByText("상태를 가져왔어요.")).toBeTruthy();
    expect(screen.getByText(/가져온 댓글/)).toBeTruthy();
    // 파일에 있던 기억 구간이 꺼진 조용한 시간 라벨에 그대로 보인다.
    expect(
      screen.getByRole("switch", { name: /조용한 시간 오후 11:30–오전 7:15/ }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("가져올 댓글이 없으면 빈 상태 경고를 보여 준다", async () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const file = new File(
      [serializeQualityToolsState(createDefaultQualityToolsState())],
      "empty.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });

    expect(await screen.findByText(/댓글 0개를 가져와요/)).toBeTruthy();
    expect(screen.getByText(/주의: 가져올 댓글이 없어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText(/가져올 댓글이 없어요/)).toBeNull();
  });

  it("가져오기 확인에 버려진 표시 수와 기본값 설정 블록을 보여 주고 개수를 설명으로 연결한다", async () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const base = {
      authorId: "reviewer-1",
      severity: "blocker",
      createdAt: "2026-12-17T10:00:00+09:00",
    };
    const file = new File(
      [
        JSON.stringify({
          version: 1,
          commentTriageItems: [
            { ...base, id: "held", status: "on-hold", resolution: { resolvedBy: "creator", resolvedAt: "t2" }, verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" } },
            { ...base, id: "broken-resolution", status: "accepted", resolution: { resolvedBy: "", resolvedAt: "t2" }, verification: { verifiedBy: "reviewer-1", verifiedAt: "t3" } },
            { ...base, id: "self-verified", status: "accepted", resolution: { resolvedBy: "creator", resolvedAt: "t2" }, verification: { verifiedBy: "creator", verifiedAt: "t3" } },
          ],
          notificationPolicy: "깨짐",
        }),
      ],
      "state.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });

    expect(await screen.findByText(/댓글 3개를 가져와요/)).toBeTruthy();
    expect(screen.getByText(/버려지는 해결 표시는 2개, 검증 표시는 3개예요/)).toBeTruthy();
    expect(screen.getByText(/기본값으로 되돌려요: 알림 정책, 소프트 락·프레즌스/)).toBeTruthy();
    // 확인 버튼의 설명에 개수 문단이 연결돼 스크린 리더가 함께 읽는다.
    const confirmButton = screen.getByRole("button", { name: "덮어쓰고 가져오기" });
    expect(confirmButton.getAttribute("aria-describedby")).toBe(
      "quality-tools-pending-description quality-tools-pending-counts",
    );
    expect(document.getElementById("quality-tools-pending-counts")?.textContent).toContain("댓글 3개");

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText(/버려지는 해결 표시/)).toBeNull();
  });

  it("저장에 실패하면 설정 성공 안내를 띄우지 않는다", () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));

    expect(screen.queryByText("초기화했어요.")).toBeNull();
    expect(screen.getByText(/초기화한 상태를 이 기기에 저장하지 못했어요/)).toBeTruthy();
  });

  it("저장값이 없으면 안내 없이, 읽을 수 없으면 안내와 함께 기본값으로 시작한다", () => {
    const { rerender } = render(<ProductionQualityGapsPanel userId="user-a" />);
    expect(screen.queryByText(/읽을 수 없어요/)).toBeNull();

    const key = qualityToolsStateStorageKey("user-b");
    localStorage.setItem(key, "{깨진 json");
    rerender(<ProductionQualityGapsPanel userId="user-b" />);
    expect(screen.getByText(/저장된 품질 도구 상태를 읽을 수 없어요/)).toBeTruthy();
    expect(screen.getByText(/손상됐거나 버전이 달라 기본값으로 시작했어요/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe(
      "false",
    );

    // 바꾸면 원본을 백업 키에 남기고 덮어쓰며, 안내는 사라진다.
    fireEvent.click(screen.getByRole("switch", { name: /소프트 락/ }));
    expect(localStorage.getItem(qualityToolsStateBackupStorageKey(key))).toBe("{깨진 json");
    expect(localStorage.getItem(key)).toContain('"softLockEnabled":true');
    expect(screen.queryByText(/읽을 수 없어요/)).toBeNull();
  });

  it("버전이 다른 저장값도 읽을 수 없음으로 안내한다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    localStorage.setItem(
      key,
      JSON.stringify({ version: 999, ...createDefaultQualityToolsState() }),
    );
    render(<ProductionQualityGapsPanel userId="user-a" />);

    expect(screen.getByText(/저장된 품질 도구 상태를 읽을 수 없어요/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("저장에 실패한 변경이 있으면 다른 탭 이벤트가 덮지 않고 충돌을 알린다", () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const softLock = screen.getByRole("switch", { name: /소프트 락/ });

    fireEvent.click(softLock);
    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/이 기기에 저장하지 못했어요/)).toBeTruthy();

    fireEvent(
      window,
      new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }),
    );
    // 저장 안 된 로컬 변경이 그대로 남고 충돌 안내가 뜬다.
    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/다른 탭에서 품질 도구 상태가 바뀌었어요/)).toBeTruthy();
    expect(screen.getByText(/덮어쓰지 않았어요/)).toBeTruthy();
    expect(screen.getByText(/이 기기에 저장하지 못했어요/)).toBeTruthy();
  });

  it("초기화하면 손상 원본 백업까지 지우고 다른 계정 백업은 남긴다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    const otherKey = qualityToolsStateStorageKey("user-b");
    seedSoftLockOn(key);
    localStorage.setItem(qualityToolsStateBackupStorageKey(key), "{깨진 원본");
    localStorage.setItem(qualityToolsStateBackupStorageKey(otherKey), "{다른 계정 원본");
    render(<ProductionQualityGapsPanel userId="user-a" />);

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));

    expect(screen.getByText("초기화했어요.")).toBeTruthy();
    expect(localStorage.getItem(key)).toContain('"softLockEnabled":false');
    expect(localStorage.getItem(qualityToolsStateBackupStorageKey(key))).toBeNull();
    expect(localStorage.getItem(qualityToolsStateBackupStorageKey(otherKey))).toBe(
      "{다른 계정 원본",
    );
  });

  it("읽을 수 없는 상태에서 초기화해도 백업이 다시 생기지 않는다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    localStorage.setItem(key, "{깨진 json");
    localStorage.setItem(qualityToolsStateBackupStorageKey(key), "{옛 원본");
    render(<ProductionQualityGapsPanel userId="user-a" />);
    expect(screen.getByText(/저장된 품질 도구 상태를 읽을 수 없어요/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));

    expect(screen.getByText("초기화했어요.")).toBeTruthy();
    expect(localStorage.getItem(key)).toContain('"softLockEnabled":false');
    expect(localStorage.getItem(qualityToolsStateBackupStorageKey(key))).toBeNull();
    expect(screen.queryByText(/읽을 수 없어요/)).toBeNull();
  });

  it("다른 탭 값으로 교체되면 열어 둔 초기화 확인이 닫히고 포커스가 돌아온다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const resetButton = screen.getByRole("button", { name: "초기화" });
    fireEvent.click(resetButton);
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "초기화하기" }));

    seedSoftLockOn(key);
    fireEvent(window, new StorageEvent("storage", { key }));

    expect(screen.queryByText(/초기화할까요/)).toBeNull();
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(document.activeElement).toBe(resetButton);
  });

  it("다른 탭 값으로 교체되면 열어 둔 가져오기 확인이 닫힌다", async () => {
    const key = qualityToolsStateStorageKey("user-a");
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const file = new File(
      [serializeQualityToolsState(createDefaultQualityToolsState())],
      "state.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });
    expect(await screen.findByText(/덮어쓰고 가져오기/)).toBeTruthy();

    seedSoftLockOn(key);
    fireEvent(window, new StorageEvent("storage", { key }));

    expect(screen.queryByRole("button", { name: "덮어쓰고 가져오기" })).toBeNull();
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "상태 가져오기" }));
  });

  it("다른 탭 값으로 교체되면 열어 둔 댓글 삭제 확인이 닫힌다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    seedCommentState(key);
    render(<ProductionQualityGapsPanel userId="user-a" />);
    fireEvent.change(screen.getByLabelText(/역할/), { target: { value: "reviewer" } });
    const titleInput = screen.getByLabelText(/제목/) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "입력 중인 제목" } });
    fireEvent.click(screen.getByRole("button", { name: /"말풍선 위치" 댓글 삭제$/ }));
    expect(screen.getByRole("button", { name: /삭제 확인/ })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /삭제 확인/ }));

    // 같은 댓글이 남아 있는 값으로 교체돼도 교체 전 확인은 닫혀야 한다.
    seedCommentState(key, true);
    fireEvent(window, new StorageEvent("storage", { key }));

    expect(screen.queryByRole("button", { name: /삭제 확인/ })).toBeNull();
    expect(screen.getByText("말풍선 위치")).toBeTruthy();
    expect(screen.getByRole("switch", { name: /소프트 락/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    // 다시 마운트하지 않으므로 입력 중인 제목과 역할이 남고,
    // 확인 박스에 있던 포커스는 삭제 버튼으로 돌아온다.
    expect(titleInput.value).toBe("입력 중인 제목");
    expect((screen.getByLabelText(/역할/) as HTMLSelectElement).value).toBe("reviewer");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /"말풍선 위치" 댓글 삭제$/ }),
    );
  });

  it("충돌로 덮지 않아도 열어 둔 댓글 삭제·초기화 확인이 닫힌다", () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const titleInput = screen.getByLabelText(/제목/) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "말풍선 위치" } });
    fireEvent.click(screen.getByRole("button", { name: /댓글 등록/ }));
    // 저장에 실패한 변경이 있어 다음 storage 이벤트는 충돌 경로로 간다.
    expect(screen.getByText(/이 기기에 저장하지 못했어요/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/역할/), { target: { value: "reviewer" } });
    fireEvent.change(titleInput, { target: { value: "입력 중인 제목" } });

    fireEvent.click(screen.getByRole("button", { name: /"말풍선 위치" 댓글 삭제$/ }));
    expect(screen.getByRole("button", { name: /삭제 확인/ })).toBeTruthy();
    const resetButton = screen.getByRole("button", { name: "초기화" });
    fireEvent.click(resetButton);
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();

    fireEvent(
      window,
      new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }),
    );

    // 상태는 덮이지 않지만 두 확인은 모두 닫힌다.
    expect(screen.getByText(/다른 탭에서 품질 도구 상태가 바뀌었어요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /삭제 확인/ })).toBeNull();
    expect(screen.queryByText(/초기화할까요/)).toBeNull();
    expect(screen.getByText("말풍선 위치")).toBeTruthy();
    expect(titleInput.value).toBe("입력 중인 제목");
    expect((screen.getByLabelText(/역할/) as HTMLSelectElement).value).toBe("reviewer");
    expect(document.activeElement).toBe(resetButton);

    // 충돌이 이어지는 동안 다시 연 확인도 다음 이벤트에서 닫힌다.
    fireEvent.click(resetButton);
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();
    fireEvent(
      window,
      new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }),
    );
    expect(screen.queryByText(/초기화할까요/)).toBeNull();
    expect(document.activeElement).toBe(resetButton);
  });

  it("충돌로 덮지 않아도 열어 둔 가져오기 확인이 닫힌다", async () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    fireEvent.click(softLock);
    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/이 기기에 저장하지 못했어요/)).toBeTruthy();

    const file = new File(
      [serializeQualityToolsState(createDefaultQualityToolsState())],
      "state.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });
    expect(await screen.findByText(/덮어쓰고 가져오기/)).toBeTruthy();

    fireEvent(
      window,
      new StorageEvent("storage", { key: qualityToolsStateStorageKey("user-a") }),
    );

    expect(screen.queryByRole("button", { name: "덮어쓰고 가져오기" })).toBeNull();
    // 저장하지 못한 이 탭 변경은 그대로 남는다.
    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "상태 가져오기" }));
  });

  it("상태 내보내기는 앵커를 붙여 누르고 잠시 뒤에 URL을 해제한다", () => {
    vi.useFakeTimers();
    try {
      const createObjectURL = vi.fn(() => "blob:quality-tools-state");
      const revokeObjectURL = vi.fn();
      URL.createObjectURL = createObjectURL as typeof URL.createObjectURL;
      URL.revokeObjectURL = revokeObjectURL as typeof URL.revokeObjectURL;
      const anchorClick = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => undefined);

      render(<ProductionQualityGapsPanel userId="user-a" />);
      fireEvent.click(screen.getByRole("button", { name: "상태 내보내기" }));

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(anchorClick).toHaveBeenCalledTimes(1);
      const anchor = document.querySelector('a[download="toonstudio-quality-tools-state.json"]');
      expect(anchor).toBeTruthy();
      expect(anchor?.getAttribute("href")).toBe("blob:quality-tools-state");
      // 바로 해제하지 않는다.
      expect(revokeObjectURL).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:quality-tools-state");
      expect(
        document.querySelector('a[download="toonstudio-quality-tools-state.json"]'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("내보낸 파일이 2MB를 넘으면 다시 가져올 수 없다고 경고한다", () => {
    const createObjectURL = vi.fn(() => "blob:quality-tools-state");
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as typeof URL.revokeObjectURL;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      const state = createDefaultQualityToolsState();
      localStorage.setItem(
        qualityToolsStateStorageKey("user-a"),
        serializeQualityToolsState({
          ...state,
          // 화면에 나오지 않는 필드로 파일 크기만 한도 위로 만든다.
          commentTriageItems: [{ id: "huge", authorId: "a".repeat(2 * 1024 * 1024 + 1), severity: "blocker", status: "untriaged", createdAt: "2026-12-17T10:00:00+09:00" }],
        }),
      );
      render(<ProductionQualityGapsPanel userId="user-a" />);

      fireEvent.click(screen.getByRole("button", { name: "상태 내보내기" }));

      // 내려받기는 하되, 가져오기 한도를 넘어 다시 가져올 수 없다고 알린다.
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toContain("내보낸 파일이 2MB를 넘어요");
      expect(screen.getByRole("alert").textContent).toContain("다시 가져올 수 없어요");
    } finally {
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("패널 로드 실패는 패널 안에만 안내하고 다시 시도로 복구한다", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let shouldThrow = true;
    const onRetry = vi.fn(() => {
      shouldThrow = false;
    });
    function FlakyPanel() {
      if (shouldThrow) throw new Error("청크 로드 실패");
      return <p>품질 도구 패널</p>;
    }
    render(
      <div>
        <p>랜딩의 다른 화면</p>
        <QualityToolsPanelErrorBoundary onRetry={onRetry}>
          <FlakyPanel />
        </QualityToolsPanelErrorBoundary>
      </div>,
    );

    // 실패 안내만 패널 자리에 뜨고 바깥 화면은 그대로 남는다.
    expect(screen.getByText("랜딩의 다른 화면")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("제작 품질 도구를 열지 못했어요");
    const retryButton = screen.getByRole("button", { name: /다시 시도/ });
    expect(retryButton.className).toContain("min-h-11");

    fireEvent.click(retryButton);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText("품질 도구 패널")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("패널 렌더 오류를 렌더 실패 이벤트로 알린다", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failure = new Error("패널 렌더 실패");
    const received = vi.fn();
    window.addEventListener(STUDIO_RENDER_FAILURE_EVENT, received);
    function BrokenPanel(): never { throw failure; }
    render(<QualityToolsPanelErrorBoundary onRetry={() => undefined}><BrokenPanel /></QualityToolsPanelErrorBoundary>);
    window.removeEventListener(STUDIO_RENDER_FAILURE_EVENT, received);
    const detail = (received.mock.calls[0]?.[0] as CustomEvent | undefined)?.detail;
    expect(received).toHaveBeenCalledTimes(1);
    expect(detail?.surface).toBe("production-quality-tools");
    expect(detail?.error).toBe(failure);
    expect(detail?.componentStack).toEqual(expect.any(String));
  });
});
