import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBg3dGlbAttachment } from "../../bg3d/studio-bg3d-scene-document";
import { createStudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import { admitStudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import { importedRigSkinFixture } from "./studio-mannequin-imported-rig-test-fixture";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function fixture() {
  const skin = importedRigSkinFixture(), dispose = vi.fn(skin.dispose);
  const model = normalizeStudioBg3dGlbAttachment({ id: "model-1", name: "직접 만든 모델.glb", mime: "model/gltf-binary", byteSize: 2_000,
    hash: "sha256:" + "a".repeat(64), rights: { status: "owned", commercialUse: true, attributionRequired: false }, source: "upload" });
  if (!model) throw new Error("Invalid canonical model fixture");
  const admitted = admitStudioMannequinImportedRig(skin.root, skin.mapping);
  const paths = Object.fromEntries([...skin.mapping].map(([id, bone]) => {
    const path = admitted.bonePaths.get(bone); if (!path) throw new Error("Missing path"); return [id, path];
  }));
  const candidate = createStudioMannequinImportedCandidate({ root: skin.root, model, dispose, maximumModelBytes: 10_000 });
  cleanups.push(candidate.dispose);
  return { skin, paths, candidate, dispose };
}

describe("검증한 외부 모델 후보의 소유권", () => {
  it("취소하거나 중복 정리해도 pending 자산을 한 번만 해제한다", () => {
    const f = fixture(); f.candidate.dispose(); f.candidate.dispose();
    expect(f.dispose).toHaveBeenCalledTimes(1); expect(f.candidate.available).toBe(false);
    expect(() => f.candidate.attach(f.paths, () => undefined)).toThrowError(/no longer available/u);
  });
  it("적용 뒤 패널 정리는 자산을 버리지 않고 장면 disposer에 소유권을 넘긴다", () => {
    const f = fixture();
    const ownerDispose = f.candidate.attach(f.paths, (rig, descriptor, dispose) => {
      expect(rig.root).toBe(f.skin.root); expect(descriptor.model.hash).toBe(f.candidate.model.hash); return dispose;
    });
    f.candidate.dispose(); expect(f.dispose).not.toHaveBeenCalled();
    expect(f.candidate.available).toBe(false);
    ownerDispose(); ownerDispose(); expect(f.dispose).toHaveBeenCalledTimes(1);
  });
  it("매핑 또는 수락 단계 실패가 소유권을 거짓으로 넘기지 않는다", () => {
    const f = fixture(), accept = vi.fn();
    expect(() => f.candidate.attach({}, accept)).toThrowError(/mapping/u);
    expect(accept).not.toHaveBeenCalled();
    expect(() => f.candidate.attach(f.paths, () => { throw new Error("Refused candidate"); })).toThrowError("Refused candidate");
    expect(f.candidate.available).toBe(true); expect(f.dispose).not.toHaveBeenCalled();
    f.candidate.dispose(); expect(f.dispose).toHaveBeenCalledTimes(1);
  });
});
