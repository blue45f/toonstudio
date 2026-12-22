import { useEffect, useId, useState } from "react";

import { readStudioVirtualAvatarProfile } from "../studio-virtual-space-avatar-store";
import { isStudioCrewKey } from "../studio-virtual-space-crew-characters";
import type { StudioVirtualSpaceAppearance } from "../studio-virtual-space-appearance";
import type { StudioVirtualSpaceFacing } from "../studio-virtual-space-model";
import {
  onSpriteSheetConfigChanged,
  resolveCustomSpriteSheetImage,
  spriteSheetFacingRow,
  spriteSheetIdleColumn,
  type StudioSpriteSheetConfig,
} from "../studio-virtual-space-sprite-sheet";
import { office2dCharacterForAvatarSkin } from "./office2d-avatar-role";
import { OFFICE2D_CHARACTER_ROWS, office2dPreviewUrl, type Office2dCharacterKey } from "./office2d-sprite-catalog";

function readSelfCustomSpriteSheet(): StudioSpriteSheetConfig | null {
  return readStudioVirtualAvatarProfile()?.spriteSheet ?? null;
}

function tryResolveCustomSheetUrl(sheet: StudioSpriteSheetConfig): string | null {
  try {
    return resolveCustomSpriteSheetImage(sheet);
  } catch {
    return null;
  }
}

function useActiveSelfSpriteSheet(enabled: boolean): StudioSpriteSheetConfig | null {
  const [sheet, setSheet] = useState<StudioSpriteSheetConfig | null>(() => (enabled ? readSelfCustomSpriteSheet() : null));

  useEffect(() => {
    if (!enabled) {
      setSheet(null);
      return undefined;
    }
    const sync = () => setSheet(readSelfCustomSpriteSheet());
    sync();
    const unsub = onSpriteSheetConfigChanged(sync);
    if (typeof window !== "undefined") {
      window.addEventListener("storage", sync);
    }
    return () => {
      unsub();
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", sync);
      }
    };
  }, [enabled]);

  return enabled ? sheet : null;
}

/** 기본 2D 월드와 같은 직군(또는 활성화된 커스텀 스프라이트 시트 정지 프레임)을 HUD 아바타 슬롯에 표시한다. */
export function Office2dAvatarPreview({
  avatarIndex,
  identity,
  facing = "down",
  self = false,
  appearance,
  className,
}: {
  readonly avatarIndex: number;
  readonly identity: string;
  readonly facing?: StudioVirtualSpaceFacing;
  readonly self?: boolean;
  readonly appearance?: StudioVirtualSpaceAppearance;
  readonly className?: string;
}) {
  const clipId = useId();
  const customSheet = useActiveSelfSpriteSheet(self);

  if (customSheet) {
    const imageUrl = tryResolveCustomSheetUrl(customSheet);
    if (imageUrl) {
      const row = spriteSheetFacingRow(customSheet, facing);
      const idleCol = spriteSheetIdleColumn(customSheet);
      const sheetW = customSheet.frameWidth * customSheet.framesPerDirection;
      const sheetH = customSheet.frameHeight * customSheet.directionCount;
      const view = {
        x: idleCol * customSheet.frameWidth,
        y: row * customSheet.frameHeight,
        width: customSheet.frameWidth,
        height: customSheet.frameHeight,
      };
      const pixelated = customSheet.frameWidth < 96;
      return (
        <svg
          className={["studio-character-preview", pixelated ? "[image-rendering:pixelated]" : "", className]
            .filter(Boolean)
            .join(" ")}
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          preserveAspectRatio="xMidYMax meet"
          overflow="hidden"
          aria-hidden="true"
          focusable="false"
          data-testid="office2d-custom-sprite-avatar-preview"
          data-custom-sprite-sheet="true"
        >
          <defs>
            <clipPath id={clipId}>
              <rect {...view} />
            </clipPath>
          </defs>
          <image href={imageUrl} width={sheetW} height={sheetH} clipPath={`url(#${clipId})`} />
        </svg>
      );
    }
  }

  const resolvedCharacter: Office2dCharacterKey =
    appearance?.skinKey && isStudioCrewKey(appearance.skinKey)
      ? appearance.skinKey
      : office2dCharacterForAvatarSkin(avatarIndex, identity);
  return <Office2dCharacterPreview character={resolvedCharacter} facing={facing} className={className} />;
}

/** 사용자·NPC가 월드에서 공유하는 직군 원본을 상태창과 대화창에서도 재사용한다. */
export function Office2dCharacterPreview({
  character,
  facing = "down",
  crop = "frame",
  className,
  alt = "",
}: {
  readonly character: Office2dCharacterKey;
  readonly facing?: StudioVirtualSpaceFacing;
  readonly crop?: "frame" | "bust";
  readonly className?: string;
  readonly alt?: string;
}) {
  const clipId = useId();
  const frame = { x: OFFICE2D_CHARACTER_ROWS[facing] * 96, y: 0, width: 96, height: 144 };
  const bust = crop === "bust";
  const height = bust ? frame.height * 0.54 : frame.height;
  const width = bust ? Math.min(frame.width, height * 1.3) : frame.width;
  const view = { x: frame.x + (frame.width - width) / 2, y: frame.y + (bust ? frame.height * 0.04 : 0), width, height };
  return (
    <svg
      className={["studio-character-preview", className].filter(Boolean).join(" ")}
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      preserveAspectRatio={bust ? "xMidYMid slice" : "xMidYMax meet"}
      overflow="hidden"
      aria-hidden={!alt || undefined}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      focusable="false"
      data-office-character={character}
      data-character-crop={crop}
    >
      <defs>
        <clipPath id={clipId}>
          <rect {...view} />
        </clipPath>
      </defs>
      <image href={office2dPreviewUrl(character)} width={384} height={144} clipPath={`url(#${clipId})`} />
    </svg>
  );
}
