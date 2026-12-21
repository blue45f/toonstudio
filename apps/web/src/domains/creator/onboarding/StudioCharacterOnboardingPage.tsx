import { Download, Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { PageIntro } from "@/shared/components/page-intro";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "../scene-3d/viewport-ui/studio-3d-illustrated-chrome.css";
import { StudioVirtualSpaceEntryLobby } from "../virtual-space/StudioVirtualSpaceEntryLobby";
import {
  DEFAULT_STUDIO_VIRTUAL_ART_STYLE,
  readStudioVirtualArtStyle,
  writeStudioVirtualArtStyle,
  type StudioVirtualArtStyleKey,
} from "../virtual-space/studio-virtual-space-art-style";
import {
  normalizeStudioVirtualSpaceNickname,
  readStudioVirtualSpaceEntryPreference,
  validStudioVirtualSpaceAvatarIndex,
  writeStudioVirtualSpaceEntryPreference,
} from "../virtual-space/studio-virtual-space-entry-preference";
import {
  buildCharacterOnboardingProfileCsv,
  downloadCharacterOnboardingCsv,
  parseOnboardingArtStyleParam,
  parseOnboardingAvatarParam,
} from "./character-onboarding-csv";
import { CharacterOnboardingHeroStrip } from "./CharacterOnboardingHeroStrip";
import { safeCharacterOnboardingDestination } from "./studio-character-onboarding-destination";

export function StudioCharacterOnboardingPage() {
  const bt = useBilingual("StudioCharacterOnboardingPage");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const destination = safeCharacterOnboardingDestination(params.get("next"));
  const initialPreference = useMemo(() => readStudioVirtualSpaceEntryPreference(), []);
  const urlAvatar = parseOnboardingAvatarParam(params.get("avatar"));
  const [avatarIndex, setAvatarIndex] = useState(
    initialPreference.confirmed && validStudioVirtualSpaceAvatarIndex(initialPreference.avatarIndex)
      ? initialPreference.avatarIndex
      : urlAvatar ?? -1,
  );
  const [artStyle, setArtStyle] = useState<StudioVirtualArtStyleKey>(() =>
    parseOnboardingArtStyleParam(params.get("style"), readStudioVirtualArtStyle()),
  );
  const [nickname, setNickname] = useState(initialPreference.nickname || "");
  const [saveFailed, setSaveFailed] = useState(false);

  const syncPresetUrl = (patch: { avatar?: number; style?: StudioVirtualArtStyleKey }) => {
    const nextAvatar = patch.avatar ?? avatarIndex;
    const nextStyle = patch.style ?? artStyle;
    setCopyState("idle");
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextAvatar >= 0) next.set("avatar", String(nextAvatar));
        else next.delete("avatar");
        if (nextStyle !== DEFAULT_STUDIO_VIRTUAL_ART_STYLE) next.set("style", nextStyle);
        else next.delete("style");
        return next;
      },
      { replace: true },
    );
  };

  const handleSelectAvatar = (nextIndex: number) => {
    setAvatarIndex(nextIndex);
    syncPresetUrl({ avatar: nextIndex });
  };

  const handleSelectStyle = (nextStyle: StudioVirtualArtStyleKey) => {
    setArtStyle(nextStyle);
    syncPresetUrl({ style: nextStyle });
  };

  const handleCopyPresetLink = async () => {
    const suffix = params.toString();
    const url = `${window.location.origin}/onboarding/character${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopyState(ok ? "copied" : "failed");
  };

  const handleExportProfileCsv = () => {
    const csv = buildCharacterOnboardingProfileCsv({
      nickname: normalizeStudioVirtualSpaceNickname(nickname) ?? nickname.trim(),
      avatarIndex,
      artStyle,
      confirmed: initialPreference.confirmed,
      destination,
    });
    downloadCharacterOnboardingCsv("toonstudio-character-onboarding-profile.csv", csv);
  };

  return (
    <div className="studio-character-onboarding bg-canvas text-fg [word-break:keep-all]">
      <PageIntro variant="unfold">
        <StudioVirtualSpaceEntryLobby
          avatarIndex={avatarIndex}
          artStyle={artStyle}
          nickname={nickname}
          returning={initialPreference.confirmed}
          projectName={bt("나의 창작 홈", "My creative home")}
          variant="character-onboarding"
          backHref="/home"
          onAvatarIndex={handleSelectAvatar}
          onArtStyle={handleSelectStyle}
          onNickname={setNickname}
          onEnter={() => {
            const resolvedNickname = normalizeStudioVirtualSpaceNickname(nickname);
            if (!validStudioVirtualSpaceAvatarIndex(avatarIndex) || !resolvedNickname) return;
            setNickname(resolvedNickname);
            const saved = writeStudioVirtualSpaceEntryPreference(avatarIndex, resolvedNickname);
            void writeStudioVirtualArtStyle(artStyle);
            if (!saved && !saveFailed) {
              setSaveFailed(true);
              return;
            }
            navigate(destination, { replace: true });
          }}
        />
      </PageIntro>
      <CharacterOnboardingHeroStrip artStyle={artStyle} onSelectStyle={handleSelectStyle} />
      <footer className="mx-auto flex max-w-4xl flex-wrap items-center justify-end gap-2 px-4 pb-8 pt-2">
        {copyState === "failed" ? (
          <span role="status" className="mr-auto text-xs text-warn">
            {bt("클립보드에 복사하지 못했어요. 주소창에서 링크를 직접 복사해 주세요.", "Could not copy to clipboard. Please copy the link from the address bar.")}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void handleCopyPresetLink()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors hover:bg-raised"
        >
          <Link2 size={14} aria-hidden="true" />
          {copyState === "copied" ? bt("설정 링크 복사됨", "Copied link") : bt("설정 링크 복사", "Copy preset link")}
        </button>
        <button
          type="button"
          onClick={handleExportProfileCsv}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors hover:bg-raised"
        >
          <Download size={14} aria-hidden="true" />
          {bt("입장 프로필 CSV", "Export profile CSV")}
        </button>
      </footer>
      {saveFailed ? (
        <p
          role="status"
          className="fixed bottom-4 left-1/2 z-50 w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-warn/40 bg-panel px-4 py-3 text-center text-sm leading-6 text-fg shadow-2xl"
        >
          {bt(
            "이 브라우저에 입장 설정을 저장하지 못했어요. 그대로 입장하면 다음 방문 때 다시 설정해야 할 수 있어요. 입장 버튼을 한 번 더 누르면 계속 진행해요.",
            "Your entry settings could not be saved in this browser. If you continue, you may need to set them up again on your next visit. Press the enter button once more to continue.",
          )}
        </p>
      ) : null}
    </div>
  );
}

export default StudioCharacterOnboardingPage;
