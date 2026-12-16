/**
 * 캐릭터 시트 화면에 붙는 정체성 앵커 섹션.
 *
 * 이야기 바이블 캐릭터 카드와 서술 시트에서 앵커를 만들어 패널에
 * 넘긴다. 캐릭터가 바뀌면 가변 속성 선택도 처음부터 다시 시작한다.
 */
import { useMemo } from "react";

import type { StudioStoryCharacter } from "../planning/story-bible";
import type { StudioStoryCharacterProfile } from "../planning/studio-character-profile";
import { StudioCharacterIdentityAnchorPanel } from "./StudioCharacterIdentityAnchorPanel";
import { anchorFromStoryCharacter } from "./character-identity-anchor-bible";

export interface StudioCharacterIdentityAnchorSectionProps {
  readonly character: StudioStoryCharacter;
  readonly profile?: StudioStoryCharacterProfile | null;
}

export function StudioCharacterIdentityAnchorSection(
  props: StudioCharacterIdentityAnchorSectionProps,
) {
  const anchor = useMemo(
    () => anchorFromStoryCharacter(props.character, props.profile),
    [props.character, props.profile],
  );
  return <StudioCharacterIdentityAnchorPanel key={anchor.characterId} anchor={anchor} />;
}
