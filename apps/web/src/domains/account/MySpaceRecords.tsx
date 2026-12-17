import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 점 하나가 기록 하나. 이보다 많으면 막대로 바꿔 가장 많은 기록에 맞춰 채운다. */
export const MY_SPACE_DOT_LIMIT = 12;

export interface MySpaceRecord {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

function RecordMark({ count, max }: { readonly count: number; readonly max: number }) {
  if (count <= MY_SPACE_DOT_LIMIT) {
    return (
      <span className="my-record__dots" aria-hidden="true">
        {Array.from({ length: MY_SPACE_DOT_LIMIT }, (_, index) => (
          <i key={index} data-on={index < count} />
        ))}
      </span>
    );
  }
  return (
    <span className="my-record__bar" aria-hidden="true">
      <i style={{ inlineSize: `${Math.max(8, Math.round((count / Math.max(max, 1)) * 100))}%` }} />
    </span>
  );
}

/** 내 기록: 이름표 한 마디, 숫자 하나, 점이나 막대 하나. 설명 문장은 두지 않는다. */
export function MySpaceRecords({ records, hydrated }: { readonly records: readonly MySpaceRecord[]; readonly hydrated: boolean }) {
  const bt = useBilingual("MySpaceHubPage");
  const max = Math.max(...records.map((record) => record.count), 1);
  return (
    <section className="my-records" aria-label={bt("내 기록", "My records")} data-testid="my-space-records" aria-busy={!hydrated}>
      {records.map((record) => (
        <div key={record.id} className="my-record" data-testid={`my-space-record-${record.id}`} data-count={record.count}>
          <span className="my-record__label">{record.label}</span>
          <strong className="my-record__count">{hydrated ? record.count : "–"}</strong>
          <RecordMark count={hydrated ? record.count : 0} max={max} />
        </div>
      ))}
    </section>
  );
}
