// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioCanvasPending3dDrops,
  peekStudioCanvasPending3dDrop,
  stageStudioCanvasPending3dDrop,
} from "../canvas/studio-canvas-drop-import";

import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { parseStudioVrmaFirstFramePose } from "./studio-vrm-vrma-drop-import";
import {
  useStudioVrmPendingCanvasDrop,
  type StudioVrmPendingCanvasDropOptions,
} from "./useStudioVrmPendingCanvasDrop";

function createSyntheticVrmaGlb(jsonDoc: Record<string, unknown>, binFloat32?: readonly number[]): File {
  const jsonText = JSON.stringify(jsonDoc);
  const rawJson = new TextEncoder().encode(jsonText);
  const jsonPad = (4 - (rawJson.byteLength % 4)) % 4;
  const jsonChunk = new Uint8Array(rawJson.byteLength + jsonPad);
  jsonChunk.set(rawJson, 0);
  jsonChunk.fill(0x20, rawJson.byteLength);

  let binChunk = new Uint8Array(0);
  if (binFloat32 && binFloat32.length > 0) {
    binChunk = new Uint8Array(binFloat32.length * 4);
    const binView = new DataView(binChunk.buffer);
    binFloat32.forEach((value, idx) => binView.setFloat32(idx * 4, value, true));
  }

  const totalLength = 12 + 8 + jsonChunk.byteLength + (binChunk.byteLength > 0 ? 8 + binChunk.byteLength : 0);
  const out = new Uint8Array(totalLength);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // glTF
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLength, true);
  dv.setUint32(12, jsonChunk.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  out.set(jsonChunk, 20);

  if (binChunk.byteLength > 0) {
    const binHeaderOffset = 20 + jsonChunk.byteLength;
    dv.setUint32(binHeaderOffset, binChunk.byteLength, true);
    dv.setUint32(binHeaderOffset + 4, 0x004e4942, true); // BIN\0
    out.set(binChunk, binHeaderOffset + 8);
  }

  return new File([out], "greeting.vrma", { type: "model/vrm" });
}

function Harness(props: StudioVrmPendingCanvasDropOptions) {
  useStudioVrmPendingCanvasDrop(props);
  return null;
}

afterEach(() => {
  cleanup();
  clearStudioCanvasPending3dDrops();
  setTestLanguage("ko");
});

