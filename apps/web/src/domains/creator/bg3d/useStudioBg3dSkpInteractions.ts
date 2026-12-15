"use no memo";
import { useEffect, useRef, useState } from "react";
import type { Object3D } from "three";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { commitStudioBg3dSkpInteraction, type StudioBg3dSkpInteractionCommandHost } from "./studio-bg3d-skp-interaction-command";
import { collectStudioBg3dSkpInteractiveComponents, findStudioBg3dSkpInteractionPath } from "./studio-bg3d-skp-interaction-runtime";

export interface StudioBg3dSkpInteractionRow {
  readonly instanceId: string;
  readonly path: string;
  readonly label: string;
  readonly clicks: number;
  readonly unsupported: string | null;
}
export interface StudioBg3dSkpInteractionPorts {
  readonly enabled: boolean;
  readonly busy: boolean;
  readonly rows: readonly StudioBg3dSkpInteractionRow[];
  readonly notice: string | null;
  setEnabled(value: boolean): void;
  step(instanceId: string, path: string, reset?: boolean): void;
  pick(instanceId: string, object: Object3D): boolean;
}
export interface StudioBg3dSkpInteractionHost extends StudioBg3dSkpInteractionCommandHost {
  readonly models: readonly BgCustomModelInstance[];
  readonly selectedIds: ReadonlySet<string>;
  readonly busy: boolean;
}

export function useStudioBg3dSkpInteractions(host: StudioBg3dSkpInteractionHost): StudioBg3dSkpInteractionPorts {
  const hostRef = useRef(host); hostRef.current = host;
  const activeSession = host.session.current;
  const [mode, setMode] = useState({ session: activeSession, enabled: false }), [notice, setNotice] = useState<string | null>(null);
  const enabled = mode.session === activeSession && mode.enabled;
  useEffect(() => { setNotice(null); }, [activeSession]);
  const revision = host.live.current.revision;
  const rows: StudioBg3dSkpInteractionRow[] = [];
  for (const model of host.models) {
    if (!host.selectedIds.has(model.id)) continue;
    const root = host.modelRoot(model); if (!root) continue;
    for (const component of collectStudioBg3dSkpInteractiveComponents(root)) {
      if (findStudioBg3dSkpInteractionPath(component.object) !== component.path) continue;
      rows.push({ instanceId: model.id, path: component.path, label: component.label,
        clicks: model.skpInteractions?.components.find((item) => item.path === component.path)?.clicks ?? 0,
        unsupported: component.program.ok ? null : component.program.messageKo });
    }
  }
  function step(instanceId: string, path: string, reset = false): void {
    try {
      if (hostRef.current.session.current !== activeSession) throw new Error("다른 장면을 열었어요. 현재 구성요소를 선택해 주세요.");
      commitStudioBg3dSkpInteraction(hostRef.current, { instanceId, path, reset, expectedRevision: revision });
      setNotice(null);
    } catch (error) { setNotice(error instanceof Error ? error.message : "구성요소 상태를 변경하지 못했어요."); }
  }
  return { enabled, busy: host.busy, rows, notice,
    setEnabled(value) { if (!hostRef.current.busy && hostRef.current.session.current === activeSession) setMode({ session: activeSession, enabled: value }); }, step,
    pick(instanceId, object) {
      if (!enabled) return false;
      const path = findStudioBg3dSkpInteractionPath(object);
      if (!path) return false;
      step(instanceId, path); return true;
    } };
}
