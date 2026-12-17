// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionQualityGapsPanel } from "./ProductionQualityGapsPanel";
import {
  QUALITY_TOOLS_STATE_STORAGE_KEY,
  createDefaultQualityToolsState,
  qualityToolsStateStorageKey,
  serializeQualityToolsState,
} from "./quality-tools-state-model";

afterEach(() => {
  cleanup();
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

describe("ProductionQualityGapsPanel", () => {
  it("품질 도구 열네 개와 베타 시범 서비스 안내를 보여 준다", () => {
    render(<ProductionQualityGapsPanel />);

    expect(screen.getByRole("heading", { name: "제작 품질 도구" })).toBeTruthy();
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
    expect(screen.getByText(/같은 역할로는 검증할 수 없어요/)).toBeTruthy();
    expect(screen.getByText(/역할은 직접 고르는 값이에요/)).toBeTruthy();
  });

  it("설정 토글을 켜고 끄면 스위치 상태가 바뀐다", () => {
    render(<ProductionQualityGapsPanel />);

    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    const quietHours = screen.getByRole("switch", { name: /조용한 시간 22:00–08:00/ });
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
    expect(screen.getByRole("switch", { name: /조용한 시간 22:00–08:00/ })).toBeTruthy();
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
    expect(screen.getByRole("link", { name: "설정으로 이동" }).getAttribute("href")).toBe(
      "#quality-tools-settings",
    );
    expect(document.getElementById("quality-tools-settings")).toBeTruthy();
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
    const quietHours = screen.getByRole("switch", { name: /조용한 시간 23:30–08:00/ });
    expect(quietHours.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(quietHours);
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"startMinuteOfDay":1410',
    );

    fireEvent.change(end, { target: { value: "07:15" } });
    expect(localStorage.getItem(qualityToolsStateStorageKey("user-a"))).toContain(
      '"endMinuteOfDay":435',
    );
    expect(screen.getByRole("switch", { name: /조용한 시간 23:30–07:15/ })).toBeTruthy();

    // 시작과 종료가 같아지면 적용하지 않고 알린다.
    fireEvent.change(end, { target: { value: "23:30" } });
    expect(screen.getByText(/시작과 종료가 같으면/)).toBeTruthy();
    expect(end.value).toBe("07:15");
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
        }),
      ],
      "state.json",
      { type: "application/json" },
    );
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), { target: { files: [file] } });

    expect(await screen.findByText(/댓글 1개를 가져와요/)).toBeTruthy();
    expect(screen.getByText(/버려지는 항목은 2개예요/)).toBeTruthy();
    expect(screen.queryByText(/가져올 댓글이 없어요/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "덮어쓰고 가져오기" }));
    expect(screen.getByText("상태를 가져왔어요.")).toBeTruthy();
    expect(screen.getByText(/가져온 댓글/)).toBeTruthy();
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

  it("저장에 실패하면 설정 성공 안내를 띄우지 않는다", () => {
    vi.stubGlobal("localStorage", undefined);
    render(<ProductionQualityGapsPanel userId="user-a" />);

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));

    expect(screen.queryByText("초기화했어요.")).toBeNull();
    expect(screen.getByText(/초기화한 상태를 이 기기에 저장하지 못했어요/)).toBeTruthy();
  });
});
