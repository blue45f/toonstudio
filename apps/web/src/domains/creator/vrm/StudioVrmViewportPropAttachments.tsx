import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";

import {
  applyStudioBg3dRuntimeAssetQuality,
  type StudioBg3dRuntimeAssetQualityInput,
} from "../bg3d/studio-bg3d-runtime-asset-quality";
import { resolveStudioVrmHeldPropContacts } from "./studio-vrm-held-prop-contacts";
import { StudioVrmPropAttachment } from "./StudioVrmWardrobePropsProjection";

import type { ComponentProps } from "react";

type AttachmentProps = ComponentProps<typeof StudioVrmPropAttachment>;

export function StudioVrmViewportPropAttachments({ instances, ...props }: Omit<AttachmentProps, "instance"> & {
  readonly instances: readonly AttachmentProps["instance"][];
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
  return <>
    {effective.map(instance => (
      <StudioVrmPropAttachment
        key={`${props.rigRevision}:${instance.uid}`}
        instance={instance}
        {...props}
        renderer={renderer}
      />
    ))}
  </>;
}
