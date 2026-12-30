import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/shared/lib/store";

import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { matchesCharacterSurfaceInkProjection } from "../surface-ink/character-surface-ink-three-mesh";
import { firstCutDifference, linkedCutCameraMatches, readLinkedCutPngSize } from "../../vrm/studio-vrm-linked-cut-frame";
import { createLinkedCutAttachmentReceipts } from "./linked-cut-attachment-receipts";

import type { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import type { StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export interface LinkedCutCaptureRequest {
  readonly documentId: string;
  readonly revision: number;
  readonly onFailure: (reason: string) => void;
}

type Workbench = ReturnType<typeof useCharacterPlatformWorkbench>;
type Props = {
  request?: LinkedCutCaptureRequest;
  scene?: StudioVrmSceneDocument;
  src?: string;
  documentId?: string;
  h: StudioVrmPoserHost;
  controller: Workbench;
};

function renderProblem({ hostRuntime, poseRuntime }: Workbench) {
  return hostRuntime.error || poseRuntime.runtimeError
    || (hostRuntime.unsupported.length ? "현재 3D 화면에서 외부 아틀라스 복원을 확인할 수 없어요." : null);
}

function attachments(h: StudioVrmPoserHost) {
  return { props: h.vrmPropItems, wardrobe: h.wardrobeState, autoHide: h.wardrobeAutoHide, costume: h.costumeState };
}

// 무늬 이미지는 장면 직렬화에서 빠진다. 장착 설정의 배열과 객체만 복사하고 원본 문자열은 그대로 쓴다.
function snapshotAttachmentValues(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snapshotAttachmentValues);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, snapshotAttachmentValues(part)]));
}

