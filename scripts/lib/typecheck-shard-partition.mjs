/** TypeScript가 생략하도록 설정한 선언 검사도 checked coverage에는 그대로 남긴다. */
export function typecheckFileCost(options, file) {
  return (options.skipLibCheck && file.declaration)
    || (options.skipDefaultLibCheck && file.defaultLibrary) ? 0 : file.bytes;
}

/** 전체 Program 파일을 기존 순서와 바이트 예산대로 묶으며 비용 0인 파일도 반환한다. */
export function partitionFiles(identity, maxBytes) {
  const groups = [];
  let group = [];
  let bytes = 0;
  for (const file of identity.files) {
    const cost = typecheckFileCost(identity.options, file);
    if (group.length > 0 && bytes + cost > maxBytes) {
      groups.push(group);
      group = [];
      bytes = 0;
    }
    group.push(file.path);
    bytes += cost;
  }
  if (group.length > 0) groups.push(group);
  return groups;
}

/**
 * 실패한 작업은 유효 소스 비용을 기준으로 두 부분으로 줄인다. 남은 큐에도 같은 바이트
 * 예산을 적용해 비용 0인 .d.ts 수만큼 전체 AST를 반복 로드하는 count 기반 분할을 피한다.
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
  const nextMaxBytes = totalCost > 0 ? Math.max(1, Math.min(maxBytes, Math.floor(totalCost / 2))) : maxBytes;
  const queuedFiles = pending.flat().map(fileFor);
  // 비용 0 실패는 이미 분할한 형제를 다시 합치지 않는다. 반복 실패 시에도 크기가 감소한다.
  const queued = totalCost > 0
    ? partitionFiles({ ...identity, files: queuedFiles }, nextMaxBytes)
    : pending;
  return { left, right, maxBytes: nextMaxBytes, pending: [left, right, ...queued] };
}
