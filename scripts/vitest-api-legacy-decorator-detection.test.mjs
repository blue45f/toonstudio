import assert from "node:assert/strict";
import { hasApiLegacyDecorators } from "./lib/vitest-api-legacy-decorator-detection.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("legacy decorators include bare, qualified, lowercase, member and parameter forms", () => {
  for (const code of [
    "@Injectable() class Service {}",
    "@sealed class Service {}",
    "@nest.Injectable() class Service {}",
    "@lowercase() class Service {}",
    "class Service { @factory value = 1; }",
    "class Service { constructor(@Inject('x') value: unknown) {} }",
    "@Injectable /* comment */ () class Service {}",
  ]) {
    assert.equal(hasApiLegacyDecorators(code), true, code);
  }
});

test("legacy transform skips no @, imports, comments, strings and template text", () => {
  for (const code of [
    "export const value = 1;",
    "import { Injectable } from '@nestjs/common';",
    "// @Injectable()\nexport const value = 1;",
    "/* @sealed */ export const value = 1;",
    "const text = '@Injectable()';",
    "const text = `mail@example.test @Injectable()`;",
  ]) {
    assert.equal(hasApiLegacyDecorators(code), false, code);
  }
});

test("malformed decorator candidate stays on the conservative transform path", () => {
  assert.equal(hasApiLegacyDecorators("@ class Service {}"), true);
});
