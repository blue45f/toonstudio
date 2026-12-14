import type { Dispatch, SetStateAction } from "react";

import { aiSharedStatusText } from "./ai-status-i18n";
import type { UnifiedAiAuxSettings } from "./unified-ai-settings";

const FIELDS = [
  { key: "tripoApiKey", label: "Tripo Developer API" },
  { key: "meshyApiKey", label: "Meshy API" },
  { key: "hyper3dApiKey", label: "Hyper3D / Rodin API" },
  { key: "varcoApiKey", label: "VARCO 3D API" },
] as const;

export function Ai3dProviderCredentials({ draft, setDraft, showSecrets, inputClass }: {
  readonly draft: UnifiedAiAuxSettings;
  readonly setDraft: Dispatch<SetStateAction<UnifiedAiAuxSettings>>;
  readonly showSecrets: boolean;
  readonly inputClass: string;
}) {
  return <>
    <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
      {aiSharedStatusText("shared.aiStatus.settings.threeDMemory", "3D 개인 키는 현재 탭 메모리에서만 사용해요. 탭을 닫거나 로그아웃하면 잠겨요.")}
    </p>
    {FIELDS.map(({ key, label }) => <label key={key} className="block space-y-1">
      <span className="text-sm text-fg-2">{label}</span>
      <input className={inputClass} type={showSecrets ? "text" : "password"} autoComplete="off"
        spellCheck={false} value={draft[key]} maxLength={4096}
        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
    </label>)}
    <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
      {aiSharedStatusText("shared.aiStatus.settings.tripoCreditChannel", "Tripo API는 개발자 잔액을 사용해요. Studio 구독 크레딧은 Tripo Studio MCP에서 사용하세요. Meshy Agent 전용 크레딧은 Meshy Agent나 Desktop에서 사용하고, 완성된 GLB를 가져오세요.")}
    </p>
  </>;
}
