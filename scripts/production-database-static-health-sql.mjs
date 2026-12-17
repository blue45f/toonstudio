import { readFileSync } from "node:fs";

const COMMENT_VISIBILITY_SOURCE = new URL(
  "../apps/api/src/modules/health/health-comment-visibility.ts",
  import.meta.url,
);

// The migration workflow runs plain Node. Share the runtime predicate without
// requiring that runner to import TypeScript or evaluate string interpolation.
export function loadCommentVisibilityReadySql() {
  const source = readFileSync(COMMENT_VISIBILITY_SOURCE, "utf8");
  const predicate = /^export const COMMENT_VISIBILITY_READY_SQL = `([^\x60]+)`;/mu.exec(source)?.[1];
  if (!predicate || predicate.includes("${") || predicate.includes("\\")) {
    throw new Error("Unable to read the static team-comment visibility readiness predicate");
  }
  return predicate;
}
