"use no memo";
import { useRef, useState } from "react";
import { commitStudioBg3dOutputScope, type StudioBg3dOutputScopeHost } from "./studio-bg3d-output-scope-command";
import type { StudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";

export interface StudioBg3dOutputScopePorts {
  readonly settings: StudioBg3dOutputObjectScope | null;
  readonly selectedCount: number;
  readonly missingCount: number;
  readonly disabled: boolean;
  readonly error: string | null;
  change(mode: "all" | StudioBg3dOutputObjectScope["mode"]): void;
}
export function useStudioBg3dOutputScope(host: StudioBg3dOutputScopeHost): StudioBg3dOutputScopePorts {
  const current = useRef(host); current.current = host;
  const session = host.session.current, live = host.live.current, settings = live.document.output.objectScope ?? null;
  const [notice, setNotice] = useState<{ session: object | null; text: string } | null>(null);
  const known = new Set([...live.primitives, ...live.customModels].map((node) => node.id));
  return { settings, selectedCount: host.selectedIds.size, disabled: !host.isAvailable(),
    missingCount: settings?.nodeIds.filter((id) => !known.has(id)).length ?? 0, error: notice?.session === session ? notice?.text ?? null : null,
    change(mode) {
      try { commitStudioBg3dOutputScope(current.current, mode, live.revision, session); setNotice(null); }
      catch (error) { setNotice({ session, text: error instanceof Error ? error.message : "출력 범위를 바꾸지 못했어요." }); }
    } };
}
