import { carryStudioFill } from "./studio-fill-layer";

type Layers = readonly { readonly id: string }[];
interface PageLike<Element> { readonly id: string; readonly elements: Element[]; readonly groups?: Layers }

interface StudioDocumentCommits<Element, Page extends PageLike<Element>, Patch, PageOptions> {
  readonly commit: (next: Element[], patch?: Patch, pageId?: string, reportRejection?: import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter) => boolean;
  readonly commitCoalesced: (next: Element[], key: string, patch?: Patch) => void;
  readonly commitPages: (next: Page[], options?: PageOptions) => boolean;
}

/**
 * 채우기는 «적용»을 누르기 전까지 미리보기라서, 원고가 바뀌면 사라진다.
 * 다른 편집이 들어오면 채운 색을 먼저 원고에 넣고, 그 편집을 채운 원고 위에 얹는다. 되돌리기는 따로따로 된다.
 */
export function settleStudioFillBeforeCommits<Element extends { readonly id: string; readonly groupId?: string }, Page extends PageLike<Element>, Patch extends { readonly groups?: Layers }, PageOptions>(
  commits: StudioDocumentCommits<Element, Page, Patch, PageOptions>,
  fill: {
    readonly pending: () => boolean;
    readonly settle: () => void;
    readonly pages: () => readonly Page[];
    /** 지금 보고 있는 페이지. 채우기 미리보기는 이 페이지에만 있다. */
    readonly pageId: string;
  },
): StudioDocumentCommits<Element, Page, Patch, PageOptions> {
  const elements = (): Element[] => fill.pages().find(({ id }) => id === fill.pageId)?.elements ?? [];
  const settled = () => {
    if (!fill.pending()) return null;
    const before = elements();
    fill.settle();
    const after = elements();
    return (next: Element[], layers?: Layers) => carryStudioFill(next, before, after, layers);
  };
  return {
    commit: (next, patch, pageId, reportRejection) => {
      const carry = settled();
      const resolved = carry && (pageId ?? fill.pageId) === fill.pageId ? carry(next, patch?.groups) : next;
      return reportRejection ? commits.commit(resolved, patch, pageId, reportRejection) : commits.commit(resolved, patch, pageId);
    },
    commitCoalesced: (next, key, patch) => {
      const carry = settled();
      commits.commitCoalesced(carry ? carry(next) : next, key, patch);
    },
    commitPages: (next, options) => {
      const carry = settled();
      return commits.commitPages(carry ? next.map((edited) => (edited.id === fill.pageId ? { ...edited, elements: carry(edited.elements, edited.groups ?? []) } : edited)) : next, options);
    },
  };
}
