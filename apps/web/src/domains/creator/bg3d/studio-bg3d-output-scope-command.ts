import { parseStudioBg3dOutputObjectScope, type StudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import type { StudioBg3dSkpInteractionCommandHost } from "./studio-bg3d-skp-interaction-command";

export interface StudioBg3dOutputScopeHost extends Omit<StudioBg3dSkpInteractionCommandHost, "modelRoot"> {
  readonly selectedIds: ReadonlySet<string>;
}

/** 선택은 명령 시점의 ID로 저장하며 실행 취소 하나로 전체 범위를 복원한다. */
export function commitStudioBg3dOutputScope(host: StudioBg3dOutputScopeHost,
  mode: StudioBg3dOutputObjectScope["mode"] | "all", expectedRevision: number, expectedSession: object | null): void {
  const live = host.live.current, session = host.session.current, attachments = host.attachments.current;
  if (!session || session !== expectedSession || !host.isAvailable() || live.revision !== expectedRevision) {
    throw new Error("현재 장면의 진행 중인 작업이 끝난 뒤 출력 범위를 바꿔 주세요.");
  }
  const known = new Set([...live.primitives, ...live.customModels].map((node) => node.id));
  const nodeIds = [...host.selectedIds];
  if (mode !== "all" && (nodeIds.length === 0 || nodeIds.some((id) => !known.has(id)))) throw new Error("출력할 배경 객체를 먼저 선택해 주세요.");
  const objectScope = mode === "all" ? null : parseStudioBg3dOutputObjectScope({ mode, nodeIds });
  if (JSON.stringify(live.document.output.objectScope ?? null) === JSON.stringify(objectScope)) return;
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({ primitives: live.primitives, customModels: live.customModels,
    attachmentByStorageModelId: attachments, baseDocument: { ...live.document, output: { ...live.document.output, objectScope } } });
  if (!adapted.ok || adapted.value.diagnostics.length || adapted.value.omittedDiagnosticCount
    || adapted.value.counts.emittedPrimitives !== live.primitives.length || adapted.value.counts.emittedCustomModels !== live.customModels.length) {
    throw new Error("현재 장면을 손실 없이 저장할 수 없어 출력 범위를 바꾸지 않았어요.");
  }
  if (!host.isAvailable() || host.live.current !== live || host.session.current !== session || host.attachments.current !== attachments) {
    throw new Error("검증 중 장면이 바뀌어 출력 범위를 바꾸지 않았어요.");
  }
  const before = createStudioBg3dHistorySnapshot(live);
  host.commitHistory(live.primitives, live.customModels, adapted.value.document, before,
    { commandId: "studio.bg3d.output.object-scope", label: "출력 객체 범위", source: "menu" });
  host.replace({ document: adapted.value.document });
}
