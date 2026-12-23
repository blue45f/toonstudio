import { ArrowDown, ArrowUp } from "lucide-react";
import { useId } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { SERVER_PROVIDER_LABELS } from "./unified-ai-provider-labels";
import {
  CAPABILITY_LABELS,
  INPUT,
  ROUTING_MODES,
  capabilityList,
  orderedConnections,
  pickCopy,
  poolProviderOrder,
} from "./UnifiedAiSettingsShared";
import type { PoolState } from "./UnifiedAiSettingsShared";
import { setUserAiConfiguration } from "./user-ai-store";
import {
  USER_AI_CAPABILITIES,
  userAiConnectionApiKeys,
  userAiConnectionModels,
  userAiRoutingSettings,
} from "./user-ai-types";
import type {
  UserAiCapability,
  UserAiConfiguration,
  UserAiConnection,
  UserAiServerProviderId,
} from "./user-ai-types";

export interface AiOrderSectionProps {
  readonly configuration: UserAiConfiguration;
  readonly pool: PoolState;
  readonly connections: readonly UserAiConnection[];
  readonly readyConnections: readonly UserAiConnection[];
}

/** 어떤 AI를 먼저 쓸지. 방식 하나를 고르면 그 방식에 필요한 것만 아래에 나온다. */
export function AiOrderSection({ configuration, pool, connections, readyConnections }: AiOrderSectionProps) {
  const t = useBilingual("UnifiedAiSettings");
  const routing = userAiRoutingSettings(configuration);
  const updateRouting = (patch: Partial<typeof routing>) => {
    setUserAiConfiguration({ ...configuration, routing: { ...routing, ...patch } });
  };

  const moveServerProvider = (id: UserAiServerProviderId, direction: -1 | 1) => {
    const order = [...routing.serverProviderOrder];
    const index = order.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    updateRouting({ serverProviderOrder: order });
  };

  const moveConnection = (id: string, direction: -1 | 1) => {
    const order = orderedConnections(configuration);
    const index = order.findIndex((connection) => connection.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    const priorities = new Map(order.map((connection, position) => [connection.id, (position + 1) * 10]));
    setUserAiConfiguration({
      ...configuration,
      connections: configuration.connections.map((connection) => ({
        ...connection,
        priority: priorities.get(connection.id) ?? connection.priority ?? 100,
      })),
    });
  };

  const myKeysFirst = Boolean(readyConnections.length && (readyConnections[0]?.priority ?? 100) < routing.managedPoolPriority);

  return (
    <div className="space-y-8">
      <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label={t("AI 사용 방식", "How AI is used")}>
        {ROUTING_MODES.map((mode) => (
          <SimpleChoice
            key={mode.id}
            name="ai-routing-mode"
            checked={routing.mode === mode.id}
            title={pickCopy(t, mode.title)}
            badge={mode.recommended ? t("추천", "Recommended") : undefined}
            description={pickCopy(t, mode.description)}
            onChange={() => updateRouting({ mode: mode.id })}
          />
        ))}
      </div>

      {routing.mode === "automatic" && (
        <section aria-labelledby="automatic-order-title">
          <h3 id="automatic-order-title" className="text-lg font-bold">{t("지금 순서", "Current order")}</h3>
          <div className="mt-3 grid gap-6 lg:grid-cols-2">
            <OrderSummary title={t("1. 내 키", "1. My keys")} items={connections.filter((item) => item.enabled !== false).map((item) => item.label)} empty={t("등록한 키가 없어 건너뛰어요", "No keys added, so this is skipped")} />
            <OrderSummary title="2. ToonStudio AI" items={poolProviderOrder(pool, routing.serverProviderOrder)} empty={t("ToonStudio AI가 아직 준비되지 않았어요", "ToonStudio AI is not ready yet")} />
          </div>
          <p className="mt-4 text-sm leading-6 text-fg-2">
            {t("연결이 끊기거나 늦어지면 다른 AI로 다시 보내지 않아요. 같은 그림이 두 번 만들어지거나 돈이 두 번 나가지 않게요.", "If a request drops or runs late, it is not sent to another AI. That way nothing is made or charged twice.")}
          </p>
        </section>
      )}

      {routing.mode === "priority" && (
        <>
          <section className="space-y-3" aria-labelledby="priority-group-title">
            <h3 id="priority-group-title" className="text-lg font-bold">{t("무엇을 먼저 쓸까요?", "What goes first?")}</h3>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("AI 그룹 사용 순서", "AI group order")}>
              <SimpleChoice
                name="priority-group"
                checked={!myKeysFirst}
                title={t("ToonStudio AI 먼저", "ToonStudio AI first")}
                description={t("키 없이 쓰는 AI를 먼저 쓰고, 내 키는 다음에 써요.", "Uses the AI that needs no key first, then your keys.")}
                onChange={() => updateRouting({ managedPoolPriority: 1 })}
              />
              <SimpleChoice
                name="priority-group"
                checked={myKeysFirst}
                title={t("내 키 먼저", "My keys first")}
                description={t("내 키를 먼저 쓰고, 막히면 ToonStudio AI로 넘어가요.", "Uses your keys first, then ToonStudio AI if they are blocked.")}
                onChange={() => updateRouting({ managedPoolPriority: 999 })}
                disabled={!readyConnections.length}
              />
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="personal-provider-order-title">
            <h3 id="personal-provider-order-title" className="text-lg font-bold">{t("내 키 순서", "My key order")}</h3>
            {connections.length ? (
              <OrderList>
                {connections.map((connection, index) => (
                  <OrderRow
                    key={connection.id}
                    index={index}
                    label={connection.label}
                    detail={capabilityList(connection).map((item) => pickCopy(t, CAPABILITY_LABELS[item])).join(" · ")}
                    first={index === 0}
                    last={index === connections.length - 1}
                    onUp={() => moveConnection(connection.id, -1)}
                    onDown={() => moveConnection(connection.id, 1)}
                  />
                ))}
              </OrderList>
            ) : <p className="text-sm text-fg-2">{t("등록한 내 키가 없어요.", "No keys added yet.")}</p>}
          </section>

          <section className="space-y-3" aria-labelledby="free-provider-order-title">
            <h3 id="free-provider-order-title" className="text-lg font-bold">{t("ToonStudio AI 순서", "ToonStudio AI order")}</h3>
            <OrderList>
              {routing.serverProviderOrder.map((id, index) => {
                const status = pool.mode === "ready" ? pool.status.providers.find((item) => item.id === id) : undefined;
                return (
                  <OrderRow
                    key={id}
                    index={index}
                    label={status?.label ?? SERVER_PROVIDER_LABELS[id]}
                    detail={status && !status.configured ? t("현재 사용 준비 안 됨", "Not ready now") : undefined}
                    first={index === 0}
                    last={index === routing.serverProviderOrder.length - 1}
                    onUp={() => moveServerProvider(id, -1)}
                    onDown={() => moveServerProvider(id, 1)}
                  />
                );
              })}
            </OrderList>
          </section>
        </>
      )}

      {routing.mode === "manual" && <ManualRouteSettings configuration={configuration} />}
    </div>
  );
}

