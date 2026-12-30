import { useMemo } from "react";

import { chooseStageAssetProfile } from "../bg3d/studio-stage-asset-profile";
import { resolveStudio3dUploadLimitPolicy } from "../import-safety/studio-3d-upload-limit-policy";
import type { Studio3dGenerationArtifactRevision, Studio3dGenerationHttpClient } from "./studio-3d-generation-client";
import { useStudio3dHandoffAccount } from "./studio-3d-handoff-account";

/** 한 계정의 한 결과만 미리보기 수명 동안 보관한다. 배치·저장 직전에는 같은 검증본을 넘긴다. */
export function useStudioGeneratedPreview(
  client: Pick<Studio3dGenerationHttpClient, "downloadArtifact">,
  revision: Studio3dGenerationArtifactRevision | undefined,
) {
  const account = useStudio3dHandoffAccount();
  return useMemo(() => {
    if (!revision || !account.isCurrent()) return undefined;
    const profile = chooseStageAssetProfile({});
    const limit = resolveStudio3dUploadLimitPolicy({ profile }).maxLocalModelBytes;
    if (revision.byteLength < 20 || revision.byteLength > limit) return undefined;
    const { id, byteLength: size } = revision;
    let cached: File | undefined;
    async function load(signal: AbortSignal) {
      signal.throwIfAborted();
      if (!account.isCurrent()) throw new Error("preview-session-changed");
      const controller = new AbortController();
      const stop = account.onChange(() => controller.abort());
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      try {
        controller.signal.throwIfAborted();
        const blob = await client.downloadArtifact(id, controller.signal);
        controller.signal.throwIfAborted();
        if (!account.isCurrent() || blob.size !== size) throw new Error("preview-unavailable");
        const file = new File([blob], "model.glb", { type: "model/gltf-binary" });
        cached = file;
        signal.addEventListener("abort", () => {
          if (cached === file) cached = undefined;
        }, { once: true });
        return file;
      } finally {
        stop();
        signal.removeEventListener("abort", cancel);
      }
    }
    return {
      profile,
      file: { load },
      take() {
        const file = cached;
        cached = undefined;
        return account.isCurrent() ? file : undefined;
      },
    };
  }, [account, client, revision]);
}
