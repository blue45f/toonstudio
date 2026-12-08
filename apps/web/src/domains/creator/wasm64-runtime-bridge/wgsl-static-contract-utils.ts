/**
 * Wasm64 WGSL 셰이더 정적 계약 공통 검증 유틸리티.
 *
 * Wave 68(얕은 물 유체 핑퐁 WGSL)과 Wave 136(감산 안료 혼색 WGSL)이 각각 구현하던
 * 주석 제거 · 괄호 균형 · 바인딩(@group/@binding) 중복 탐지 · @compute/@fragment
 * 진입점 수집 · 16바이트 유니폼 정렬 검사를 단일 정본 헬퍼로 통일한다.
 */

export interface WgslDelimiterBalanceResult {
  readonly balanced: boolean;
  readonly unexpectedCloser: string | null;
  readonly unclosedCount: number;
}

export interface WgslScannedBindingDeclaration {
  readonly group: number;
  readonly binding: number;
  readonly addressSpace: string;
  readonly accessMode: "uniform" | "read" | "read_write" | "texture_or_sampler";
  readonly name: string;
  readonly duplicate: boolean;
}

const CLOSING_TO_OPENING: Readonly<Record<string, string>> = {
  ")": "(",
  "}": "{",
  "]": "[",
};

/** 한 줄 주석(`// ...`)과 블록 주석을 제거한 WGSL 소스를 반환한다. */
export function stripWgslLineComments(source: string): string {
  const withoutBlockComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return withoutBlockComments
    .split("\n")
    .map((line) => {
      const commentIdx = line.indexOf("//");
      return commentIdx >= 0 ? line.slice(0, commentIdx) : line;
    })
    .join("\n");
}

/** 주석이 제거된(또는 일반) WGSL 소스의 `() {} []` 괄호 균형을 검사한다. */
export function inspectWgslDelimiterBalance(strippedSource: string): WgslDelimiterBalanceResult {
  const stack: string[] = [];
  for (let i = 0; i < strippedSource.length; i += 1) {
    const ch = strippedSource.charAt(i);
    if (ch === "(" || ch === "{" || ch === "[") {
      stack.push(ch);
      continue;
    }
    const expectedOpening = CLOSING_TO_OPENING[ch];
    if (expectedOpening !== undefined) {
      if (stack.pop() !== expectedOpening) {
        return {
          balanced: false,
          unexpectedCloser: ch,
          unclosedCount: stack.length,
        };
      }
    }
  }
  return {
    balanced: stack.length === 0,
    unexpectedCloser: null,
    unclosedCount: stack.length,
  };
}

/** WGSL 소스에서 `@compute @workgroup_size(...) fn <name>` 진입점 이름을 순서대로 수집한다. */
export function collectWgslComputeEntryPoints(
  source: string,
  options?: { readonly requireWorkgroup3D?: boolean },
): string[] {
  const workgroupExpr = options?.requireWorkgroup3D
    ? "\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+\\s*\\)"
    : "\\([^)]*\\)";
  const regex = new RegExp(
    `(?:@compute\\s+@workgroup_size${workgroupExpr}|@workgroup_size${workgroupExpr}\\s+@compute)\\s+fn\\s+([A-Za-z_][A-Za-z0-9_]*)\\s*\\(`,
    "g",
  );
  const entryPoints: string[] = [];
  let match = regex.exec(source);
  while (match !== null) {
    if (match[1]) entryPoints.push(match[1]);
    match = regex.exec(source);
  }
  return entryPoints;
}

/** WGSL 소스에서 `@fragment fn <name>` 진입점 이름을 순서대로 수집한다. */
export function collectWgslFragmentEntryPoints(source: string): string[] {
  const regex = /@fragment\s+fn\s+([A-Za-z_][A-Za-z0-9_]*)/g;
  const entryPoints: string[] = [];
  let match = regex.exec(source);
  while (match !== null) {
    if (match[1]) entryPoints.push(match[1]);
    match = regex.exec(source);
  }
  return entryPoints;
}

/** `@group(g) @binding(b) var... name:` 선언을 모두 스캔하고 중복 바인딩 여부를 표시한다. */
export function scanWgslBindingDeclarations(
  source: string,
  options?: { readonly requireBufferVarSpace?: boolean },
): WgslScannedBindingDeclaration[] {
  const pattern = options?.requireBufferVarSpace
    ? /@(?:group\((\d+)\)\s+@binding\((\d+)\)|binding\((\d+)\)\s+@group\((\d+)\))\s+var<(uniform|storage(?:\s*,\s*(?:read|read_write))?)>\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/g
    : /@(?:group\(\s*(\d+)\s*\)\s*@binding\(\s*(\d+)\s*\)|binding\(\s*(\d+)\s*\)\s*@group\(\s*(\d+)\s*\))\s+var(?:<([^>]+)>)?\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/g;

  const seen = new Set<string>();
  const declarations: WgslScannedBindingDeclaration[] = [];
  let match = pattern.exec(source);
  while (match !== null) {
    const group = Number(match[1] ?? match[4]);
    const binding = Number(match[2] ?? match[3]);
    const rawSpace = (match[5] ?? "").replace(/\s+/g, "");
    const key = `${group}:${binding}`;
    const duplicate = seen.has(key);
    seen.add(key);
    const accessMode: WgslScannedBindingDeclaration["accessMode"] =
      rawSpace === "storage,read"
        ? "read"
        : rawSpace === "storage,read_write"
          ? "read_write"
          : rawSpace === "uniform"
            ? "uniform"
            : "texture_or_sampler";
    declarations.push({
      group,
      binding,
      addressSpace: rawSpace || "handle",
      accessMode,
      name: match[6] ?? "",
      duplicate,
    });
    match = pattern.exec(source);
  }
  return declarations;
}
