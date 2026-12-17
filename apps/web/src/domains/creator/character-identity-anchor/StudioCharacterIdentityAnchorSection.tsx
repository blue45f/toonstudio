/**
 * 캐릭터 시트 화면에 붙는 정체성 앵커 섹션.
 *
 * 이야기 바이블 캐릭터 카드와 서술 시트에서 앵커를 만들어 패널에
 * 넘긴다. ownerId·projectId를 주면 앵커 바이블 문서를 서버와 연결한다:
 * 서버에 이 캐릭터 앵커가 있으면 그쪽을 팀 기준으로 보여 주고, 없으면
 * 파생 앵커를 올려 팀이 같은 고정 특징을 본다. 캐릭터가 바뀌면 가변
 * 속성 선택도 처음부터 다시 시작한다.
 */
import { useEffect, useMemo, useState } from "react";

import { StudioProjectDocumentSyncBar } from "../project/StudioProjectDocumentSyncBar";
import { useStudioProjectDocumentSync } from "../project/use-studio-project-document-sync";
import type { StudioStoryCharacter } from "../planning/story-bible";
import type { StudioStoryCharacterProfile } from "../planning/studio-character-profile";
import { StudioCharacterConsistencyRateSection } from "./StudioCharacterConsistencyRateSection";
import { StudioCharacterIdentityAnchorPanel } from "./StudioCharacterIdentityAnchorPanel";
import { anchorFromStoryCharacter } from "./character-identity-anchor-bible";
import type { CharacterIdentityAnchor } from "./character-identity-anchor";

export interface StudioCharacterIdentityAnchorSectionProps {
  readonly character: StudioStoryCharacter;
  readonly profile?: StudioStoryCharacterProfile | null;
  readonly ownerId?: string;
  readonly projectId?: string;
}

export function StudioCharacterIdentityAnchorSection(
  props: StudioCharacterIdentityAnchorSectionProps,
) {
  const derived = useMemo(
    () => anchorFromStoryCharacter(props.character, props.profile),
    [props.character, props.profile],
  );
  const [anchors, setAnchors] = useState<readonly CharacterIdentityAnchor[]>(
    [],
  );
  const sync = useStudioProjectDocumentSync({
    kind: "identity-anchor-bible",
    ownerId: props.ownerId ?? null,
    projectId: props.projectId ?? "",
    document: { version: 1, anchors },
    onRemoteDocument: (document) => setAnchors(document.anchors),
  });

  const serverAnchor = anchors.find(
    (anchor) => anchor.characterId === derived.characterId,
  );

  useEffect(() => {
    if (
      !props.ownerId ||
      sync.status !== "synced" ||
      !sync.canWrite ||
      serverAnchor
    ) {
      return;
    }
    setAnchors((current) =>
      current.some((anchor) => anchor.characterId === derived.characterId)
        ? current
        : [...current, derived],
    );
  }, [derived, props.ownerId, serverAnchor, sync.canWrite, sync.status]);

  const anchor = serverAnchor ?? derived;
  return (
    <div className="space-y-2">
      {props.ownerId ? (
        <StudioProjectDocumentSyncBar kind="identity-anchor-bible" sync={sync} />
      ) : null}
      <StudioCharacterIdentityAnchorPanel key={anchor.characterId} anchor={anchor} />
      <StudioCharacterConsistencyRateSection characterId={anchor.characterId} />
    </div>
  );
}
