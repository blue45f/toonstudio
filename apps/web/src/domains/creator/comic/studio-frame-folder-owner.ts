/** 컷 폴더가 어느 컷의 것인지 찾는다. 세로 여백과 «사선 컷·여백 리듬»이 함께 쓴다. */
import { isFrameFolderGroupName, possibleFrameFolderGroupNames } from "./studio-frame-folder-name";

interface FolderItem {
  readonly type: string;
  readonly groupId?: string;
}

/**
 * 컷 폴더마다 그 컷의 id. 컷과 폴더를 잇는 값은 없어 이름으로 찾고, 컷의 이름을 바꿨으면 폴더에 든 것이 가장 많이 놓인 컷으로 본다.
 * 폴더 이름은 만들 때의 화면 언어로 지어져 있어 두 언어를 모두 본다.
 */
export function readCutFolderOwners<E extends FolderItem>({ cuts, elements, groups, cutOf }: {
  readonly cuts: readonly { readonly id: string; readonly name?: string }[];
  readonly elements: readonly E[];
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  /** 이 요소가 놓인 컷. */
  readonly cutOf: (element: E) => string | null;
}): ReadonlyMap<string, string> {
  return new Map(groups.filter(({ name }) => isFrameFolderGroupName(name)).flatMap(({ id: folder, name }) => {
    const held = elements.filter(({ groupId, type }) => groupId === folder && type !== "frame").flatMap((element) => cutOf(element) ?? []);
    const named = cuts.filter((cut) => [cut.id, cut.name ?? ""].some((label) => label.trim() !== "" && possibleFrameFolderGroupNames(label).includes(name))).map(({ id }) => id);
    const counted = (named.length > 0 ? named : [...new Set(held)]).map((cut) => ({ cut, count: held.filter((id) => id === cut).length })).sort((a, b) => b.count - a.count);
    const [first, second] = counted;
    // 두 컷의 것이 똑같이 들어 있으면 누구의 폴더인지 알 수 없다.
    return first && first.count !== second?.count ? [[folder, first.cut] as const] : [];
  }));
}
