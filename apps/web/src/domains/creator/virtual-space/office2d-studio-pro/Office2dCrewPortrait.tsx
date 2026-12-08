import { memo } from "react";

import { Office2dAvatarSvg, type Office2dAvatarSvgProps } from "./Office2dAvatarSvg";
import { STUDIO_CREW_PORTRAIT_URLS, useOptionalAssetAvailable } from "./studio-crew-portrait-catalog";

export interface Office2dCrewPortraitProps extends Office2dAvatarSvgProps {
  readonly memberId?: string;
}

export const Office2dCrewPortrait = memo(function Office2dCrewPortrait({
  memberId,
  sizePx = 48,
  label,
  className,
  ...avatarProps
}: Office2dCrewPortraitProps) {
  const portraitUrl = memberId ? STUDIO_CREW_PORTRAIT_URLS[memberId] : undefined;
  const portraitReady = useOptionalAssetAvailable(portraitUrl);

  if (portraitUrl && portraitReady) {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-panel outline-1 -outline-offset-1 outline-black/10 ${className ?? ""}`}
        style={{ width: sizePx, height: sizePx }}
        data-portrait-source="studio-art-v16"
        data-member-id={memberId}
      >
        <img
          src={portraitUrl}
          alt={label ?? ""}
          aria-hidden={label ? undefined : true}
          width={sizePx}
          height={sizePx}
          className="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
        />
      </span>
    );
  }

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-panel/75 outline-1 -outline-offset-1 outline-black/10 ${className ?? ""}`}
      style={{ width: sizePx, height: sizePx }}
      data-portrait-source="vector-fallback"
      data-member-id={memberId}
    >
      <Office2dAvatarSvg
        {...avatarProps}
        sizePx={sizePx}
        label={label}
      />
    </span>
  );
});
