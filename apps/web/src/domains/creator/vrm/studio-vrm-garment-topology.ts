class IndexUnionFind {
  private readonly parent: Int32Array;

  private readonly rank: Uint8Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    this.rank = new Uint8Array(size);
    for (let index = 0; index < size; index += 1) this.parent[index] = index;
  }

  find(value: number): number {
    let root = value;
    while (this.parent[root] !== root) root = this.parent[root]!;
    while (this.parent[value] !== value) {
      const next = this.parent[value]!;
      this.parent[value] = root;
      value = next;
    }
    return root;
  }

  union(left: number, right: number): void {
    let leftRoot = this.find(left);
    let rightRoot = this.find(right);
    if (leftRoot === rightRoot) return;
    if (this.rank[leftRoot]! < this.rank[rightRoot]!) [leftRoot, rightRoot] = [rightRoot, leftRoot];
    this.parent[rightRoot] = leftRoot;
    if (this.rank[leftRoot] === this.rank[rightRoot]) this.rank[leftRoot] += 1;
  }
}

function topologyUnionFind(vertexCount: number, indices: readonly number[]): IndexUnionFind {
  const unionFind = new IndexUnionFind(vertexCount);
  for (let index = 0; index < indices.length; index += 3) {
    const a = indices[index]!;
    const b = indices[index + 1]!;
    const c = indices[index + 2]!;
    unionFind.union(a, b);
    unionFind.union(b, c);
    unionFind.union(c, a);
  }
  return unionFind;
}

type Sleeve = { start: number; count: number; anchor: number };

/** 한 번 연결 성분을 묶고 양 소매의 시작·끝·진동이 같은 몸판에 닿는지도 확인한다. */
export function inspectGarmentTopology(
  vertexCount: number,
  indices: readonly number[],
  torso: { leftSleeve: Sleeve; rightSleeve: Sleeve } | null,
) {
  const components = topologyUnionFind(vertexCount, indices);
  const roots = new Set<number>();
  for (const index of indices) roots.add(components.find(index));
  const componentCount = roots.size;
  if (!torso) return { componentCount, connected: true };
  const root = components.find(torso.leftSleeve.anchor);
  const connected = [torso.leftSleeve, torso.rightSleeve].every(({ anchor, start, count }) =>
    components.find(anchor) === root && components.find(start) === root && components.find(start + count - 1) === root);
  return { componentCount, connected };
}