export function SimpleChoice({
  name,
  checked,
  title,
  description,
  badge,
  ariaLabel,
  onChange,
  disabled = false,
}: {
  readonly name: string;
  readonly checked: boolean;
  readonly title: string;
  readonly description: string;
  readonly badge?: string;
  readonly ariaLabel?: string;
  readonly onChange: () => void;
  readonly disabled?: boolean;
}) {
  const noteId = useId();
  return (
    <label className={`flex min-h-20 items-start gap-3 rounded-xl border-2 p-4 transition-colors ${checked ? "border-accent bg-accent/5" : "border-line"} ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-line-strong"}`}>
      <input type="radio" name={name} aria-label={ariaLabel ?? title} aria-describedby={noteId} checked={checked} disabled={disabled} onChange={onChange} className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]" />
      <span className="min-w-0">
        <strong className="flex flex-wrap items-center gap-2 text-base">
          {title}
          {badge ? <span className="text-sm font-bold text-accent">{badge}</span> : null}
        </strong>
        <span id={noteId} className="mt-0.5 block text-sm leading-6 text-fg-2 [word-break:keep-all]">{description}</span>
      </span>
    </label>
  );
}

function OrderList({ children }: { readonly children: React.ReactNode }) {
  return <ol className="divide-y divide-line border-y border-line">{children}</ol>;
}

function OrderSummary({
  title,
  items,
  empty,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly empty: string;
}) {
  return (
    <div>
      <h4 className="text-base font-bold">{title}</h4>
      {items.length ? (
        <ol className="mt-2 divide-y divide-line border-y border-line">
          {items.map((item, index) => (
            <li key={`${item}-${index}`} className="flex min-h-11 items-center gap-3 text-sm text-fg-2">
              <span className="w-5 shrink-0 text-right font-bold tabular-nums text-fg-3">{index + 1}</span>
              <span className="truncate">{item}</span>
            </li>
          ))}
        </ol>
      ) : <p className="mt-2 text-sm text-fg-2">{empty}</p>}
    </div>
  );
}

