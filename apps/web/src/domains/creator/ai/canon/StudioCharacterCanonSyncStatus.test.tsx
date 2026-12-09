// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCharacterCanonSyncStatus } from "./StudioCharacterCanonSyncStatus";
import { buildCharacterCanonSheet, emptyCharacterCanonDocument } from "./studio-character-canon";
import { initialCharacterCanonSyncState, type CharacterCanonSyncState } from "./studio-character-canon-sync";

function canon(patch: Partial<CharacterCanonSyncState> = {}) {
  const state = { ...initialCharacterCanonSyncState("owner-a"), hydrated: true, status: "synced" as const, ...patch };
  return {
    sheets: state.document.sheets, usageCount: 0, hydrated: state.hydrated, isGuest: state.ownerId === null,
    ownerKey: state.ownerId ?? "guest", syncState: state,
    retrySync: vi.fn(async () => undefined), resolveSyncConflict: vi.fn(), importDeviceSheets: vi.fn(),
    saveSheet: vi.fn(() => ({ ok: false as const, errors: [] })), deleteSheet: vi.fn(), recordUsage: vi.fn(),
    usageForCharacter: () => [], sheetById: () => null, replaceDocument: vi.fn(), empty: emptyCharacterCanonDocument(),
  };
}
afterEach(cleanup);

describe("캐논 실제 동기화 안내", () => {
  it("로컬 사용과 서버 저장 완료를 구별한다", () => {
    const local = canon({ ownerId: null, status: "local" });
    const { rerender } = render(<StudioCharacterCanonSyncStatus canon={local} />);
    expect(screen.getByRole("status").textContent).toContain("게스트 캐논");
    expect(screen.queryByText(/계정에 동기화했어요/u)).toBeNull();
    rerender(<StudioCharacterCanonSyncStatus canon={canon()} />);
    expect(screen.getByRole("status").textContent).toContain("계정에 동기화했어요");
  });

  it("임시 이미지 실패를 성공으로 표시하지 않고 재시도를 연결한다", () => {
    const model = canon({ status: "error", issue: "temporary_reference", dirty: true });
    render(<StudioCharacterCanonSyncStatus canon={model} />);
    expect(screen.getByRole("alert").textContent).toContain("임시 이미지 주소");
    expect(screen.getByRole("status").textContent).toContain("동기화하지 못했어요");
    fireEvent.click(screen.getByRole("button", { name: "동기화 다시 시도" }));
    expect(model.retrySync).toHaveBeenCalledOnce();
  });

  it("충돌 시 자동 덮어쓰지 않고 두 선택을 구분한다", () => {
    const model = canon({ status: "conflict", conflict: { ownerId: "owner-a", revision: 3, document: emptyCharacterCanonDocument(), updatedAt: null } });
    render(<StudioCharacterCanonSyncStatus canon={model} />);
    expect(model.resolveSyncConflict).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "현재 초안 대신 서버 버전 사용" }));
    expect(model.resolveSyncConflict).toHaveBeenLastCalledWith("server");
    fireEvent.click(screen.getByRole("button", { name: "현재 초안으로 서버 버전 덮어쓰기" }));
    expect(model.resolveSyncConflict).toHaveBeenLastCalledWith("local");
  });

  it("서버 복원 도중 기기 가져오기를 막고 명시적으로 누른 뒤에만 가져온다", () => {
    const device = buildCharacterCanonSheet({ name: "기기 주인공", appearance: "은발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null });
    const model = canon({ status: "loading", deviceSheets: [device] });
    const { rerender } = render(<StudioCharacterCanonSyncStatus canon={model} />);
    fireEvent.click(screen.getByRole("button", { name: /기기 캐릭터를 현재 계정으로/u }));
    expect(model.importDeviceSheets).not.toHaveBeenCalled();
    rerender(<StudioCharacterCanonSyncStatus canon={{ ...model, syncState: { ...model.syncState, status: "synced" } }} />);
    fireEvent.click(screen.getByRole("button", { name: /기기 캐릭터를 현재 계정으로/u }));
    expect(model.importDeviceSheets).toHaveBeenCalledOnce();
  });
});
