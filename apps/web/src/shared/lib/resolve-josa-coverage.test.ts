import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * 이름이나 숫자 뒤에 «은(는)»처럼 조사 두 벌을 적으면 화면에 그대로 보인다. 새로 적은 곳이 resolveJosa를 거치는지
 * 소스에서 확인한다. 걸리면 문장 전체를 resolveJosa(`…`)로 감싸거나, 앞말이 늘 영문이면 조사가 필요 없게 고쳐 쓴다.
 */

const SRC_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PACKAGES_ROOT = fileURLToPath(new URL("../../../../../packages/", import.meta.url));
const JOSA_MARK = /은\(는\)|는\(은\)|이\(가\)|가\(이\)|을\(를\)|를\(을\)|과\(와\)|와\(과\)|\(으\)로|으로\(로\)|로\(으로\)/gu;

/** 이 함수에 넘긴 글은 이름을 채운 뒤 resolveJosa를 거친다. */
const RESOLVING_CALLS: ReadonlySet<string> = new Set([
  "resolveJosa", "formatJosaTemplate", "formatI18nTemplate", "tText", "frozenStatus2Text", "frozenStatus3Text", "frozenStatus4Text", "frozenStatus5Text",
]);

const SHARED_FILLER = "shared/lib/i18n-bilingual-copy.ts";
/** `t("키", { name }, "{name}을(를) …")`을 채우는 곳. */
const CORE_TRANSLATOR = "shared/lib/i18n-core.ts";
/** 작업 화면 오류 문구 표. 저마다 같은 파일의 resolveProducerError가 채운다. */
const PRODUCER_ERROR_TABLES = [
  "asset-library", "auto-actions", "bible", "custom-font", "exports-raster", "interchange-ora", "opfs-recovery",
  "palette", "project-archive", "promise", "psd-import", "publish", "shortcut", "sketch",
  "storyworld",
].map((name) => `domains/creator/status-i18n/studio-producer-error-i18n-${name}.ts`);
/** 표와 채우는 함수가 한 파일에 있는 것. */
const SELF_FILLED = [
  ...PRODUCER_ERROR_TABLES,
  "domains/creator/planning/studio-story-seed.ts",
  "domains/creator/status-i18n/studio-collaboration-publish-status-i18n.ts",
  "domains/creator/status-i18n/studio-host-reason-i18n.ts",
  "domains/creator/status-i18n/studio-producer-error-i18n.ts",
  "domains/creator/status-i18n/studio-runtime-ops-status-i18n-core.ts",
  "domains/creator/status-i18n/studio-viewport-chrome-status-i18n-core.ts",
  "domains/creator/studio-authoring-tools-status-i18n.ts",
  "domains/creator/virtual-space/ambient-avatar-room/living-panel-copy.ts",
];
/** «{name}을(를)»로 적어 둔 문구 표 → 이름을 채우면서 resolveJosa를 부르는 파일. */
const COPY_TABLES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(SELF_FILLED.map((file) => [file, file])),
  "domains/creator/StudioCommandSearchDialog.tsx": "domains/creator/status-i18n/studio-panel-primary-status-i18n-core.ts",
  "domains/creator/StudioCommunityMarketplacePanel.tsx": "domains/creator/community-marketplace/marketplace-constants.ts",
  "domains/creator/StudioFileControlCenter.tsx": CORE_TRANSLATOR,
  "domains/creator/ai/reference-palette/studio-reference-palette-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/ai/studio-ai-error-i18n-t4t5.ts": "domains/creator/ai/studio-ai-error-i18n.ts",
  "domains/creator/ai/studio-onnx-colorize-layers.ts": "domains/creator/ai/studio-ai-error-i18n.ts",
  "domains/creator/assistant/webtoon-tension-copy.ts": SHARED_FILLER,
  "domains/creator/bg3d/StudioBg3dSkpSourceInfoPanel.tsx": CORE_TRANSLATOR,
  "domains/creator/bg3d/studio-bg3d-panels-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/cuttoon-editor/slices/useOptionsBarsSlice.ts": CORE_TRANSLATOR,
  "domains/creator/production-hub/quality-gaps/font-license-ledger-model.ts": SHARED_FILLER,
  "domains/creator/production-hub/quality-gaps/soft-lock-presence-model.ts": SHARED_FILLER,
  "domains/creator/production-hub/quality-gaps/work-style-sheet-model.ts": SHARED_FILLER,
  "domains/creator/production-hub/role-division/cut-slice-partition-stitch.ts": SHARED_FILLER,
  "domains/creator/publishing/quick-publish/publish-schedule-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/selection/studio-selection-border-draw-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/status-i18n/studio-runtime-ops-status-i18n.ts": "domains/creator/status-i18n/studio-runtime-ops-status-i18n-core.ts",
  "domains/creator/status-i18n/studio-viewport-chrome-status-i18n.ts": "domains/creator/status-i18n/studio-viewport-chrome-status-i18n-core.ts",
  "domains/creator/studio-host-status-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/studio-media-poser-status-i18n.ts": "domains/creator/status-i18n/studio-media-poser-status-i18n-core.ts",
  "domains/creator/studio-panel-primary-status-i18n.ts": "domains/creator/status-i18n/studio-panel-primary-status-i18n-core.ts",
  "domains/creator/studio-panel-status-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/vrm/studio-vrm-wardrobe-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/workspace/destructive-command-i18n.ts": CORE_TRANSLATOR,
  "domains/creator/vrm/StudioVrmPropPanel.tsx": "domains/creator/vrm/studio-vrm-hair-clip-copy.ts",
};

