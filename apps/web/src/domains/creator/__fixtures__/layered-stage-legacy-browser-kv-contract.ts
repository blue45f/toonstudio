import ts from "typescript";

import { allow } from "./studio-browser-kv-findings";

export const LEGACY_WORKBENCH_FILE = "apps/web/src/domains/creator/generative/layered-stage-legacy-import.ts";
const READER_NAME = "readLegacyWorkbenchForImport";
const LEGACY_MODULE = "./layered-stage-legacy-import";

export const LAYERED_STAGE_LEGACY_BROWSER_KV_ALLOWANCES = Object.freeze([
  allow(
    LEGACY_WORKBENCH_FILE,
    "indexeddb-open",
    '"toonstudio-layered-stage-db"',
    1,
    "ADR-0014 class 4: 사용자가 이전 기기 원고 가져오기를 선택할 때만 기존 IndexedDB를 읽는 명시적 legacy import다. 기본 저장·복구는 SQLite/OPFS를 사용하며 이 reader는 이전 원문을 쓰거나 삭제하지 않는다.",
    "layered-stage-document.test.ts의 명시적 이전 기기 원고 가져오기 검증은 기본 load의 legacy 미사용, 원문 불변·put 없음, 없는 DB를 생성하지 않음을 확인한다. 권위 경계는 버전 없는 open 1회·readonly transaction·upgrade abort와 실제 버튼 안의 reader 선택을 고정한다. 기존 IDB는 import 원본으로 보존한다.",
  ),
]);

function sourceFile(source: string, tsx = false): ts.SourceFile {
  return ts.createSourceFile("legacy-workbench-contract.tsx", source, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function collectNodes(root: ts.Node, predicate: (node: ts.Node) => boolean): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (predicate(node)) nodes.push(node);
    node.forEachChild(visit);
  };
  visit(root);
  return nodes;
}

function readerReferences(file: ts.SourceFile): ts.Node[] {
  return collectNodes(file, (node) => {
    if (ts.isImportDeclaration(node)) {
      return ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === LEGACY_MODULE;
    }
    if (!ts.isCallExpression(node)) return false;
    if (ts.isIdentifier(node.expression)) return node.expression.text === READER_NAME;
    const specifier = node.arguments[0];
    return node.expression.kind === ts.SyntaxKind.ImportKeyword
      && specifier !== undefined && ts.isStringLiteral(specifier) && specifier.text === LEGACY_MODULE;
  });
}

export function legacyWorkbenchReaderReferences(source: string): number {
  return readerReferences(sourceFile(source)).length;
}

export function inspectLegacyWorkbenchReader(source: string) {
  const file = sourceFile(source);
  const upgrades = collectNodes(file, (node) => ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isPropertyAccessExpression(node.left) && node.left.name.text === "onupgradeneeded")
    .filter(ts.isBinaryExpression).map((node) => node.right);
  const transactions = collectNodes(file, (node) => ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "transaction")
    .filter(ts.isCallExpression);
  const upgrade = upgrades.length === 1 ? upgrades[0] : undefined;
  return {
    exportedReader: file.statements.some((node) => ts.isFunctionDeclaration(node)
      && node.name?.text === READER_NAME
      && node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)),
    upgradeHandlers: upgrades.length,
    upgradeSource: upgrade?.getText(file) ?? "",
    upgradeAborts: upgrade !== undefined && collectNodes(upgrade, (node) =>
      ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === "abort" && node.arguments.length === 0).length === 1,
    upgradeMarksAbsent: upgrade !== undefined && collectNodes(upgrade, (node) =>
      ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left) && node.left.text === "absent"
      && node.right.kind === ts.SyntaxKind.TrueKeyword).length === 1,
    readonlyModeSource: transactions.map((node) => node.arguments[1])
      .find((mode) => mode !== undefined && ts.isStringLiteral(mode) && mode.text === "readonly")?.getText(file) ?? "",
    transactionModes: transactions.map((node) => {
      const mode = node.arguments[1];
      return mode && ts.isStringLiteral(mode) ? mode.text : null;
    }),
  };
}

/** 모든 legacy 선택은 클릭 handler 안에, 그 handler의 사용은 실제 import 버튼 한 곳에만 둔다. */
export function legacyWorkbenchImportIsClickOnly(source: string): boolean {
  const file = sourceFile(source, true);
  const declarations = collectNodes(file, (node) => ts.isVariableDeclaration(node)
    && ts.isIdentifier(node.name) && node.name.text === "importLegacyArtwork").filter(ts.isVariableDeclaration);
  if (declarations.length !== 1) return false;
  const declaration = declarations[0];
  if (!declaration?.initializer) return false;
  const initializer = declaration.initializer;
  const readerUses = readerReferences(file);
  if (readerUses.length !== 2 || readerUses.some((node) =>
    node.pos < initializer.pos || node.end > initializer.end)) return false;
  const references = collectNodes(file, (node) => ts.isIdentifier(node)
    && node.text === "importLegacyArtwork" && node !== declaration.name);
  if (references.length !== 1) return false;
  const reference = references[0];
  if (!reference || !ts.isJsxExpression(reference.parent)) return false;
  const attribute = reference.parent.parent;
  if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name) || attribute.name.text !== "onClick") return false;
  const opening = attribute.parent.parent;
  if (!ts.isJsxOpeningElement(opening) || !ts.isIdentifier(opening.tagName) || opening.tagName.text !== "button") return false;
  return opening.parent.getText(file).includes("이전 기기 원고 가져오기");
}
