/**
 * Offline search and relevance scoring helpers for `guided-help.ts`.
 */

import {
  normalizeStudioSearchText,
  tokenizeStudioSearchQuery,
} from "../workspace/search-text";
import { guidedHelpEnglishText } from "./guided-help-english";

import type { StudioGuidedHelpArticle } from "./guided-help";

export interface StudioGuidedHelpSearchResult {
  readonly article: StudioGuidedHelpArticle;
  readonly score: number;
  readonly matchedOn: "title" | "alias" | "content";
}

function articleSearchFields(article: StudioGuidedHelpArticle): readonly string[] {
  return [
    article.title,
    article.eyebrow,
    article.summary,
    article.outcome,
    article.commandId ?? "",
    ...article.aliases,
    ...guidedHelpEnglishText(article.id),
    ...article.steps.flatMap((step) => [step.title, step.body]),
    ...(article.checks ?? []),
    ...(article.tips ?? []),
    ...article.problems.flatMap((problem) => [problem.title, problem.cause, problem.fix]),
  ];
}

function scoreStudioGuidedHelpArticle(
  article: StudioGuidedHelpArticle,
  normalizedQuery: string,
  tokens: readonly string[],
): StudioGuidedHelpSearchResult | null {
  const normalizedTitle =
    [article.title, guidedHelpEnglishText(article.id)[0] ?? ""]
      .map(normalizeStudioSearchText)
      .find((title) => title.includes(normalizedQuery)) ??
    normalizeStudioSearchText(article.title);
  const normalizedAliases = article.aliases.map(normalizeStudioSearchText);
  const normalizedFields = articleSearchFields(article).map(normalizeStudioSearchText);

  if (!tokens.every((token) => normalizedFields.some((field) => field.includes(token)))) {
    return null;
  }

  let score = 0;
  let matchedOn: StudioGuidedHelpSearchResult["matchedOn"] = "content";
  if (normalizedTitle === normalizedQuery) {
    score += 160;
    matchedOn = "title";
  } else if (normalizedTitle.startsWith(normalizedQuery)) {
    score += 120;
    matchedOn = "title";
  } else if (normalizedTitle.includes(normalizedQuery)) {
    score += 90;
    matchedOn = "title";
  }

  const aliasExact = normalizedAliases.some((alias) => alias === normalizedQuery);
  const aliasPartial = normalizedAliases.some((alias) => alias.includes(normalizedQuery));
  if (aliasExact) {
    score += 135;
    if (matchedOn === "content") matchedOn = "alias";
  } else if (aliasPartial) {
    score += 80;
    if (matchedOn === "content") matchedOn = "alias";
  }

  for (const token of tokens) {
    if (normalizedTitle.includes(token)) score += 35;
    else if (normalizedAliases.some((alias) => alias.includes(token))) score += 28;
    else score += 10;
  }
  if (article.featured) score += 4;

  return { article, score, matchedOn };
}

export function searchStudioGuidedHelpArticles(
  articles: readonly StudioGuidedHelpArticle[],
  query: string,
  limit = 12,
): readonly StudioGuidedHelpSearchResult[] {
  const tokens = tokenizeStudioSearchQuery(query);
  if (tokens.length === 0) {
    return articles
      .filter((article) => article.featured)
      .slice(0, limit)
      .map((article) => ({ article, score: 0, matchedOn: "content" as const }));
  }
  const normalizedQuery = normalizeStudioSearchText(query);
  return articles
    .map((article) => scoreStudioGuidedHelpArticle(article, normalizedQuery, tokens))
    .filter((result): result is StudioGuidedHelpSearchResult => result !== null)
    .sort((left, right) => right.score - left.score || left.article.title.localeCompare(right.article.title, "ko"))
    .slice(0, Math.max(1, limit));
}
