import type {
  RendererAuthority,
  RendererAuthorityWithoutPrimary,
  RendererRole,
  RendererRoleEntry,
} from "./renderer-roles";

const ROLE_ORDER: readonly RendererRole[] = Object.freeze([
  "primary",
  "provider",
  "reference",
  "lab",
]);

const ROLE_LABEL: Readonly<Record<RendererRole, string>> = Object.freeze({
  primary: "primary (단독 소유)",
  provider: "provider (명시 선택)",
  reference: "reference (비교 전용)",
  lab: "lab (제품 호출부 0)",
});

const BRUSH_GPU_SUBMISSION_BOUNDARY_LINES: readonly string[] = Object.freeze([
  ``,
  `### 브러시 GPU 제출 경계`,
  ``,
  `- 현재: WebGPU 분석형 브러시는 작업 표면의 뷰와 도장 업로드용 배열을 재사용한다. 생산자가 검증·동결한 동일 실행 환경의 계획만 복사 없이 넘긴다. 외부 요청·Worker에서 복제된 계획에는 기존 입력 검증과 도장 수 제한을 그대로 적용한다. 텍스처형 셰이더는 뷰포트와 필압·종이결 상수가 바뀔 때만 다시 전송한다.`,
  `- 목표: 입력 정리와 획 생성은 Rust/Wasm SIMD, 픽셀 합성과 상태는 GPU 타일에 두는 구조다. 유화·수채처럼 앞 도장에서 물감을 머금는 브러시는 동시 실행만으로 대체하지 않는다. 기존 저장·재생과 픽셀을 비교하고 실기기에서 지연을 측정하기 전에는 GPU를 기본값으로 전환하지 않는다.`,
]);

export const RENDERER_ROLES_DOC_PATH = "docs/engines/renderer-roles.md" as const;
export const RENDERER_ROLES_GENERATOR_PATH =
  "scripts/generate-studio-renderer-roles.mts" as const;
export const RENDERER_ROLES_LEDGER_PATH =
  "packages/studio-engine-registry/src/renderer-roles.ts" as const;

function cell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r\n|[\r\n]/g, " ");
}

function codeList(values: readonly string[]): string {
  if (values.length === 0) return "—";
  return values.map((value) => `\`${cell(value)}\``).join("<br>");
}

