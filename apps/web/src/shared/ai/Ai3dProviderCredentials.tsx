import { useId, type Dispatch, type SetStateAction } from "react";

import { aiSharedStatusText } from "./ai-status-i18n";
import { AI_3D_CREDENTIAL_FIELDS, type UnifiedAiAuxSettings } from "./unified-ai-settings";

export function Ai3dProviderCredentials({ draft, setDraft, showSecrets, inputClass }: {
  readonly draft: UnifiedAiAuxSettings;
  readonly setDraft: Dispatch<SetStateAction<UnifiedAiAuxSettings>>;
  readonly showSecrets: boolean;
  readonly inputClass: string;
}) {
  const photoAccess = useId();
  return <>
    <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
      {aiSharedStatusText("shared.aiStatus.settings.threeDMemory", "3D 개인 키는 현재 화면의 메모리에서만 사용해요. 화면을 새로 열거나 로그아웃하면 지워져요. 캔버스에서는 AI 3D 탭에서 바로 입력하세요.")}
    </p>
    {AI_3D_CREDENTIAL_FIELDS.map(({ key, label }) => <label key={key} className="block space-y-1">
      <span className="text-sm text-fg-2">{label}</span>
      <input className={inputClass} type={showSecrets ? "text" : "password"} autoComplete="off"
        aria-describedby={key === "varcoApiKey" ? photoAccess : undefined}
        spellCheck={false} value={draft[key]} maxLength={4096}
        onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
    </label>)}
    <p id={photoAccess} className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
      {aiSharedStatusText("shared.aiStatus.settings.modelPhotoAccess", "VARCO Studio 또는 NC OpenAPI에서 발급한 키를 입력하고, AI 3D에서 발급처를 선택하세요. MCP로 만든 모델은 키 없이 GLB 파일로 가져올 수 있어요.")}
    </p>
    <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">
      {aiSharedStatusText("shared.aiStatus.settings.tripoCreditChannel", "Tripo API는 개발자 잔액을 사용해요. Studio 구독 크레딧은 Tripo Studio MCP에서 사용하세요. Meshy Agent 전용 크레딧은 Meshy Agent나 Desktop에서 사용하고, 완성된 GLB를 가져오세요.")}
    </p>
  </>;
}
