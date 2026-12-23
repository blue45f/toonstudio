import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { useWorkspaceMoreItems } from "./use-workspace-more-items";

/**
 * 작업공간 머리의 ⋯. 예전 둘째 줄(작업실 바로가기·공간 지도·공개 화면·보기)과 배경 음악·베타 안내·도움말이 여기 모였다.
 * 폰은 아래 탭이 없는 화면에서만 이 단추가 있고, 그때는 검색도 여기서 연다.
 */
export function WorkspaceMoreMenu({ withSearch, withMusic = false, defaultOpen }: {
  readonly withSearch: boolean;
  readonly withMusic?: boolean;
  readonly defaultOpen?: boolean;
}) {
  const bt = useBilingual("WorkspaceMoreMenu");
  const { items, panels } = useWorkspaceMoreItems({ withSearch, withMusic, withHelp: true });
  return (
    <>
      <MoreMenu label={bt("작업 화면 도구", "Workspace tools")} items={items} defaultOpen={defaultOpen} className="workspace-more-trigger" />
      {panels}
    </>
  );
}
