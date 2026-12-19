import { useEffect, useState } from "react";

import { getProductionProjectByWork } from "../production-hub/production-api";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  connectStudioProjectSpaceLive,
  type StudioProjectSpacePeerEvent,
} from "./studio-project-space-live-client";

/** Joins the production project room and shows peers that are not the work-room collaboration set. */
export function StudioProjectSpaceLiveLayer({ workId, enabled }: { readonly workId: string; readonly enabled: boolean }) {
  const bt = useBilingual("StudioProjectSpaceLiveLayer");
  const [peers, setPeers] = useState<readonly StudioProjectSpacePeerEvent[]>([]);
  const [status, setStatus] = useState<"idle" | "ready" | "error">("idle");

  useEffect(() => {
    if (!enabled || !workId) {
      setPeers([]);
      setStatus("idle");
      return;
    }
    let closed = false;
    let client: Awaited<ReturnType<typeof connectStudioProjectSpaceLive>> = null;
    const latest = new Map<string, StudioProjectSpacePeerEvent>();
    void (async () => {
      try {
        const project = await getProductionProjectByWork(workId);
        if (closed) return;
        client = await connectStudioProjectSpaceLive({
          projectId: project.aggregate.projectId,
          onPeer(event) {
            latest.set(event.senderConnectionId, event);
            setPeers([...latest.values()]);
          },
        });
        if (closed) {
          client?.close();
          return;
        }
        if (!client) {
          setStatus("error");
          return;
        }
        client.sendPresence("active");
        setStatus("ready");
      } catch {
        if (!closed) setStatus("idle");
      }
    })();
    return () => {
      closed = true;
      client?.close();
    };
  }, [enabled, workId]);

  if (!enabled || status === "idle") return null;
  return (
    <p className="studio-project-space-live" data-project-space-live={status} role="status">
      {status === "error"
        ? bt("프로젝트 공간 연결을 확인하지 못했어요.", "Could not confirm the project space connection.")
        : bt(`프로젝트 공간 참가자 ${peers.length}명`, `${peers.length} people in the project space`)}
    </p>
  );
}
