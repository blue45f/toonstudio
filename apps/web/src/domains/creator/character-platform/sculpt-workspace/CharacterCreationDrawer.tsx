import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmModelLoading } from "../../vrm/use-studio-vrm-model-loading";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

type GeneratePanel = typeof import("../../vrm/StudioVrmAvatarForgeGenerateSection")["StudioVrmAvatarForgeGenerateSection"];

export function CharacterCreationDrawer({ h, binding, onClose }: {
  readonly h: StudioVrmPoserHost;
  readonly binding: Pick<CharacterShaperBinding, "busyReason" | "compareActive">;
  readonly onClose: () => void;
}) {
  const t = useT();
  const bt = useBilingual("CharacterCreationDrawer");
  const [draft, setDraft] = useState(() => createAvatarForgeState(AVATAR_FORGE_PRESETS[0].id));
  const [Panel, setPanel] = useState<GeneratePanel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [install, setInstall] = useState<"idle" | "saving" | "error">("idle");
  const session = useRef<AbortController | null>(null);
  const saveFile: StudioVrmModelLoading["handleGeneratedVrmFile"] | undefined = h.handleGeneratedVrmFile;
  const locked = !saveFile || binding.busyReason !== null || binding.compareActive || h.status === "loading"
    || Boolean(h.vrmCreativeReadOnly || h.broadcastPreviewActive || h.cutPaintSession || h.isCapturing || h.isThumbnailCapturing || h.isSharingPose || h.texturePaintModeSelected || h.isUploading);
  const current = useRef({ draft, locked });
  useLayoutEffect(() => { current.current = { draft, locked }; }, [draft, locked]);

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    void import("../../vrm/StudioVrmAvatarForgeGenerateSection").then((module) => {
      if (!controller.signal.aborted) setPanel(() => module.StudioVrmAvatarForgeGenerateSection);
    }, () => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  const installFile = async (file: File) => {
    const signal = session.current?.signal;
    if (!signal || signal.aborted || current.current.locked || current.current.draft !== draft || !saveFile) return;
    setInstall("saving");
    try {
      const selected = await saveFile(file, signal);
      if (signal.aborted) return;
      if (selected) onClose();
      else setInstall("error");
    } catch {
      if (!signal.aborted) setInstall("error");
    }
  };

  return <>
    <header className="flex items-center justify-between border-b border-line px-4">
      <h3 className="font-semibold text-fg">{bt("캐릭터 만들기", "Create character")}</h3>
      <button type="button" onClick={onClose} className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:bg-raised"
        aria-label={bt("캐릭터 만들기 닫기", "Close character creation")}><X size={17} aria-hidden /></button>
    </header>
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
      <label className="block space-y-1 text-xs font-semibold text-fg-2">
        <span>{t("studio.character.hairParts.base", "기본 스타일")}</span>
        <select value={draft.presetId} disabled={locked || install === "saving"} onChange={(event) => {
          setDraft(createAvatarForgeState(event.currentTarget.value));
          setInstall("idle");
        }} className="block min-h-11 w-full rounded-lg border border-line bg-card px-3 text-fg">
          {AVATAR_FORGE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
      </label>
      {Panel ? <Panel state={draft} sessionKey={draft.presetId} allowDefaultPreset={false}
        disabled={locked || install === "saving"} onChange={setDraft} onGeneratedFile={installFile} />
        : loadFailed ? <div role="alert">
          <p>{bt("생성 도구를 불러오지 못했습니다.", "The creation tool could not load.")}</p>
          <button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={() => {
            setLoadFailed(false); setAttempt((value) => value + 1);
          }}>{bt("다시 시도", "Retry")}</button>
        </div> : <p role="status">{bt("생성 도구를 불러오는 중…", "Loading the creation tool…")}</p>}
      {install === "saving" && <p role="status">{bt("캐릭터를 라이브러리에 추가하는 중…", "Adding the character to your library…")}</p>}
      {install === "error" && <p role="alert">{h.libraryError || bt("새 캐릭터를 열지 못했습니다. 다시 생성해 주세요.", "Could not open the character. Generate it again to retry.")}</p>}
    </div>
  </>;
}
