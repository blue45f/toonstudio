import { StudioBg3dObjectClipboardPanel } from "./StudioBg3dObjectClipboardPanel";
import { StudioBg3dOutputScopePanel } from "./StudioBg3dOutputScopePanel";
import type { StudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";

export function StudioBg3dSidebarOutputTools({ clipboard, outputScope }: {
  readonly clipboard?: StudioBg3dObjectClipboard;
  readonly outputScope?: StudioBg3dOutputScopePorts;
}) {
  return <><StudioBg3dObjectClipboardPanel clipboard={clipboard} /><StudioBg3dOutputScopePanel ports={outputScope} /></>;
}