describe("useStudioVrmPendingCanvasDrop & parseStudioVrmaFirstFramePose", () => {
  it("대기 중인 .vrm 캐릭터 파일을 소비해 handleFileChange로 넘기고 슬롯을 비운다", async () => {
    const vrmFile = new File(["vrm-binary"], "hero.vrm", { type: "model/vrm" });
    stageStudioCanvasPending3dDrop("3d-character-vrm", vrmFile);

    const handleFileChange = vi.fn().mockResolvedValue(undefined);
    const onApplyVrmaPose = vi.fn();
    const setLibraryError = vi.fn();
    const notify = vi.fn();

    // blocked=true 동안에는 소비하지 않는다
    const { rerender } = render(
      <Harness
        open
        blocked
        handleFileChange={handleFileChange}
        onApplyVrmaPose={onApplyVrmaPose}
        setLibraryError={setLibraryError}
        notify={notify}
      />,
    );
    expect(handleFileChange).not.toHaveBeenCalled();
    expect(peekStudioCanvasPending3dDrop("3d-character-vrm")?.file).toBe(vrmFile);

    rerender(
      <Harness
        open
        blocked={false}
        handleFileChange={handleFileChange}
        onApplyVrmaPose={onApplyVrmaPose}
        setLibraryError={setLibraryError}
        notify={notify}
      />,
    );

    await waitFor(() => {
      expect(handleFileChange).toHaveBeenCalledTimes(1);
    });
    const syntheticEvent = handleFileChange.mock.calls[0]?.[0];
    expect(syntheticEvent?.currentTarget?.files?.[0]).toBe(vrmFile);
    expect(peekStudioCanvasPending3dDrop("3d-character-vrm")).toBeNull();
    expect(setLibraryError).not.toHaveBeenCalled();
  });

  it("대기 중인 .vrma 모션 파일의 첫 프레임 관절 회전을 파싱해 포즈로 적용한다", async () => {
    // 90도 Y축 회전 쿼터니언 [0, sin(pi/4), 0, cos(pi/4)]
    const q = Math.SQRT1_2;
    const vrmaFile = createSyntheticVrmaGlb(
      {
        asset: { version: "2.0" },
        nodes: [{ name: "RightUpperArm" }, { name: "Head", rotation: [0, 0, 0, 1] }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 16 }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: "VEC4" }],
        animations: [
          {
            samplers: [{ input: 0, output: 0 }],
            channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
          },
        ],
        extensions: {
          VRMC_vrm_animation: {
            humanoid: {
              humanBones: {
                rightUpperArm: { node: 0 },
                head: { node: 1 },
              },
            },
          },
        },
      },
      [0, q, 0, q],
    );

    const directParse = await parseStudioVrmaFirstFramePose(vrmaFile);
    expect(directParse.ok).toBe(true);
    if (directParse.ok) {
      expect(directParse.boneCount).toBe(2);
      expect(directParse.bones.rightUpperArm?.rotation?.[1]).toBeCloseTo(Math.PI / 2, 4);
      expect(directParse.bones.head?.rotation).toEqual([0, 0, 0]);
    }

    stageStudioCanvasPending3dDrop("3d-motion-vrma", vrmaFile);
    const handleFileChange = vi.fn().mockResolvedValue(undefined);
    const onApplyVrmaPose = vi.fn();
    const setLibraryError = vi.fn();
    const notify = vi.fn();

    render(
      <Harness
        open
        blocked={false}
        handleFileChange={handleFileChange}
        onApplyVrmaPose={onApplyVrmaPose}
        setLibraryError={setLibraryError}
        notify={notify}
      />,
    );

    await waitFor(() => {
      expect(onApplyVrmaPose).toHaveBeenCalledTimes(1);
    });
    expect(onApplyVrmaPose.mock.calls[0]?.[1]).toBe("greeting.vrma");
    expect(onApplyVrmaPose.mock.calls[0]?.[2]).toBe(2);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("greeting.vrma"), "success");
    expect(peekStudioCanvasPending3dDrop("3d-motion-vrma")).toBeNull();
  });

  it("손상된 .vrma 파일 또는 .vrm 업로드 실패 시 예외 없이 한글 오류 안내로 폴백한다", async () => {
    const corruptVrma = new File(["not-a-glb-file"], "corrupt.vrma", { type: "model/vrm" });
    stageStudioCanvasPending3dDrop("3d-motion-vrma", corruptVrma);

    const handleFileChange = vi.fn().mockRejectedValue(new Error("VRM 저장 실패"));
    const onApplyVrmaPose = vi.fn();
    const setLibraryError = vi.fn();
    const notify = vi.fn();

    render(
      <Harness
        open
        blocked={false}
        handleFileChange={handleFileChange}
        onApplyVrmaPose={onApplyVrmaPose}
        setLibraryError={setLibraryError}
        notify={notify}
      />,
    );

    await waitFor(() => {
      expect(setLibraryError).toHaveBeenCalledWith(expect.stringContaining("VRMA 모션 파일"));
    });
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("VRMA 모션 파일"), "error");
    expect(onApplyVrmaPose).not.toHaveBeenCalled();

    cleanup();
    const badVrm = new File(["bad"], "broken.vrm", { type: "model/vrm" });
    stageStudioCanvasPending3dDrop("3d-character-vrm", badVrm);
    const setLibraryError2 = vi.fn();
    const notify2 = vi.fn();

    render(
      <Harness
        open
        blocked={false}
        handleFileChange={handleFileChange}
        onApplyVrmaPose={onApplyVrmaPose}
        setLibraryError={setLibraryError2}
        notify={notify2}
      />,
    );

    await waitFor(() => {
      expect(setLibraryError2).toHaveBeenCalledWith("VRM 저장 실패");
    });
    expect(notify2).toHaveBeenCalledWith("VRM 저장 실패", "error");
  });

  it("영어 화면에서는 실패와 적용을 모두 영어로 알린다", async () => {
    setTestLanguage("en");
    const setLibraryError = vi.fn();
    const notify = vi.fn();
    const harness = (handleFileChange: StudioVrmPendingCanvasDropOptions["handleFileChange"]) => (
      <Harness open blocked={false} handleFileChange={handleFileChange} onApplyVrmaPose={vi.fn()} setLibraryError={setLibraryError} notify={notify} />
    );
    stageStudioCanvasPending3dDrop("3d-motion-vrma", new File(["not-a-glb-file"], "corrupt.vrma", { type: "model/vrm" }));
    render(harness(vi.fn().mockResolvedValue(undefined)));
    await waitFor(() => expect(setLibraryError).toHaveBeenCalledOnce());
    cleanup();
    stageStudioCanvasPending3dDrop("3d-character-vrm", new File(["bad"], "broken.vrm", { type: "model/vrm" }));
    render(harness(vi.fn().mockRejectedValue("거절")));
    await waitFor(() => expect(setLibraryError).toHaveBeenCalledTimes(2));
    const told = [...setLibraryError.mock.calls, ...notify.mock.calls].map(([message]) => String(message));
    expect(told).toHaveLength(4);
    expect(told.join("\n")).not.toMatch(/[가-힣]/u);
  });
});