function OrderRow({
  index,
  label,
  detail,
  first,
  last,
  onUp,
  onDown,
}: {
  readonly index: number;
  readonly label: string;
  readonly detail?: string;
  readonly first: boolean;
  readonly last: boolean;
  readonly onUp: () => void;
  readonly onDown: () => void;
}) {
  const t = useBilingual("UnifiedAiSettings");
  const button = "grid size-11 place-items-center rounded-lg text-fg-2 hover:bg-raised disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
  return (
    <li className="flex min-h-16 items-center gap-3 py-2">
      <span className="w-5 shrink-0 text-right text-base font-bold tabular-nums text-fg-3">{index + 1}</span>
      <span className="min-w-0 flex-1"><strong className="block truncate text-base">{label}</strong>{detail && <span className="block truncate text-sm text-fg-2">{detail}</span>}</span>
      <span className="flex shrink-0 gap-1">
        <button type="button" className={button} disabled={first} onClick={onUp} aria-label={formatI18nTemplate(t("{name} 위로", "Move {name} up"), { name: label })}><ArrowUp size={18} aria-hidden /></button>
        <button type="button" className={button} disabled={last} onClick={onDown} aria-label={formatI18nTemplate(t("{name} 아래로", "Move {name} down"), { name: label })}><ArrowDown size={18} aria-hidden /></button>
      </span>
    </li>
  );
}

function ManualRouteSettings({ configuration }: { readonly configuration: UserAiConfiguration }) {
  const t = useBilingual("UnifiedAiSettings");
  return (
    <section className="space-y-6" aria-labelledby="manual-route-title">
      <div>
        <h3 id="manual-route-title" className="text-lg font-bold">{t("기능마다 쓸 AI", "AI for each feature")}</h3>
        <p className="mt-1 text-sm leading-6 text-fg-2">
          {t("고른 것만 써요. 안 되더라도 다른 AI로 바꾸지 않아요.", "Only your choice is used. Nothing else is tried if it fails.")}
        </p>
      </div>
      {USER_AI_CAPABILITIES.map((capability) => (
        <ManualCapabilityRoute key={capability} capability={capability} configuration={configuration} />
      ))}
    </section>
  );
}

function ManualCapabilityRoute({
  capability,
  configuration,
}: {
  readonly capability: UserAiCapability;
  readonly configuration: UserAiConfiguration;
}) {
  const t = useBilingual("UnifiedAiSettings");
  const connectionId = configuration.routeAssignments?.[capability]?.connectionId
    ?? configuration.assignments[capability]
    ?? "";
  const connection = configuration.connections.find((item) => item.id === connectionId);
  const keys = connection ? userAiConnectionApiKeys(connection) : [];
  const models = connection ? userAiConnectionModels(connection, capability) : [];
  const assignment = configuration.routeAssignments?.[capability];
  const candidates = configuration.connections.filter((item) =>
    item.enabled !== false && userAiConnectionModels(item, capability).length > 0,
  );

  const setAssignment = (value: { connectionId: string; apiKeyId: string | null; modelId: string | null } | null) => {
    setUserAiConfiguration({
      ...configuration,
      assignments: { ...configuration.assignments, [capability]: value?.connectionId ?? null },
      routeAssignments: {
        text: configuration.routeAssignments?.text ?? null,
        image: configuration.routeAssignments?.image ?? null,
        inference: configuration.routeAssignments?.inference ?? null,
        "three-d": configuration.routeAssignments?.["three-d"] ?? null,
        [capability]: value,
      },
    });
  };

  return (
    <fieldset className="border-0 border-t border-line p-0 pt-4">
      <legend className="float-left w-full text-base font-bold">{pickCopy(t, CAPABILITY_LABELS[capability])}</legend>
      <div className="clear-both grid gap-3 pt-2 lg:grid-cols-3">
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">{t("AI 서비스", "AI service")}</span>
          <select className={INPUT} value={connectionId} onChange={(event) => {
            const next = configuration.connections.find((item) => item.id === event.target.value);
            const nextKey = next ? userAiConnectionApiKeys(next)[0] : undefined;
            const nextModel = next ? userAiConnectionModels(next, capability)[0] : undefined;
            setAssignment(next && nextKey && nextModel ? { connectionId: next.id, apiKeyId: nextKey.id, modelId: nextModel.id } : null);
          }}>
            <option value="">{t("사용하지 않음", "Not used")}</option>
            {candidates.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">{t("키", "Key")}</span>
          <select className={INPUT} disabled={!connection} value={assignment?.apiKeyId ?? keys[0]?.id ?? ""} onChange={(event) => connection && setAssignment({ connectionId: connection.id, apiKeyId: event.target.value || null, modelId: assignment?.modelId ?? models[0]?.id ?? null })}>
            {keys.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">{t("모델", "Model")}</span>
          <select className={INPUT} disabled={!connection} value={assignment?.modelId ?? models[0]?.id ?? ""} onChange={(event) => connection && setAssignment({ connectionId: connection.id, apiKeyId: assignment?.apiKeyId ?? keys[0]?.id ?? null, modelId: event.target.value || null })}>
            {models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
  );
}
