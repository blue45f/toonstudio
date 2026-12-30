import { useState, type ReactNode } from "react";

/** 선택용 원화만 담당한다. 조형 결과와 VRM 썸네일은 현재 편집값으로 따로 그린다. */
export function CharacterStylePortrait({ id, label = "", children }: {
  readonly id: string;
  readonly label?: string;
  readonly children: ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  if (failed === id || !/^[a-z]+(?:-[a-z]+)*$/.test(id)) return <>{children}</>;
  return (
    <img data-style-portrait={id} src={`/brand/ink-tide/characters/${id}.webp`}
      alt={label} width={288} height={288} draggable={false} loading="lazy" decoding="async"
      className="block size-full object-cover object-[50%_34%]" onError={() => setFailed(id)} />
  );
}
