import { useCallback, useEffect, useRef } from "react";

import { createStudioIntentLazyLoader } from "../../workspace/intent-lazy-loader";

import type { StudioLayerLiftComposeWorkerClient } from "../../layer/studio-layer-lift-compose-worker-client";
import type { StudioLayerLiftLocalForegroundProvider } from "../../layer/studio-layer-lift-local-provider";
import type { StudioLayerLiftOperationRegistry } from "../../layer/studio-layer-lift-operation-context";
import type { StudioLayerLiftReviewPreviewResource } from "../../layer/studio-layer-lift-review-preview";

const layerLiftRuntimeLoader = createStudioIntentLazyLoader(() => import("./studio-layer-lift-resources"));

/** 문서별 추론과 합성 리소스는 처음 레이어를 분리할 때 준비한다. */
export function useStudioLayerLiftRuntime() {
  const studioLayerLiftRegistryRef = useRef<StudioLayerLiftOperationRegistry | null>(null);
  const studioLayerLiftProviderRef = useRef<StudioLayerLiftLocalForegroundProvider | null>(null);
  const studioLayerLiftGeneralProviderRef = useRef<StudioLayerLiftLocalForegroundProvider | null>(null);
  const studioLayerLiftCompositorRef = useRef<StudioLayerLiftComposeWorkerClient | null>(null);
  const studioLayerLiftAbortRef = useRef<AbortController | null>(null);
  const studioLayerLiftRunIdRef = useRef(0);
  const studioLayerLiftPreviewResourceRef = useRef<StudioLayerLiftReviewPreviewResource | null>(null);
  const disposedRef = useRef(false);

  const ensureStudioLayerLiftRuntime = useCallback(async () => {
    if (
      studioLayerLiftRegistryRef.current
      && studioLayerLiftProviderRef.current
      && studioLayerLiftGeneralProviderRef.current
      && studioLayerLiftCompositorRef.current
    ) {
      return;
    }
    const { ensureLayerLiftResources } = await layerLiftRuntimeLoader.load();
    if (disposedRef.current) return;
    ensureLayerLiftResources({
      registry: studioLayerLiftRegistryRef,
      person: studioLayerLiftProviderRef,
      subject: studioLayerLiftGeneralProviderRef,
      compositor: studioLayerLiftCompositorRef,
    });
  }, []);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      studioLayerLiftRunIdRef.current += 1;
      studioLayerLiftAbortRef.current?.abort();
      studioLayerLiftAbortRef.current = null;
      studioLayerLiftRegistryRef.current?.invalidate();
      studioLayerLiftRegistryRef.current = null;
      studioLayerLiftCompositorRef.current?.dispose();
      studioLayerLiftCompositorRef.current = null;
      studioLayerLiftProviderRef.current = null;
      studioLayerLiftGeneralProviderRef.current = null;
      studioLayerLiftPreviewResourceRef.current?.revoke();
      studioLayerLiftPreviewResourceRef.current = null;
    };
  }, []);

  return {
    ensureStudioLayerLiftRuntime,
    studioLayerLiftAbortRef,
    studioLayerLiftCompositorRef,
    studioLayerLiftGeneralProviderRef,
    studioLayerLiftPreviewResourceRef,
    studioLayerLiftProviderRef,
    studioLayerLiftRegistryRef,
    studioLayerLiftRunIdRef,
  } as const;
}
