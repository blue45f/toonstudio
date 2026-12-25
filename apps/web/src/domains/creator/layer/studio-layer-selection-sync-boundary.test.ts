import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

import { LAYER_SELECTION_LIMIT } from "./layers";

const pageUrl = new URL("../StudioCuttoonEditorHost.tsx", import.meta.url);
const inspectorUrl = new URL("../StudioInspectorAsideShell.tsx", import.meta.url);
const pageSource = readStudioCuttoonEditorHostSource();
const inspectorSource = readFileSync(inspectorUrl, "utf8");
const pageFile = ts.createSourceFile(
  pageUrl.pathname,
  pageSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);

function nestedFunction(name: string): ts.FunctionDeclaration {
  let match: ts.FunctionDeclaration | null = null;
  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(pageFile);
  if (!match) throw new Error(`Missing nested function ${name}`);
  return match;
}

function callsIn(node: ts.Node): ts.CallExpression[] {
  const calls: ts.CallExpression[] = [];
  function visit(current: ts.Node): void {
    if (ts.isCallExpression(current)) calls.push(current);
    ts.forEachChild(current, visit);
  }
  visit(node);
  return calls;
}

function calledIdentifier(call: ts.CallExpression): string | null {
  return ts.isIdentifier(call.expression) ? call.expression.text : null;
}

describe("Studio canvas and layer navigator selection boundary", () => {
  it("projects canvas single/multi selection into the navigator without inventing a second owner", () => {
    expect(inspectorSource).toContain(
      "selectedIds={marqueeIds.length > 0 ? marqueeIds : selectedId ? [selectedId] : []}",
    );
    expect(inspectorSource).toContain("onSelectionChange={selectLayersFromNavigator}");
    expect(inspectorSource).toContain('drawingToolActive={(tool === "draw" || (advancedFillActive && (selected?.type !== "image" || isStudioFillLayer(selected.id)))) && !masterEditMode}');
  });

  it("maps navigator 0/1/2+ selection back to the authoritative canvas selection shape", () => {
    const selectionAdapter = nestedFunction("selectLayersFromNavigator");
    const calls = callsIn(selectionAdapter);
    const validIdsDeclaration = selectionAdapter.body
      ?.statements.flatMap((statement) =>
        ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [],
      )
      .find(
        (declaration) =>
          ts.isIdentifier(declaration.name) && declaration.name.text === "validIds",
      );
    expect(validIdsDeclaration?.initializer?.getText(pageFile)).toMatch(
      /new Set\(ids\).*filter\(\(id\) => elementById\.has\(id\)\).*slice\(0, 500\)/u,
    );
    // SVG 복사는 이 수만큼 골라져 있으면 레이어를 통째로 고른 것으로 보므로 두 수가 같아야 한다.
    expect(LAYER_SELECTION_LIMIT).toBe(500);

    const selectToolCall = calls.find(
      (call) =>
        calledIdentifier(call) === "setTool"
        && ts.isStringLiteral(call.arguments[0])
        && call.arguments[0].text === "select",
    );
    expect(selectToolCall).toBeDefined();
    // 펜을 든 채 그리기 대상만 옮길 때(`keepTool`)만 도구를 그대로 둔다. 그 밖에는 언제나 선택 도구다.
    const toolGuard = selectToolCall!.parent.parent;
    expect(ts.isIfStatement(toolGuard) && toolGuard.expression.getText(pageFile))
      .toBe("options?.keepTool !== true");
    expect(calls.filter((call) => calledIdentifier(call) === "setTool")).toHaveLength(1);

    const applySelectionCall = calls.find(
      (call) => calledIdentifier(call) === "applyGroupSelectionState",
    );
    expect(applySelectionCall).toBeDefined();
    expect(validIdsDeclaration!.getStart(pageFile)).toBeLessThan(
      applySelectionCall!.getStart(pageFile),
    );

    const selectionState = applySelectionCall?.arguments[0];
    expect(selectionState && ts.isObjectLiteralExpression(selectionState)).toBe(true);
    if (!selectionState || !ts.isObjectLiteralExpression(selectionState)) return;

    const canonicalShape = selectionState.properties.find(ts.isSpreadAssignment);
    expect(
      canonicalShape
      && ts.isCallExpression(canonicalShape.expression)
      && calledIdentifier(canonicalShape.expression) === "selectionShapeForIds"
      && ts.isIdentifier(canonicalShape.expression.arguments[0])
      && canonicalShape.expression.arguments[0].text === "validIds",
    ).toBe(true);

    const activeGroupReset = selectionState.properties.find(
      (property): property is ts.PropertyAssignment =>
        ts.isPropertyAssignment(property)
        && ts.isIdentifier(property.name)
        && property.name.text === "activeGroupId",
    );
    expect(activeGroupReset && activeGroupReset.initializer.kind === ts.SyntaxKind.NullKeyword).toBe(
      true,
    );

    const callNames = calls.map(calledIdentifier);
    // 이미 골라져 있던 그림을 다시 누르면 선택이 바뀌지 않으므로, 작가가 골랐다는 것을 여기서 남긴다.
    expect(callNames).toContain("rememberStudioPickedElement");
    expect(callNames).not.toContain("setSelectedId");
    expect(callNames).not.toContain("setMarqueeIds");
  });
});