/** 일부러 두 벌을 남긴 곳. 까닭과 함께 적고, 적힌 개수보다 늘지 못한다. */
const LEFT_ON_PURPOSE: Readonly<Record<string, { readonly atMost: number; readonly reason: string }>> = {
  "shared/lib/resolve-josa.ts": { atMost: 11, reason: "바꿀 표기를 적은 표" },
  "domains/creator/editorial-remix/channel-drafts/distribution-quality.ts": { atMost: 4, reason: "작가 글에 남은 표기를 알려 주는 설명" },
};

interface Finding {
  readonly file: string;
  readonly line: number;
  readonly copy: string;
  /** «{name}» 자리표 바로 뒤라서 문구 표가 풀어 줄 수 있는 글. */
  readonly placeholder: boolean;
}

function sourceFiles(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => /\.tsx?$/u.test(file) && !/\.(?:test|spec)\.tsx?$|\.d\.ts$|(?:^|\/)(?:node_modules|dist|__tests__)\//u.test(file));
}

function isCopy(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node);
}

/** `const say = (…) => formatI18nTemplate(…)`처럼 파일 안에서 한 번 감싼 도우미도 조사를 푼다. */
function resolvingCallsIn(tree: ts.SourceFile): ReadonlySet<string> {
  const names = new Set(RESOLVING_CALLS);
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isArrowFunction(node.initializer)) {
      const { body } = node.initializer;
      if (ts.isCallExpression(body) && ts.isIdentifier(body.expression) && names.has(body.expression.text)) names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return names;
}

