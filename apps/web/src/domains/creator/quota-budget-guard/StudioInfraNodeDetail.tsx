import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { RefObject } from "react";

import type { InfraMapNode } from "./studio-infra-map";
import { BILLING_BADGE_LABELS_KO } from "./studio-infra-architecture-diagrams";
import type { InfraSvgNode } from "./studio-infra-architecture-diagrams";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 고른 칸의 규칙 전부. 패널의 접기 안과 상세 도면 아래에서 같은 내용을 쓴다. */
export function StudioInfraNodeFacts({ node }: { readonly node: InfraSvgNode }) {
  const { inspector } = node;
  const facts = [
    ["트래픽 오프로드", inspector.trafficOffloadKo],
    ["응답 지연 목표", inspector.latencyTargetKo],
    ["과금 하드 차단 규칙", inspector.quotaHardStopKo],
    ["데이터 일관성 & 폴백", `${inspector.consistencyRuleKo} — ${inspector.fallbackPathKo}`],
  ] as const;
  return (
    <div className="grid min-w-0 gap-3 text-sm leading-6 text-fg-2">
      <div className="grid gap-1.5">
        <h3 className="m-0 text-base font-bold text-fg">{node.labelKo} · {inspector.roleTitleKo}</h3>
        <span className="infra-badge" data-kind={node.badgeKind}>{BILLING_BADGE_LABELS_KO[node.badgeKind]}</span>
      </div>
      <dl className="m-0 grid gap-2.5">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt className="text-xs font-bold text-fg-3">{term}</dt>
            <dd className="m-0 text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="m-0 grid gap-1.5 pl-4">
        {inspector.notesKo.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </div>
  );
}

interface NodeCardProps {
  readonly item: InfraMapNode;
  readonly node: InfraSvgNode;
}

function NodeMore({ node }: { readonly node: InfraSvgNode }) {
  const bt = useBilingual("StudioInfraNodeDetail");
  return (
    <SiteDisclosure key={node.id} title={bt("자세히", "Details")}>
      <StudioInfraNodeFacts node={node} />
    </SiteDisclosure>
  );
}

/** 넓은 화면: 구성도 옆에 이름과 한 줄. */
export function StudioInfraNodePanel({ item, node }: NodeCardProps) {
  const bt = useBilingual("StudioInfraNodeDetail");
  const Icon = item.icon;
  return (
    <aside aria-label={bt("고른 칸", "Selected part")} data-testid="infra-node-inspector" className="infra-node">
      <div aria-live="polite" aria-atomic="true" className="infra-node__say">
        <span className="infra-node__icon" data-kind={node.badgeKind}><Icon size={28} aria-hidden="true" /></span>
        <h2 className="m-0 text-xl font-bold text-fg">{bt(item.name.ko, item.name.en)}</h2>
        <p className="m-0 text-base leading-7 text-fg-2">{bt(item.line.ko, item.line.en)}</p>
      </div>
      <NodeMore node={node} />
    </aside>
  );
}

interface NodeSheetProps extends NodeCardProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly returnTo: RefObject<HTMLButtonElement | null>;
}

/** 폰: 같은 내용이 아래에서 올라온다. */
export function StudioInfraNodeSheet({ item, node, open, onClose, returnTo }: NodeSheetProps) {
  const bt = useBilingual("StudioInfraNodeDetail");
  const Icon = item.icon;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="infra-sheet__scrim" />
        <Dialog.Content
          className="infra-sheet"
          data-testid="infra-node-inspector"
          onCloseAutoFocus={(event) => { event.preventDefault(); returnTo.current?.focus(); }}
        >
          <div className="flex items-center gap-3">
            <span className="infra-node__icon" data-kind={node.badgeKind}><Icon size={28} aria-hidden="true" /></span>
            <Dialog.Title className="m-0 flex-1 text-xl font-bold text-fg">{bt(item.name.ko, item.name.en)}</Dialog.Title>
            <Dialog.Close className="infra-sheet__close" aria-label={bt("닫기", "Close")}><X size={20} aria-hidden="true" /></Dialog.Close>
          </div>
          <Dialog.Description className="m-0 text-base leading-7 text-fg-2">{bt(item.line.ko, item.line.en)}</Dialog.Description>
          <NodeMore node={node} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
