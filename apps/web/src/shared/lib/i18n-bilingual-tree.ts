/** Structured copy trees are used in route-owned visuals, not by the first app shell. */
import {
  defineBilingualAutoText,
  getCurrentUiLocale,
  resolveUiLocale,
  translateBilingualValueForLocale,
  type TranslationResolver,
} from "./i18n-bilingual-copy";

type StringTree = string | readonly StringTree[] | { readonly [key: string]: StringTree };

type _TranslatedStringTree<T extends StringTree> =
  T extends string ? string
    : T extends readonly (infer U extends StringTree)[] ? readonly _TranslatedStringTree<U>[]
      : T extends { readonly [key: string]: StringTree }
        ? { readonly [K in keyof T]: T[K] extends StringTree ? _TranslatedStringTree<T[K]> : never }
        : never;

function translateParallelNode(
  t: TranslationResolver,
  scope: string,
  ko: StringTree,
  en: StringTree,
  path: readonly string[],
): StringTree {
  if (typeof ko === "string" && typeof en === "string") {
    // Identical branches are locale-invariant tokens (URLs, ids, numbers, brand terms, etc.).
    // Preserve them verbatim instead of registering them as machine-translation sources.
    if (ko === en) return ko;
    const keyScope = path.length > 0 ? `${scope}.${path.join(".")}` : scope;
    return t(defineBilingualAutoText(keyScope, ko, en));
  }

  if (Array.isArray(ko) && Array.isArray(en)) {
    if (ko.length !== en.length) throw new Error(`Mismatched bilingual arrays at ${scope}.${path.join(".")}`);
    return ko.map((entry, index) =>
      translateParallelNode(t, scope, entry, en[index] as StringTree, [...path, String(index)]),
    );
  }

  if (
    typeof ko === "object" && ko !== null && !Array.isArray(ko)
    && typeof en === "object" && en !== null && !Array.isArray(en)
  ) {
    const koRecord = ko as Readonly<Record<string, StringTree>>;
    const enRecord = en as Readonly<Record<string, StringTree>>;
    const keys = Object.keys(koRecord);
    if (keys.length !== Object.keys(enRecord).length || keys.some((key) => !(key in enRecord))) {
      throw new Error(`Mismatched bilingual objects at ${scope}.${path.join(".")}`);
    }
    return Object.fromEntries(
      keys.map((key) => [
        key,
        translateParallelNode(t, scope, koRecord[key] as StringTree, enRecord[key] as StringTree, [...path, key]),
      ]),
    ) as { readonly [key: string]: StringTree };
  }

  throw new Error(`Mismatched bilingual copy at ${scope}.${path.join(".")}`);
}

/**
 * Localizes a legacy `COPY = { ko: {...}, en: {...} }` tree without rewriting its authored data.
 * Every string leaf is registered as an i18n source and resolved through the active global locale.
 */
export function translateParallelBilingualCopy<const TKo extends StringTree, const TEn extends StringTree>(
  t: TranslationResolver,
  scope: string,
  branches: Readonly<{ readonly ko: TKo; readonly en: TEn }>,
): TKo {
  return translateParallelNode(t, scope, branches.ko, branches.en, []) as TKo;
}

/**
 * Compatibility bridge for legacy records addressed as `copy[locale]`. Existing authored values
 * for the exact current locale win; otherwise `{ko,en}` branches are resolved through i18n.
 */
export function translateLocaleBranchForLocale<T>(
  locale: string,
  scope: string,
  branches: Readonly<Record<string, T>>,
): T;
export function translateLocaleBranchForLocale<T>(
  locale: string,
  scope: string,
  branches: Readonly<Record<string, T>> | null | undefined,
): T | undefined;
export function translateLocaleBranchForLocale<T>(
  locale: string,
  scope: string,
  branches: Readonly<Record<string, T>> | null | undefined,
): T | undefined {
  if (!branches) return undefined;
  const normalized = resolveUiLocale(locale);
  const root = normalized.split("-")[0];
  const authored = branches[normalized] ?? branches[root];
  if (authored !== undefined && root !== "ko" && root !== "en") return authored;
  if (branches.ko !== undefined && branches.en !== undefined) {
    return translateBilingualValueForLocale(normalized, scope, branches.ko, branches.en);
  }
  return (authored ?? branches.en ?? branches.ko) as T;
}

export function translateCurrentLocaleBranch<T>(
  scope: string,
  branches: Readonly<Record<string, T>>,
): T;
export function translateCurrentLocaleBranch<T>(
  scope: string,
  branches: Readonly<Record<string, T>> | null | undefined,
): T | undefined;
export function translateCurrentLocaleBranch<T>(
  scope: string,
  branches: Readonly<Record<string, T>> | null | undefined,
): T | undefined {
  return translateLocaleBranchForLocale(getCurrentUiLocale(), scope, branches);
}