/** 두 벌 조사가 적힌 글 가운데 resolveJosa를 거치지 않는 것. 주석은 보지 않는다. */
function unresolvedJosa(file: string, source: string): Finding[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const resolvingCalls = resolvingCallsIn(tree);
  const findings: Finding[] = [];
  const visit = (node: ts.Node, resolved: boolean): void => {
    if (isCopy(node) && !resolved) {
      const start = node.getStart(tree, false);
      for (const match of source.slice(start, node.getEnd()).matchAll(JOSA_MARK)) {
        const at = start + match.index;
        findings.push({
          file,
          line: tree.getLineAndCharacterOfPosition(at).line + 1,
          copy: source.slice(Math.max(start, at - 24), at + match[0].length + 12).replace(/\s+/gu, " "),
          placeholder: (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && /\{[\p{L}\p{N}_]+\}[\s"'”’»)]*$/u.test(source.slice(start, at).replaceAll("\\", "")),
        });
      }
    }
    if (ts.isTaggedTemplateExpression(node) && ts.isIdentifier(node.tag) && resolvingCalls.has(node.tag.text)) {
      const { template } = node;
      if (ts.isTemplateExpression(template)) {
        visit(template.head, true);
        for (const span of template.templateSpans) {
          // Tagged interpolation preserves values, so only authored template chunks resolve.
          visit(span.expression, resolved);
          visit(span.literal, true);
        }
      } else visit(template, true);
      return;
    }
    const resolves = ts.isCallExpression(node) && ts.isIdentifier(node.expression) && resolvingCalls.has(node.expression.text);
    ts.forEachChild(node, (child) => visit(child, resolved || resolves));
  };
  visit(tree, false);
  return findings;
}

function scan(root: string): Finding[] {
  return sourceFiles(root).flatMap((file) => {
    const source = readFileSync(path.join(root, file), "utf8");
    return source.search(JOSA_MARK) < 0 ? [] : unresolvedJosa(file, source);
  });
}

const describeFinding = ({ file, line, copy }: Finding) => `${file}:${line} …${copy}…`;

describe("두 벌 조사가 화면까지 가지 않게 막기", () => {
  it("감싸지 않은 템플릿·이어 붙인 글·JSX 글을 찾아낸다", () => {
    const source = [
      "const a = `${name}을(를) 옮겼어요`;",
      "const b = resolveJosa(`${name}을(를) 옮겼어요`);",
      "const c = field.ko + \"을(를) 적어 주세요\";",
      "const d = <p>{name}이(가) 없어요</p>;",
      "const e = <p>{resolveJosa(`${name}이(가) 없어요`)}</p>;",
      "const f = formatI18nTemplate(bt(\"{name}을(를) 옮기기\", \"Move {name}\"), { name });",
      "const g = \"“{name}”은(는) 없어요\"; // 은(는)은 주석에 적어도 된다",
      "const say = (ko, en, values) => formatI18nTemplate(bt(ko, en), values);",
      "const h = say(\"{name}을(를) 옮겼어요\", \"Moved {name}\", { name });",
      'const i = resolveJosa`${name}을(를) 옮겼어요`;',
      'const j = resolveJosa`${"이름이(가)"}`;',
      'const k = `{name}이(가) 없어요. ${note}`;',
    ].join("\n");
    expect(unresolvedJosa("sample.tsx", source).map(({ line, placeholder }) => [line, placeholder]))
      .toEqual([[1, false], [3, false], [4, false], [7, true], [11, false], [12, true]]);
  });

  it("웹 소스의 두 벌 조사는 모두 resolveJosa를 거친다", () => {
    const left = new Map<string, number>();
    const unresolved = scan(SRC_ROOT).filter((finding) => {
      if (finding.placeholder && COPY_TABLES[finding.file]) return false;
      const count = (left.get(finding.file) ?? 0) + 1;
      left.set(finding.file, count);
      return count > (LEFT_ON_PURPOSE[finding.file]?.atMost ?? 0);
    });
    expect(unresolved.map(describeFinding)).toEqual([]);
  });

  it("문구 표를 푸는 파일은 이름을 채운 뒤 resolveJosa를 부른다", () => {
    for (const resolver of new Set(Object.values(COPY_TABLES))) {
      expect(readFileSync(path.join(SRC_ROOT, resolver), "utf8"), resolver).toMatch(/(?:resolveJosa|formatJosaTemplate)\(/u);
    }
  });

  it("resolveJosa를 부를 수 없는 packages에는 두 벌 조사를 적지 않는다", () => {
    expect(scan(PACKAGES_ROOT).map(describeFinding)).toEqual([]);
  });
});
