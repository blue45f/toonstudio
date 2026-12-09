type ReplyTreeNode<T> = T & { children: ReplyTreeNode<T>[] };

/** 부모가 보이지 않는 댓글은 최상위로 올려 내용을 유지한다. */
export function buildReplyTree<T extends { id: string; parentId?: string | null; createdAt: string | number }>(rows: T[]): ReplyTreeNode<T>[] {
  const nodes = rows.map((row) => ({ ...row, children: [] as ReplyTreeNode<T>[] }));
  const lookup = new Map<string, ReplyTreeNode<T>>(nodes.map((node) => [node.id, node]));
  const roots: ReplyTreeNode<T>[] = [];
  for (const node of nodes) {
    if (node.parentId) {
      const parent = lookup.get(node.parentId);
      if (parent) {
        parent.children.push(node);
        continue;
      }
    }
    roots.push(node);
  }
  return roots;
}

/** 삭제 표시는 작성자 정보와 본문을 반환하지 않으며 대화 구조를 유지한다. */
export function maskDeletedReply<T extends { text: string; author: { id?: string; name: string; avatar: string } }>(
  reply: T,
  deleted: boolean,
): T & { deleted: boolean } {
  if (!deleted) return { ...reply, deleted: false };
  return { ...reply, deleted: true, text: "", author: { name: "삭제됨", avatar: "#5b5751" } };
}

export function countReplyTree(items: { children?: unknown[] }[]): number {
  return items.reduce((count, item) => count + 1 + countReplyTree((item.children ?? []) as { children?: unknown[] }[]), 0);
}