export function useLinkedCutCapture(props: Props) {
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const [receipts] = useState(createLinkedCutAttachmentReceipts);
  const items = props.h.vrmPropItems;
  useLayoutEffect(() => receipts.retainProps(items ?? []), [receipts, items]);
  const attachmentIssue = useCallback((h: StudioVrmPoserHost) =>
    receipts.issue(h.vrmPropItems ?? [], h.wardrobeState ?? {}), [receipts]);

  const documentId = props.request?.documentId;
  const revision = props.request?.revision;
  const onFailure = props.request?.onFailure;
  const { scene, src } = props;
  // 같은 캐릭터·수정 번호의 반복 컷도 요청이 바뀌면 앞선 PNG의 승인권을 이어받지 않는다.
  const job = useMemo(() => {
    const { userId, authGeneration } = useApp.getState();
    return { documentId, revision, scene, src, onFailure, currentAccount() {
      const live = useApp.getState();
      return live.userId === userId && live.authGeneration === authGeneration;
    } };
  }, [documentId, revision, scene, src, onFailure]);
  type Ticket = { job: typeof job; matches: (() => boolean) | null; checking: boolean };
  const active = useRef<Ticket | null>(null);

  useEffect(() => {
    if (!documentId || revision === undefined) return;
    const ticket: Ticket = { job, matches: null, checking: false };
    active.current = ticket;
    let frame = 0;
    let stableFrames = 0;
    let waitingFor = "저장한 컷의 3D 장면";
    function fail(reason: string) {
      if (active.current !== ticket) return;
      active.current = null;
      job.onFailure?.(reason);
    }
    const pixels = readLinkedCutPngSize(src);
    const tick = () => {
      if (active.current !== ticket) return;
      const { h, controller, documentId: boundId } = latest.current;
      const { authoring } = controller;
      if (!job.currentAccount()) {
        fail("계정이 바뀌어 기존 컷을 유지했어요.");
        return;
      }
      if (!scene || scene.characterDocumentId !== documentId || !pixels) {
        fail("저장된 컷의 캐릭터 연결 또는 원본 PNG 크기를 확인할 수 없어요.");
        return;
      }
      if (h.status === "error" || (ticket.matches && h.error) || authoring.persistenceError) {
        fail(authoring.persistenceError || h.error || "저장한 3D 장면을 다시 그릴 수 없어요.");
        return;
      }
      if (!ticket.matches) {
        const doc = authoring.authority.getSnapshot().document;
        if (authoring.hydrated && boundId === documentId && doc.documentId === documentId && doc.revision !== revision) {
          fail("캐릭터 원본이 바뀌어 이 컷의 갱신을 중단했어요.");
          return;
        }
        const capture = h.captureRef?.current;
        const root = h.vrm?.scene;
        const attached = root && capture?.scene?.getObjectById(root.id) === root;
        const restored = boundId === documentId && authoring.hydrated && doc.documentId === documentId && doc.revision === revision;
        const problem = renderProblem(controller);
        if (restored && problem) {
          fail(problem);
          return;
        }
        const attachment = attachmentIssue(h);
        const frameRestored = restored && !controller.binding.busyReason && !authoring.snapshot.previewDocument
          && !h.vrmContextLost && h.status === "ready" && attached && capture.gl && capture.camera
          && !h.pendingPoseDataRef?.current
          && linkedCutCameraMatches(scene.camera, h.viewportApiRef?.current?.readCamera() ?? null);
        if (frameRestored && attachment?.failed) {
          fail(attachment.reason);
          return;
        }
        const complete = frameRestored && !attachment;
        waitingFor = controller.binding.busyReason || attachment?.reason || "캐릭터와 컷 카메라 복원";
        stableFrames = complete ? stableFrames + 1 : 0;
        if (stableFrames >= 2) {
          if (!capture?.gl || !capture.camera || !capture.scene) return fail("촬영 화면이 바뀌어 기존 컷을 유지했어요.");
          const { gl, camera, scene: surface } = capture;
          if (!root || !matchesCharacterSurfaceInkProjection(root, doc.surfaceInk, doc.model.assetId)) {
            fail("모델에 붙지 않은 3D 펜선이 있어 기존 컷을 보존했어요. 펜선에서 해당 획을 수정하거나 숨겨 주세요.");
            return;
          }
          const authority = authoring.authority, session = authority.documentSession, model = h.vrm;
          const capturedAttachments = snapshotAttachmentValues(attachments(h));
          const visualIdentity = h.captureVisualAuthorityRef?.current?.identity;
          // 저장소를 기다리는 사이 같은 번호로 다시 연 문서와 다른 장착·렌더 표면을 구별한다.
          ticket.matches = () => {
            const now = latest.current;
            const owner = now.controller.authoring;
            const snapshot = owner.authority.getSnapshot();
            const viewport = now.h.captureRef?.current;
            return active.current === ticket && job.currentAccount() && now.request?.onFailure === job.onFailure
              && now.scene === scene && now.src === src && now.documentId === documentId
              && now.request?.documentId === documentId && now.request.revision === revision
              && owner.authority === authority && authority.documentSession === session && owner.hydrated && !owner.persistenceError
              && snapshot.document === doc && doc.documentId === documentId && doc.revision === revision && !snapshot.previewDocument
              && now.h.vrm === model && now.h.vrm?.scene === root && !now.h.vrmContextLost && now.h.status === "ready" && !now.h.error
              && !renderProblem(now.controller) && !now.controller.hostRuntime.pending && !now.controller.poseRuntime.pending
              && !now.h.pendingPoseDataRef?.current && now.h.captureVisualAuthorityRef?.current?.identity === visualIdentity
              && viewport?.gl === gl && viewport.camera === camera && viewport.scene === surface && surface.getObjectById(root.id) === root
              && linkedCutCameraMatches(scene.camera, now.h.viewportApiRef?.current?.readCamera() ?? null)
              && firstCutDifference(capturedAttachments, attachments(now.h), 0) === null
              && !attachmentIssue(now.h) && matchesCharacterSurfaceInkProjection(root, doc.surfaceInk, doc.model.assetId);
          };
          waitingFor = "컷 PNG 렌더링";
          h.handleLinkedCutInsert({ source: scene, pixels });
        } else if (restored) {
          // Demand-driven R3F attachments and two-hand grips need an actual viewport tick.
          h.texturePaintInvalidateRef?.current?.();
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const deadline = window.setTimeout(() => fail(waitingFor + " 시간이 초과되어 기존 컷을 보존했어요."), 60_000);
    return () => {
      if (active.current === ticket) active.current = null;
      cancelAnimationFrame(frame);
      window.clearTimeout(deadline);
    };
  }, [attachmentIssue, documentId, revision, scene, src, job]);

  const admitOutput = useCallback(async () => {
    const ticket = active.current;
    const matches = ticket?.matches;
    if (!ticket || ticket.job !== job || ticket.checking || !job.documentId || !matches || !matches()) return false;
    ticket.checking = true;
    try {
      const stored = await getCharacterDocumentV3Repository().load(job.documentId);
      return matches() && stored?.documentId === job.documentId && stored.revision === job.revision
        && stored.model.assetId === latest.current.controller.authoring.authority.getSnapshot().document.model.assetId;
    } finally {
      ticket.checking = false;
    }
  }, [job]);

  return {
    admitOutput, onLinkedCutPropStatus: receipts.prop, onLinkedCutWardrobeStatus: receipts.garment,
    propFileFailures: receipts.propFileFailures,
  };
}
