import { readFileSync } from "node:fs";

/** Extracted StudioVrmPoser implementation files used by source-scan tests. */
export const STUDIO_VRM_POSER_IMPLEMENTATION_FILES = [
  "./StudioVrmPoserTypes.ts",
  "./StudioVrmViewportHelpers.tsx",
  "./StudioVrmViewportUtils.ts",
  "./StudioVrmActor.tsx",
  "./useStudioVrmSurfacePaintTool.ts",
  "./StudioVrmPoserHost.ts",
  "./useStudioVrmPoserController.ts",
  "./useStudioVrmPoserState.ts",
  "./useStudioVrmPoserRuntimeA.ts",
  "./useStudioVrmPoserIk.ts",
  "./useStudioVrmPoserRuntimeB.ts",
  "./useStudioVrmPoserBroadcast.ts",
  "./useStudioVrmPoserRuntimeC.ts",
  "./useStudioVrmPoserPoseLibrary.ts",
  "./useStudioVrmPoserShare.ts",
  "./useStudioVrmPoserRuntimeD.ts",
  "./useStudioVrmPoserInstall.ts",
  "./useStudioVrmPoserPoseEdit.ts",
  "./studio-vrm-poser-costume-wardrobe-actions.ts",
  "./useStudioVrmPoserRuntimeE.ts",
  "./StudioVrmPoser.tsx",
  "./StudioVrmPoserDialog.tsx",
  "./StudioVrmPoserViewport.tsx",
  "./studio-vrm-viewport-hint-i18n.ts",
  "./studio-vrm-surface-paint-status-i18n.ts",
  "./StudioVrmViewportPropAttachments.tsx",
  "./StudioVrmPoserPanelBodyA.tsx",
  "./StudioVrmJointHandleCard.tsx",
  "./StudioVrmPoseLibrarySection.tsx",
  "./StudioVrmPoserPanelBodyB.tsx",
  "./StudioVrmWebtoonPoseSection.tsx",
  "./StudioVrmJointFineTuneSection.tsx",
  "./StudioVrmPoserPanelBodyC.tsx",
  "./StudioVrmPoserPanelBodyD.tsx",
] as const;

export function readStudioVrmPoserImplementationSource(baseUrl: string | URL = import.meta.url): string {
  return STUDIO_VRM_POSER_IMPLEMENTATION_FILES.map((file) =>
    readFileSync(new URL(file, baseUrl), "utf8"),
  ).join("\n");
}

/** 원고 삽입·연결 컷 갱신·배경 이동이 공유하는 본문과 호스트 연결부를 같은 모듈에서 확인한다. */
export function readStudioVrmInsertFrameSource() {
  const runtime = readFileSync(new URL("./useStudioVrmPoserRuntimeE.ts", import.meta.url), "utf8");
  const start = runtime.indexOf("async function handleInsertFrame(");
  const bindings = runtime.indexOf("Object.assign(h, {", start);
  if (start < 0 || bindings < 0) throw new Error("공통 캡처 함수와 호스트 연결부를 확인할 수 없습니다.");
  return { handler: runtime.slice(start, bindings), bindings: runtime.slice(bindings) };
}
