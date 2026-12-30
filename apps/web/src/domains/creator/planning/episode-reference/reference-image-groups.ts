export type PageGrouping = "together" | "separate" | "numbered";

export interface ImageGroup<T extends { readonly name: string } = File> {
  readonly title: string;
  readonly files: readonly T[];
  readonly incomplete?: boolean;
}

export type ImageGroups<T extends { readonly name: string }> =
  | { readonly groups: readonly ImageGroup<T>[]; readonly numbers?: readonly number[] }
  | { readonly error: "name" | "work" | "duplicate" | "unnumbered"; readonly file: string };

const order = new Intl.Collator("ko", { numeric: true });
const filename = /^(?:(.+?)[ ._-]+)?(?:(?:제\s*)?(\d{1,4})\s*화|ep(?:isode)?[ ._-]*(\d{1,4}))(?:[ ._-]+(?:p(?:age)?[ ._-]*)?(\d{1,4})(?:\s*(?:쪽|장|p))?)?\.(?:png|jpe?g|webp)$/iu;

function parsePage(raw: string) {
  const name = raw.normalize("NFC").trim();
  const match = filename.exec(name);
  if (!match) return;
  const work = (match[1] ?? "").trim().toLowerCase();
  if (/(?:^|[ ._-])(?:제?\s*\d+\s*화|ep(?:isode)?[ ._-]*\d+)(?:$|[ ._-])/iu.test(work)) return;
  const episode = Number(match[2] ?? match[3]);
  const page = Number(match[4] ?? 0);
  if (!episode || (match[4] && !page)) return;
  return { work, episode, page };
}

/** 이름이 모호할 때는 섞어 읽지 않는다. 누락된 쪽은 복원하거나 분량에 더하지 않고 표시만 한다. */
export function groupImageFiles<T extends { readonly name: string }>(
  files: readonly T[], mode: PageGrouping, ko: boolean,
): ImageGroups<T> {
  if (!files.length) return { groups: [] };
  if (mode !== "numbered") {
    const sorted = [...files].sort((a, b) => order.compare(a.name, b.name));
    return { groups: mode === "together"
      ? [{ title: ko ? "한 화로 묶은 원고" : "Pages from one episode", files: sorted }]
      : sorted.map(file => ({ title: file.name, files: [file] })) };
  }
  let work: string | undefined;
  const episodes = new Map<number, Map<number, T>>();
  for (const file of files) {
    const item = parsePage(file.name);
    if (!item) return { error: "name", file: file.name };
    if (work !== undefined && work !== item.work) return { error: "work", file: file.name };
    work = item.work;
    const pages = episodes.get(item.episode) ?? new Map<number, T>();
    if (pages.size && (!item.page || pages.has(0))) return { error: "unnumbered", file: file.name };
    if (pages.has(item.page)) return { error: "duplicate", file: file.name };
    pages.set(item.page, file);
    episodes.set(item.episode, pages);
  }

  const ordered = [...episodes.entries()].sort(([a], [b]) => a - b);
  return {
    numbers: ordered.map(([number]) => number),
    groups: ordered.map(([number, pages]) => {
      const sequence = [...pages.entries()].sort(([a], [b]) => a - b);
      return {
        title: ko ? `${number}화` : `Ep. ${number}`,
        files: sequence.map(([, file]) => file),
        incomplete: sequence.some(([page], i) => page !== 0 && page !== i + 1),
      };
    }),
  };
}
