import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";

import {
  applyStudioBg3dRuntimeAssetQuality,
  type StudioBg3dRuntimeAssetQualityInput,
} from "../bg3d/studio-bg3d-runtime-asset-quality";
import { resolveStudioVrmHeldPropContacts } from "./studio-vrm-held-prop-contacts";
import { StudioVrmPropAttachment } from "./StudioVrmWardrobePropsProjection";

import type { useStudioVrmPropAttachmentIntent } from "./use-studio-vrm-grip-intent";
import type { ComponentProps } from "react";

type AttachmentProps = ComponentProps<typeof StudioVrmPropAttachment>;
type AttachmentIntent = NonNullable<ReturnType<typeof useStudioVrmPropAttachmentIntent>>;

/** GLB 복제본을 따로 요청하지 않고 실제 뷰포트 그룹의 장착 보고를 모은다. */
function observeAttachments(intent: AttachmentIntent, forward: AttachmentProps["onAttachmentStatus"]) {
  const expected = new Map(intent.items.map(item => [item.uid, item.propId]));
  const pending = new Set(expected.keys());
  const failed = new Set<string>();
  let ticket: ReturnType<AttachmentIntent["attach"]> | undefined;

  function update() {
    if (failed.size || expected.size !== intent.items.length) ticket?.fail();
    else ticket?.ready(false);
  }
  const report: NonNullable<AttachmentProps["onAttachmentStatus"]> = (...change) => {
    const [uid, id, status] = change;
    if (expected.get(uid) !== id) return;
    if (status === "ready") pending.delete(uid); else pending.add(uid);
    if (status === "unavailable") failed.add(uid); else failed.delete(uid);
    update();
    forward?.(...change);
  };
  return {
    report,
    attach(invalidate: () => void) {
      ticket = intent.attach(invalidate);
      // 자식의 layout effect에서 먼저 보고한 로드 실패도 첫 프레임 전에 반영한다.
      update();
      invalidate();
      return () => {
        ticket?.dispose();
        ticket = undefined;
      };
    },
    finishFrame() {
      if (!pending.size && expected.size === intent.items.length) ticket?.ready(true);
    },
  };
}

export function StudioVrmViewportPropAttachments({ instances, attachmentIntent, ...props }: Omit<AttachmentProps, "instance"> & {
  readonly instances: readonly AttachmentProps["instance"][];
  readonly attachmentIntent?: AttachmentIntent;
}) {
  const gl = useThree((state) =>
    ((state as { readonly gl?: StudioBg3dRuntimeAssetQualityInput["renderer"] }).gl ?? null));
  const renderer = props.renderer ?? gl;
  useLayoutEffect(() => {
    if (!renderer) return;
    applyStudioBg3dRuntimeAssetQuality(props.vrm.scene, {
      castShadow: true,
      receiveShadow: true,
      renderer,
      qualityBudget: 1,
    });
  }, [props.vrm, renderer]);
  const effective = useMemo(() => resolveStudioVrmHeldPropContacts(instances, props.metrics), [instances, props.metrics]);
  const invalidate = useThree(state => state.invalidate);
  const observation = useMemo(() => attachmentIntent && observeAttachments(attachmentIntent, props.onAttachmentStatus),
    [attachmentIntent, props.onAttachmentStatus]);
  useLayoutEffect(() => observation?.attach(invalidate), [observation, invalidate]);
  // 소품 추종(-2), 손가락(-1.5), 원본 뼈대 반영(-1)이 모두 끝난 프레임을 인정한다.
  useFrame(() => observation?.finishFrame(), -0.75);
  return <>
    {effective.map(instance => (
      <StudioVrmPropAttachment
        key={`${props.rigRevision}:${instance.uid}`}
        instance={instance}
        {...props}
        onAttachmentStatus={observation?.report ?? props.onAttachmentStatus}
        renderer={renderer}
      />
    ))}
  </>;
}
