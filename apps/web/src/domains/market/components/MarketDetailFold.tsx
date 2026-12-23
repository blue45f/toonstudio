import { ChevronDown, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./market-detail-fold.css";

export interface MarketDetailFoldProps {
  readonly title: string;
  readonly icon: LucideIcon;
  /** 닫혀 있어도 보이는 짧은 값(개수·버전·이름). */
  readonly value?: ReactNode;
  readonly defaultOpen?: boolean;
  readonly id?: string;
  readonly children: ReactNode;
}

/** 한 줄로 접힌 정보. 상자 없이 줄만 있고, 누르면 그 자리에서 펴진다. */
export function MarketDetailFold({ title, icon: Icon, value, defaultOpen = false, id, children }: MarketDetailFoldProps) {
  const [open, setOpen] = useState(defaultOpen);
  const prevDefaultOpenRef = useRef(defaultOpen);

  useEffect(() => {
    if (prevDefaultOpenRef.current !== defaultOpen) {
      prevDefaultOpenRef.current = defaultOpen;
      setOpen(defaultOpen);
    }
  }, [defaultOpen]);

  return (
    <details
      id={id}
      className="market-fold"
      open={open}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary>
        <Icon size={20} aria-hidden="true" />
        <strong>{title}</strong>
        {value != null ? <span className="market-fold__value">{value}</span> : null}
        <ChevronDown size={18} className="market-fold__chevron" aria-hidden="true" />
      </summary>
      <div className="market-fold__body">{children}</div>
    </details>
  );
}
