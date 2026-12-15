/** TypeScript가 생략하도록 설정한 선언 검사도 checked coverage에는 그대로 남긴다. */
export function typecheckFileCost(options, file) {
  return (options.skipLibCheck && file.declaration)
    || (options.skipDefaultLibCheck && file.defaultLibrary) ? 0 : file.bytes;
}

/** 전체 Program 파일을 기존 순서와 바이트·활성 파일 상한 예산대로 묶으며 비용 0인 파일도 반환한다. */
export function partitionFiles(identity, maxBytes, maxActiveFiles = Infinity) {
  const groups = [];
  let group = [];
  let bytes = 0;
  let activeFiles = 0;
  for (const file of identity.files) {
    const cost = typecheckFileCost(identity.options, file);
    if (group.length > 0 && (bytes + cost > maxBytes || (cost > 0 && activeFiles >= maxActiveFiles))) {
      groups.push(group);
      group = [];
      bytes = 0;
      activeFiles = 0;
    }
    group.push(file.path);
    bytes += cost;
    if (cost > 0) activeFiles += 1;
  }
  if (group.length > 0) groups.push(group);
  return groups;
}

/**
 * 실패한 작업만 유효 소스 비용으로 양분하고 나머지 대기 그룹과 원래 바이트 예산은 유지한다.
 * 한 그룹의 메모리 실패 때문에 다른 그룹까지 줄여 전체 AST를 반복 로드하지 않는다.
 * 실제 OOM이 비용 0인 그룹에서 발생한 경우에도 파일 수를 줄여 결국 한 파일까지 확인한다.
 */
export function repartitionFailedTypecheckShard(identity, failedFiles, pending, maxBytes) {
  if (failedFiles.length < 2) throw new Error("단일 파일 메모리 실패는 분할할 수 없습니다.");
  const metadata = new Map(identity.files.map((file) => [file.path, file]));
  const fileFor = (path) => {
    const file = metadata.get(path);
    if (!file) throw new Error(`전체 프로그램에 없는 분할 파일: ${path}`);
    return file;
  };
  const costs = failedFiles.map((path) => typecheckFileCost(identity.options, fileFor(path)));
  const totalCost = costs.reduce((sum, cost) => sum + cost, 0);
  let splitAt = Math.ceil(failedFiles.length / 2);
  if (totalCost > 0) {
    let leftCost = 0;
    let bestCostDistance = Infinity;
    let bestCountDistance = Infinity;
    for (let index = 1; index < failedFiles.length; index += 1) {
      leftCost += costs[index - 1];
      const costDistance = Math.abs(leftCost - totalCost / 2);
      const countDistance = Math.abs(index - failedFiles.length / 2);
      if (costDistance < bestCostDistance
        || costDistance === bestCostDistance && countDistance <= bestCountDistance) {
        splitAt = index;
        bestCostDistance = costDistance;
        bestCountDistance = countDistance;
      }
    }
  }
  const left = failedFiles.slice(0, splitAt);
  const right = failedFiles.slice(splitAt);
  for (const group of pending) for (const path of group) fileFor(path);
  // 중첩 실패에서도 이미 나눈 형제나 실행 전 그룹을 다시 합치거나 쪼개지 않는다.
  return { left, right, maxBytes, pending: [left, right, ...pending] };
}
