import {
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";

import {
  StudioDocumentRuntimeContext,
  type StudioDocumentRuntimeLifecycle,
} from "./studio-document-runtime-context";

export interface StudioDocumentRuntimeObserver {
  readonly mounted?: (lifecycle: StudioDocumentRuntimeLifecycle) => void;
  readonly unmounted?: (lifecycle: StudioDocumentRuntimeLifecycle) => void;
}

interface StudioDocumentRuntimeBoundaryProps {
  readonly children: ReactNode;
  readonly documentKey: string;
  /** Test/telemetry seam. The observer must not own document state. */
  readonly observer?: StudioDocumentRuntimeObserver;
}

function StudioDocumentRuntimeOwner({
  children,
  documentKey,
  observer,
}: StudioDocumentRuntimeBoundaryProps) {
  const instanceId = useId();
  // 원고를 열어 둔 동안 같은 객체를 유지한다. 원고를 닫으면 함께 사라져야 하는 상태가 이 객체에 묶여 있다.
  const [lifecycle] = useState<StudioDocumentRuntimeLifecycle>({ documentKey, instanceId });

  useEffect(() => {
    observer?.mounted?.(lifecycle);
    return () => observer?.unmounted?.(lifecycle);
  }, [lifecycle, observer]);

  return (
    <StudioDocumentRuntimeContext value={lifecycle}>
      {children}
    </StudioDocumentRuntimeContext>
  );
}

/**
 * A document identity boundary, deliberately independent from the visible Studio surface. Changing
 * canvas/comic/animation/DCC paths preserves children; changing this key tears down every document
 * owner below it before the next identity mounts.
 */
export function StudioDocumentRuntimeBoundary(
  props: StudioDocumentRuntimeBoundaryProps,
) {
  return <StudioDocumentRuntimeOwner key={props.documentKey} {...props} />;
}
