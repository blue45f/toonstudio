import { useCallback, useEffect, useRef, useState } from "react";

import { applyCharacterDocumentToHost, characterHostDocumentKey } from "../runtime/character-document-host-runtime";

import type { CharacterDocumentV2 } from "../document/character-document";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";
import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

type HostRequest = {
  readonly owner: CharacterAuthoringAuthorityHookResult["authority"];
  readonly vrm: unknown;
  readonly request: string;
};

type HostReceipt = {
  readonly step: HostRequest;
  readonly key: string;
  readonly error: string | null;
  readonly pending: boolean;
};

// 체형 드래그는 뼈의 임시 위치로 표시하며 실제 리그·의상 재구성은 확정 시 한 번 수행한다.
const targetDocument = (state: CharacterAuthoringAuthorityHookResult["snapshot"]) => state.previewCommandId?.startsWith("shaper.body/")
    ? state.document : state.previewDocument ?? state.document;

export function useCharacterDocumentHostRuntime({ h, binding, current, authoring }: {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly current: CharacterDocumentV2;
  readonly authoring: CharacterAuthoringAuthorityHookResult;
}) {
  const { setRuntimeSyncPending } = authoring;
  const applied = useRef<HostRequest | null>(null);
  const [receipt, setReceipt] = useState<HostReceipt | null>(null);
  const [attempt, setAttempt] = useState(0);
  const target = targetDocument(authoring.snapshot);
  const unsupported = target.surfacePaint.layers.some((layer) => layer.atlasResourceHash) ? ["외부 텍스처 atlas"] : [];
  const key = characterHostDocumentKey(target);
  const isCurrent = receipt?.step.owner === authoring.authority && receipt.step.vrm === h.vrm && receipt.key === key;
  const pending = authoring.hydrated && h.status === "ready" && (!isCurrent || receipt.pending);
  const error = isCurrent ? receipt.error : null;
  useEffect(() => {
    if (!authoring.hydrated || h.status !== "ready" || binding.compareActive || binding.previewEntryId || binding.busyReason) return;
    // 호환 projection effect가 같은 flush에서 authority를 갱신할 수 있다.
    const snapshot = authoring.authority.getSnapshot();
    const nextTarget = targetDocument(snapshot);
    const currentKey = characterHostDocumentKey(nextTarget);
    const request = `${currentKey}/${JSON.stringify([current.recipe, current.colors, current.customControls, current.expression, current.render, h.avatarForgeState])}`;
    if (applied.current?.owner === authoring.authority && applied.current.vrm === h.vrm && applied.current.request === request) return;
    const step = { owner: authoring.authority, vrm: h.vrm, request };
    applied.current = step;
    setRuntimeSyncPending("host", true);
    const result = applyCharacterDocumentToHost({ h, binding, current, target: nextTarget });
    setReceipt({ step, key: currentKey, error: result.reason, pending: result.pending });
    if (!result.pending) setRuntimeSyncPending("host", false);
  }, [h, binding, current, authoring, key, attempt, setRuntimeSyncPending]);
  useEffect(() => {
    if (!receipt?.pending) return;
    // 얼굴·머리·옷·팔레트가 순서대로 바뀐다. 같은 문서라도 한 단계 진행할 때마다 대기를 새로 시작한다.
    let active = true;
    const timeout = window.setTimeout(() => {
      // 실행 취소·재시도로 같은 문서를 다시 읽어도 먼저 끝난 요청이 현재 잠금을 해제하면 안 된다.
      if (!active || applied.current !== receipt.step) return;
      setReceipt((latest) => latest === receipt && latest.pending
        ? { ...latest, pending: false, error: "캐릭터 런타임이 문서 적용을 확인하지 못했어요. 모델 상태를 확인한 뒤 다시 시도해 주세요." } : latest);
      setRuntimeSyncPending("host", false);
    }, 5000);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [receipt, setRuntimeSyncPending]);
  const retry = useCallback(() => { applied.current = null; setAttempt((value) => value + 1); }, []);
  return { error, retry, pending, unsupported };
}
