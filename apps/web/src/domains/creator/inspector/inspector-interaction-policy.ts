import type { Tool } from "../workspace/editor-tool-model";

export interface StudioInspectorInteractionGate {
  disabled: boolean;
  reason?: string;
}

export interface StudioInspectorInteractionPolicy {
  global: StudioInspectorInteractionGate;
  page: StudioInspectorInteractionGate;
  selection: StudioInspectorInteractionGate;
  reasons: string[];
}

export interface StudioInspectorInteractionPolicyInput {
  saving: boolean;
  collaborationDocumentLocked: boolean;
  activeSurfaceReviewLocked: boolean;
  selectedContentMutationLocked: boolean;
  masterEditMode: boolean;
}

/** 화면이 `useBilingual`을 넘기면 까닭을 화면 언어로 만든다. */
type Bilingual = (ko: string, en: string) => string;
const inKorean: Bilingual = (ko) => ko;

export function resolveStudioInspectorInteractionPolicy(
  input: StudioInspectorInteractionPolicyInput,
  bt: Bilingual = inKorean,
): StudioInspectorInteractionPolicy {
  const globalReason = input.collaborationDocumentLocked
    ? bt("공동 문서 편집 권한이 없어 변경할 수 없어요.", "You don't have permission to edit this shared document.")
    : input.saving
      ? bt("저장이 끝난 뒤 변경할 수 있어요.", "You can make changes once saving finishes.")
      : input.activeSurfaceReviewLocked
        ? bt("검토 잠금을 해제한 뒤 변경할 수 있어요.", "Turn off the review lock to make changes.")
        : undefined;
  const global = globalReason
    ? { disabled: true, reason: globalReason }
    : { disabled: false };
  const page =
    global.disabled || !input.masterEditMode
      ? global
      : {
          disabled: true,
          reason: bt("마스터 편집을 마친 뒤 페이지 설정을 변경할 수 있어요.", "Finish editing the master to change page settings."),
        };
  const selection =
    global.disabled || !input.selectedContentMutationLocked
      ? global
      : {
          disabled: true,
          reason: bt("선택한 레이어의 잠금을 해제한 뒤 변경할 수 있어요.", "Unlock the selected layer to make changes."),
        };

  return {
    global,
    page,
    selection,
    reasons: studioInspectorDisabledReasons(input, bt),
  };
}

export function studioInspectorDisabledReasons(
  input: StudioInspectorInteractionPolicyInput,
  bt: Bilingual = inKorean,
): string[] {
  return [
    input.masterEditMode
      ? bt("마스터 편집 중에는 페이지 우측 패널의 일부 조작이 잠길 수 있어요.", "Some controls in this panel may be locked while you edit the master.")
      : null,
    input.collaborationDocumentLocked
      ? bt("협업 문서 권한 때문에 편집이 잠겨 있어요.", "Your permissions on this shared document don't allow editing.")
      : null,
    input.saving
      ? bt("저장이 끝날 때까지 잠시 편집할 수 없어요.", "Editing is paused until saving finishes.")
      : null,
    input.activeSurfaceReviewLocked
      ? bt("지금 작업면에 검토 잠금이 켜져 있어 패널에서 편집할 수 없어요.", "This page is locked for review, so you can't edit from the panel.")
      : null,
    input.selectedContentMutationLocked
      ? bt("선택한 레이어가 잠겨 있어 오른쪽 패널의 일부 조작이 막혀요.", "The selected layer is locked, so some controls in the right panel are off.")
      : null,
  ].filter((reason): reason is string => reason !== null);
}

export function studioInspectorToolToggleDisabled(
  gate: StudioInspectorInteractionGate,
  active: boolean,
): boolean {
  return gate.disabled && !active;
}

export type StudioInspectorContentMode = "drawing" | "selection" | "empty";

export function resolveStudioInspectorContentMode(input: {
  tool: Tool;
  hasSelection: boolean;
}): StudioInspectorContentMode {
  if (input.tool === "draw") return "drawing";
  return input.hasSelection ? "selection" : "empty";
}
