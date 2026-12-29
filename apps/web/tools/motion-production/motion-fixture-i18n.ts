import { formatJosaTemplate } from "@/shared/lib/resolve-josa";

const translate = (ko: string, _en: string) => ko;
export const useBilingual = (_namespace: string) => translate;
export const translateBilingualPair = (_namespace: string, ko: string, _en: string) => ko;
export function formatI18nTemplate(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return formatJosaTemplate(template, /\{([\p{L}\p{N}_.-]+)\}/gu, (name) =>
    Object.hasOwn(values, name) ? values[name] : undefined,
  );
}