function sortedLedger(
  ledger: readonly RendererRoleEntry[],
): readonly RendererRoleEntry[] {
  return [...ledger].sort((a, b) => {
    const roleDelta = ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role);
    if (roleDelta !== 0) return roleDelta;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * 원장 → 문서 본문. 순수 함수이며 같은 입력에 항상 같은 문자열을 준다.
 * 날짜·환경·랜덤을 넣지 않는다(드리프트 가드가 이걸 비교한다).
 */
export function renderRendererRoleLedgerMarkdownDocument(
  ledger: readonly RendererRoleEntry[],
  authorities: readonly RendererAuthority[],
  authoritiesWithoutPrimary: readonly RendererAuthorityWithoutPrimary[],
): string {
  const lines: string[] = [];

  lines.push(
    `<!-- GENERATED FILE — DO NOT EDIT BY HAND. -->`,
    `<!-- Source of truth: ${RENDERER_ROLES_LEDGER_PATH} (STUDIO_RENDERER_ROLE_LEDGER) -->`,
    `<!-- Regenerate: pnpm generate:studio-renderer-roles -->`,
    `<!-- Verify: pnpm verify:studio-renderer-roles -->`,
    ``,
    `# Studio 렌더러/엔진 역할 원장`,
    ``,
    `이 문서는 손으로 쓰지 않는다. \`${RENDERER_ROLES_LEDGER_PATH}\` 의`,
    `\`STUDIO_RENDERER_ROLE_LEDGER\` 에서 \`${RENDERER_ROLES_GENERATOR_PATH}\` 가 생성하며,`,
    `디스크 내용이 원장과 다르면 테스트가 깨진다. 엔진 역할을 바꾸려면 문서가 아니라`,
    `원장을 고쳐야 한다.`,
    ``,
    `## 역할 정의`,
    ``,
    `| 역할 | 뜻 |`,
    `| --- | --- |`,
    `| \`primary\` | 제품 권위(authority)를 단독으로 소유한다. 오늘의 기본 엔진. |`,
    `| \`provider\` | 제품에 배선돼 있지만 명시적으로 선택되는 게이트형 엔진. 단독 권위 없음. |`,
    `| \`reference\` | 제품 픽셀 경로에 없다. parity/golden/비교 전용. |`,
    `| \`lab\` | 구현은 있으나 제품 호출부가 0건이다. import 스캐너가 강제한다. |`,
    ``,
    `기계 검사 불변식:`,
    ``,
    `1. 모든 권위는 정확히 하나의 \`primary\` 소유자를 가진다(아래 "소유자 없는 권위" 예외).`,
    `2. \`provider\`/\`reference\`/\`lab\` 은 권위를 가질 수 없다.`,
    `3. \`lab\` 엔진의 모듈 지정자·심볼은 \`apps/web/src/\`, \`apps/\` 비테스트 소스에 0건이어야 한다.`,
    `4. 모든 근거 경로는 디스크에 실제로 존재해야 한다.`,
    ``,
    `## 원장`,
    ``,
    `| id | 역할 | 목표 역할 | 권위 | 근거 경로 | 후보ID | 비고 |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
  );

  for (const entry of sortedLedger(ledger)) {
    lines.push(
      `| \`${cell(entry.id)}\`<br>${cell(entry.displayName)} `
      + `| ${ROLE_LABEL[entry.role]} `
      + `| ${entry.targetRole === undefined ? "—" : ROLE_LABEL[entry.targetRole]} `
      + `| ${codeList(entry.authorities)} `
      + `| ${codeList(entry.evidence)} `
      + `| ${entry.candidateId === undefined ? "—" : `\`${cell(entry.candidateId)}\``} `
      + `| ${cell(entry.note)} |`,
    );
  }

  lines.push(...BRUSH_GPU_SUBMISSION_BOUNDARY_LINES);

  lines.push(``, `## 권위별 단독 소유자`, ``, `| 권위 | primary 소유자 |`, `| --- | --- |`);
  const unowned = new Map(
    authoritiesWithoutPrimary.map((declaration) => [
      declaration.authority,
      declaration.reason,
    ]),
  );
  for (const authority of authorities) {
    if (unowned.has(authority)) continue;
    const owners = ledger
      .filter(
        (entry) => entry.role === "primary" && entry.authorities.includes(authority),
      )
      .map((entry) => `\`${cell(entry.id)}\``);
    lines.push(
      `| \`${cell(authority)}\` | ${owners.length === 0 ? "**없음(불변식 위반)**" : owners.join(", ")} |`,
    );
  }

  lines.push(``, `## 소유자 없는 권위`, ``);
  if (unowned.size === 0) {
    lines.push(`없음. 모든 권위에 단독 \`primary\` 소유자가 있다.`);
  } else {
    lines.push(`| 권위 | 이유 |`, `| --- | --- |`);
    for (const authority of authorities) {
      const reason = unowned.get(authority);
      if (reason === undefined) continue;
      lines.push(`| \`${cell(authority)}\` | ${cell(reason)} |`);
    }
  }

  const labEntries = sortedLedger(ledger).filter((entry) => entry.role === "lab");
  lines.push(``, `## lab 엔진 스캔 대상`, ``);
  if (labEntries.length === 0) {
    lines.push(`\`lab\` 엔진이 없다.`);
  } else {
    lines.push(
      `아래 지정자·심볼은 \`apps/web/src/\`, \`apps/\` 의 비테스트 \`.ts\`/\`.tsx\`/\`.mts\` 에서`,
      `0건이어야 한다. 위반은 테스트가 파일 단위로 보고한다.`,
      ``,
      `| id | 모듈 지정자 | 제품 심볼 |`,
      `| --- | --- | --- |`,
    );
    for (const entry of labEntries) {
      lines.push(
        `| \`${cell(entry.id)}\` | ${codeList(entry.moduleSpecifiers)} `
        + `| ${codeList(entry.productSymbols ?? [])} |`,
      );
    }
  }

  lines.push(``);
  return lines.join("\n");
}
