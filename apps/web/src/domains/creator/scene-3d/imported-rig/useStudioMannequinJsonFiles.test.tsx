// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, serializeStudioMannequinState, type StudioMannequinPersistentState } from "../studio-mannequin-poses";
import { useStudioMannequinJsonFiles } from "./useStudioMannequinJsonFiles";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

interface PendingHydration {
  readonly state: StudioMannequinPersistentState;
  readonly userEdit: boolean;
  readonly beforeCommit: (() => void) | undefined;
  readonly resolve: (revision: number) => void;
  readonly reject: (cause: unknown) => void;
}

function poseState(pelvisX: number): StudioMannequinPersistentState {
  return { params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
    pose: { ...createStudioMannequinRestPose(), pelvisOffset: [pelvisX, 0, 0] } };
}

function setup() {
  let revision = 0;
  const base = poseState(0);
  const readers: { reader: FileReader; file: Blob }[] = [];
  const operations: PendingHydration[] = [];
  // 실제 FileReader 인스턴스의 읽기 완료 시점만 제어한다. 파서는 정본 JSON을 읽는다.
  vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader, file: Blob) {
    readers.push({ reader: this, file });
  });
  const recordHistory = vi.fn(), applyState = vi.fn<(state: StudioMannequinPersistentState) => void>();
  const setError = vi.fn<(message: string | null) => void>();
  const setCaptureNotice = vi.fn<(message: string | null) => void>();
  // 자산 검증의 완료를 지연하는 단위 경계다. 장면이나 제공자 실행을 모방하지 않는다.
  const hydrate = vi.fn((state: StudioMannequinPersistentState, userEdit: boolean, beforeCommit?: () => void) =>
    new Promise<number>((resolve, reject) => { operations.push({ state, userEdit, beforeCommit, resolve, reject }); }));
  function Harness() {
    const files = useStudioMannequinJsonFiles({ active: true, getScene: () => null, getRevision: () => revision,
      contextKey: "document:a", imported: undefined, readSnapshot: () => base, getFallbackParams: () => base.params,
      hydrate, recordHistory, setError, setCaptureNotice, failureMessage: "모델을 복원하지 못했어요." });
    return <input type="file" aria-label="포즈 JSON 파일" onChange={files.handleImportJson} />;
  }
  const view = render(<Harness />);
  function selectFile(name: string, state: StudioMannequinPersistentState) {
    const text = serializeStudioMannequinState(state), file = new File([text], name, { type: "application/json" });
    fireEvent.change(view.getByLabelText("포즈 JSON 파일"), { target: { files: [file] } });
    const pending = readers.at(-1);
    if (!pending || pending.file !== file) throw new Error("The selected file did not start a reader.");
    return () => {
      Object.defineProperty(pending.reader, "result", { configurable: true, value: text });
      pending.reader.dispatchEvent(new ProgressEvent("load"));
    };
  }
  function operation(index: number) {
    const value = operations[index];
    if (!value) throw new Error("The selected file did not reach hydration.");
    return value;
  }
  function commit(value: PendingHydration) {
    if (!value.beforeCommit) throw new Error("The JSON import did not provide a commit boundary.");
    value.beforeCommit();
    applyState(value.state);
    revision += 1;
    value.resolve(revision);
  }
  return { selectFile, operation, commit, hydrate, recordHistory, applyState, setError, setCaptureNotice,
    getRevision: () => revision, edit: () => { revision += 1; } };
}

describe("포즈 JSON 파일 선택과 비동기 적용의 동일 요청 경계", () => {
  it("A를 검증하는 동안 B를 선택하면 A는 기록·상태 적용 전에 중단되고 B만 정상 적용한다", async () => {
    const s = setup();
    const finishA = s.selectFile("a.mannequin", poseState(0.1));
    act(finishA);
    expect(s.hydrate).toHaveBeenCalledTimes(1);
    const first = s.operation(0);
    expect(first.userEdit).toBe(true);
    const finishB = s.selectFile("b.mannequin", poseState(0.2));

    let abort: unknown;
    await act(async () => {
      try { s.commit(first); } catch (cause) { abort = cause; first.reject(cause); }
    });
    expect(abort).toBeInstanceOf(DOMException);
    expect(abort).toMatchObject({ name: "AbortError" });
    expect(s.recordHistory).not.toHaveBeenCalled();
    expect(s.applyState).not.toHaveBeenCalled();
    expect(s.getRevision()).toBe(0);
    expect(s.setError).not.toHaveBeenCalled();
    expect(s.setCaptureNotice).not.toHaveBeenCalled();

    act(finishB);
    expect(s.hydrate).toHaveBeenCalledTimes(2);
    const second = s.operation(1);
    expect(second.userEdit).toBe(true);
    expect(second.state.pose.pelvisOffset).toEqual([0.2, 0, 0]);
    await act(async () => { s.commit(second); });
    expect(s.recordHistory).toHaveBeenCalledTimes(1);
    expect(s.applyState).toHaveBeenCalledTimes(1);
    expect(s.applyState).toHaveBeenCalledWith(second.state);
    expect(s.getRevision()).toBe(1);
    expect(s.setError).toHaveBeenCalledTimes(1);
    expect(s.setError).toHaveBeenCalledWith(null);
    expect(s.setCaptureNotice).not.toHaveBeenCalled();
  });

  it("파일 선택 뒤 포즈를 편집하면 늦은 자산 검증 오류가 현재 문서의 안내를 덮어쓰지 않는다", async () => {
    const s = setup();
    const finish = s.selectFile("a.mannequin", poseState(0.1));
    act(finish);
    expect(s.hydrate).toHaveBeenCalledTimes(1);
    const pending = s.operation(0);
    s.edit();
    await act(async () => { pending.reject(new Error("The selected asset failed validation.")); });
    expect(s.getRevision()).toBe(1);
    expect(s.recordHistory).not.toHaveBeenCalled();
    expect(s.applyState).not.toHaveBeenCalled();
    expect(s.setError).not.toHaveBeenCalled();
    expect(s.setCaptureNotice).not.toHaveBeenCalled();
  });
});
