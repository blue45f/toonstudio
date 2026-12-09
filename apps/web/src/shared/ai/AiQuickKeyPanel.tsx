/**
 * AI 설정의 첫 화면 — "키 붙여넣기 한 번"으로 끝나는 등록과, 지금 AI가 어떤 순서로 도는지의 요약.
 *
 * - 키가 없어도 모든 AI 기능은 ToonStudio AI(운영 고성능 → 무료 순)로 바로 동작한다. 키 등록은 선택이다.
 * - 키를 붙여 넣으면 형식으로 서비스를 알아보고(모호하면 고르게 한다), 등록 직전에 공급자의 모델 목록으로
 *   키를 확인한 뒤 공식 주소·기본 모델로 연결을 만든다. 여러 키를 한 번에 붙여 넣어도 되고, 같은 서비스의 키는
 *   한 연결의 키 목록에 쌓여 한도·인증 오류 때 차례로 넘겨 쓴다.
 * - 붙여 넣은 키는 입력란에 남기지 않는다(가린 표기로만 보여 주고, 등록 후 메모리에서 지운다).
 * - 유료 서비스 키는 비용 청구를 확인해야 등록되고, 확인하면 자동 경로에서도 그 키를 먼저 쓴다.
 */
import { CheckCircle2, CircleAlert, ExternalLink, KeyRound, Plus, Compass, Trash2, X } from "lucide-react";
import { useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";

import { useT } from "@/shared/lib/i18n";

import "./ai-status-i18n";
import { openRouterConnectionPrivacyIssue } from "./ai-data-transfer-policy";
import {
  AI_KEY_PROVIDER_PICK_ORDER,
  AI_KEY_PROVIDERS,
  detectAiKeyProvider,
  maskAiKey,
  splitPastedAiKeys,
  type AiKeyProviderId,
} from "./ai-key-detect";
import {
  addQuickKey,
  chooseQuickKeyModel,
  isQuickKeyProvider,
  isQuickKeyRegistered,
  QUICK_KEY_PRESETS,
  quickKeyProviderOf,
  removeQuickKey,
  type QuickKeyProviderId,
} from "./ai-quick-key";
import { probeUserAiConnection } from "./user-ai-connection-probe";
import {
  getUserAiSnapshot,
  setUserAiConfiguration,
  useUserAi,
  userAiPersonalFirstConnectionsForCapability,
  userAiTextKeyOrder,
} from "./user-ai-store";
import {
  EMPTY_AI_CONNECTION,
  userAiConnectionApiKeys,
  userAiConnectionModels,
  type UserAiConfiguration,
  type UserAiConnection,
  type UserAiResolvedConnection,
} from "./user-ai-types";

import type { FreeAiPoolStatus } from "./free-ai-pool-status";

const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 font-mono text-sm text-fg outline-none transition-colors placeholder:font-sans placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY_BUTTON = `${BUTTON} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const ICON_BUTTON = "inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

interface PendingKey {
  readonly id: number;
  readonly key: string;
  readonly candidates: readonly AiKeyProviderId[];
  readonly provider: AiKeyProviderId | null;
  readonly openRouterFreeBillingConfirmed?: boolean;
}

interface RegisterOutcome {
  readonly id: number;
  readonly tone: "ok" | "warn" | "error";
  readonly text: string;
}

export interface AiQuickKeyPanelProps {
  /** 서버 상태(ToonStudio AI 준비 여부·고성능 경로 한도). 불러오는 중이거나 확인하지 못했으면 null. */
  readonly poolStatus: FreeAiPoolStatus | null;
  /** 서버 상태를 확인하지 못했다(네트워크·서버 오류). "확인하는 중"을 계속 보여 주지 않기 위해 따로 받는다. */
  readonly poolCheckFailed?: boolean;
  /** 직접 주소·모델을 넣는 기존 연결 마법사를 연다(키 형식이 목록에 없는 서비스용). */
  readonly onOpenAdvancedWizard: () => void;
}

function providerName(id: AiKeyProviderId): string {
  return AI_KEY_PROVIDERS[id].name;
}

/** 비용 배지. "확인 필요"는 비용 정책을 다시 정해야 하는 연결이라 자동으로 쓰지 않는다. */
function costBadge(kind: "paid" | "free" | "unverified") {
  const tone = kind === "paid"
    ? "border-warn/35 bg-warn/10 text-warn"
    : kind === "free"
      ? "border-good/35 bg-good/10 text-good"
      : "border-line bg-panel text-fg-3";
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${tone}`}>
      {kind === "paid" ? "유료" : kind === "free" ? "무료" : "확인 필요"}
    </span>
  );
}

function connectionCostKind(connection: UserAiConnection): "paid" | "free" | "unverified" {
  if (connection.costPolicy === "user-funded-byok") return "paid";
  if (connection.costPolicy === "openrouter-free" && !allKeysOf(connection).some((key) => key.openRouterFreeBillingConfirmed)) return "unverified";
  return connection.costPolicy === "unverified" ? "unverified" : "free";
}

/** 모델 목록이 공개라 목록 응답으로 키를 확인할 수 없는 서비스. */
const PUBLIC_MODEL_LIST_PROVIDERS: ReadonlySet<QuickKeyProviderId> = new Set(["openrouter", "huggingface"]);

/** 라우터 안이면 페이지를 새로 고치지 않고 옮긴다(메모리에만 둔 키가 사라지지 않게). 라우터 밖(시험 등)에서는 일반 링크다. */
function SettingsLink({ to, className, children }: { readonly to: string; readonly className: string; readonly children: ReactNode }) {
  return useInRouterContext()
    ? <Link className={className} to={to}>{children}</Link>
    : <a className={className} href={to}>{children}</a>;
}

/**
 * 등록 직전 키 확인. 키가 거절되면(401·403, 키 없이 부르는 모델 목록에서 400) 등록하지 않는다. 브라우저에서 서비스에
 * 닿지 못하면 실제 사용 때도 닿지 못하므로 등록하지 않는다(그런 키가 "내 키 먼저" 맨 앞에 있으면 텍스트 AI가 모두 실패한다).
 * 서비스가 다른 오류로 답해 확인만 못 한 경우는 등록하되 알린다.
 */
async function verifyQuickKey(provider: QuickKeyProviderId, key: string): Promise<
  | { readonly status: "verified"; readonly model: string }
  | { readonly status: "unverified"; readonly model: string; readonly reason: string }
  | { readonly status: "rejected" }
  | { readonly status: "unreachable" }
> {
  const preset = QUICK_KEY_PRESETS[provider];
  const probe = await probeUserAiConnection(
    {
      ...structuredClone(EMPTY_AI_CONNECTION),
      id: "quick-probe",
      baseUrl: preset.baseUrl,
      apiKey: key,
      apiKeys: [{ id: "key-1", label: "키 1", apiKey: key, enabled: true, priority: 10 }],
    },
    undefined,
    { includeModelIds: true },
  );
  // Gemini·xAI 등은 잘못된 키에 400으로 답한다. 본문 없는 모델 목록 요청의 400은 키 문제로 본다.
  if (probe.status === "unauthorized" || (probe.status === "http_error" && probe.httpStatus === 400)) return { status: "rejected" };
  if (probe.status === "unreachable") return { status: "unreachable" };
  if (probe.status === "ok") {
    const model = chooseQuickKeyModel(provider, probe.modelIds ?? null);
    // 키 없이도 모델 목록을 주는 서비스는 목록이 와도 키가 맞다는 뜻이 아니다.
    if (PUBLIC_MODEL_LIST_PROVIDERS.has(provider)) {
      return { status: "unverified", model, reason: "이 서비스는 키 없이도 모델 목록을 보여 줘서 키를 미리 확인하지 못했어요" };
    }
    return { status: "verified", model };
  }
  const reason = probe.status === "http_error"
    ? `서비스가 HTTP ${probe.httpStatus}로 답했어요`
    : "서비스에서 키를 확인하지 못했어요";
  return { status: "unverified", model: preset.model, reason };
}

/** 경로 목록에서 서로 다른 키(연결+키) 수를 세는 식별자. 같은 키의 모델별 경로는 한 키로 센다. */
function routeKeyId(route: UserAiResolvedConnection): string {
  return `${route.id}\n${route.apiKeyProfileId}`;
}

function distinctKeys(routes: readonly UserAiResolvedConnection[]): Set<string> {
  return new Set(routes.map(routeKeyId));
}

/** 붙여 넣은 키를 비용 동의와 함께 등록하면 설정이 어떻게 되는지(화면 안내용, 저장하지 않는다). 등록할 수 없는 키는 건너뛴다. */
function previewRegistration(
  configuration: UserAiConfiguration,
  keys: readonly PendingKey[],
): UserAiConfiguration {
  let preview = configuration;
  for (const item of keys) {
    if (!item.provider || !isQuickKeyProvider(item.provider)) continue;
    try {
      preview = addQuickKey(preview, item.provider, item.key, {
        allowPaid: true,
        openRouterFreeBillingConfirmed: item.openRouterFreeBillingConfirmed,
      }).configuration;
    } catch {
      // 계정 확인이 끝나지 않았거나 키·연결 수 상한에 걸린 키는 안내에서도 뺀다.
    }
  }
  return preview;
}

/** 연결에 저장된 키 전부(꺼 둔 키 포함). 옛 형식 연결은 기본 키 하나로 본다. */
function allKeysOf(connection: UserAiConnection) {
  return connection.apiKeys?.length ? connection.apiKeys : userAiConnectionApiKeys(connection);
}

export function AiQuickKeyPanel({ poolStatus, poolCheckFailed = false, onOpenAdvancedWizard }: AiQuickKeyPanelProps) {
  const idBase = useId();
  const t = useT();
  const snapshot = useUserAi();
  const configuration = snapshot.configuration;
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<PendingKey[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<RegisterOutcome[]>([]);
  const sequence = useRef(0);

  const connections = useMemo(
    () => [...configuration.connections].sort((left, right) => (left.priority ?? 100) - (right.priority ?? 100)),
    [configuration.connections],
  );
  const keyCount = connections.reduce((sum, connection) => sum + allKeysOf(connection).length, 0);
  // 텍스트 요청에서 내 키와 ToonStudio AI의 실제 순서(요청과 같은 규칙). 센 키는 꺼 둔 키·연결, 먼저 쓰기로 하지 않은
  // 유료 키, 이미지 전용 키를 뺀, ToonStudio AI 앞(또는 고정·내가 정한 순서의 자리)에서 쓰는 텍스트 키다.
  const keyOrder = userAiTextKeyOrder(configuration);
  const firstNow = distinctKeys(userAiPersonalFirstConnectionsForCapability("text", configuration));
  const premium = poolStatus?.premium;
  const needsPaidConsent = pending.some((item) => item.provider && AI_KEY_PROVIDERS[item.provider].cost === "paid" && item.provider !== "fal");
  const unresolved = pending.some((item) => item.provider === null);
  const registrable = pending.filter((item) => item.provider && isQuickKeyProvider(item.provider));
  // 동의하고 등록했을 때의 설정을 미리 만들어(저장하지 않는다), 동의로 실제로 바뀌는 것만 알린다: 이 키를 쓰는 자리와,
  // 이번 동의로 새로 먼저 쓰이게 되는 다른 유료 키(자동 사용에 이미 동의했지만 아직 먼저 쓰지 않던 키).
  const consentPreview = needsPaidConsent ? previewRegistration(configuration, registrable) : null;
  const consentKeyOrder = consentPreview ? userAiTextKeyOrder(consentPreview) : keyOrder;
  const pastedKeys = new Set(registrable.map((item) => item.key));
  const firstAfterConsent = consentPreview ? userAiPersonalFirstConnectionsForCapability("text", consentPreview) : [];
  const otherPaidNames = [...new Set(firstAfterConsent
    .filter((route) => route.costPolicy === "user-funded-byok" && !pastedKeys.has(route.apiKey) && !firstNow.has(routeKeyId(route)))
    .map((route) => route.label))];
  // 동의 문구의 "이 키"는 붙여 넣은 유료 키다. 함께 붙인 무료 키가 고정되는 경우를 유료 키 고정으로 알리지 않는다.
  const paidPastedKeys = new Set(registrable
    .filter((item) => item.provider && AI_KEY_PROVIDERS[item.provider].cost === "paid")
    .map((item) => item.key));
  const pastedKeyPinned = firstAfterConsent.some((route) => paidPastedKeys.has(route.apiKey));
  const openRouterKeysConfirmed = registrable.every((item) => item.provider !== "openrouter" || item.openRouterFreeBillingConfirmed);
  const canRegister = !busy && registrable.length > 0 && !unresolved && (!needsPaidConsent || consent) && openRouterKeysConfirmed;

  const addPending = (raw: string) => {
    const pasted = splitPastedAiKeys(raw);
    if (!pasted.length) {
      setOutcomes([{ id: -1, tone: "error", text: "API 키로 보이지 않아요. 키 전체를 그대로 붙여 넣어 주세요." }]);
      return;
    }
    // 이미 등록한 키는 확인 요청을 다시 보내지 않고 바로 알려 준다.
    const keys = pasted.filter((key) => !isQuickKeyRegistered(configuration, key));
    const skipped = pasted.length - keys.length;
    setOutcomes(skipped > 0
      ? [{ id: -1, tone: "warn", text: keys.length > 0 ? `이미 등록한 키 ${skipped}개는 빼고 목록에 넣었어요.` : "이미 등록한 키예요. 다시 등록하지 않아도 돼요." }]
      : []);
    setDraft("");
    if (!keys.length) return;
    setPending((current) => {
      const known = new Set(current.map((item) => item.key));
      const next = [...current];
      for (const key of keys) {
        if (known.has(key)) continue;
        const detection = detectAiKeyProvider(key);
        sequence.current += 1;
        next.push({
          id: sequence.current,
          key,
          candidates: detection.candidates,
          // 접두어로 확정되는 형식만 바로 정한다. 32자 영숫자·UUID처럼 여러 서비스가 함께 쓰는 형식은 사용자가 고른 뒤에만
          // 그 서비스로 키를 보낸다(다른 서비스의 비밀값을 엉뚱한 곳으로 보내지 않게).
          provider: detection.exact ? detection.candidates[0] ?? null : null,
        });
      }
      return next;
    });
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (!text.trim()) return;
    // 붙여 넣은 키를 입력란에 남기지 않고 바로 가린 목록으로 옮긴다(여러 줄 붙여넣기도 그대로 나눈다).
    event.preventDefault();
    addPending(text);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && draft.trim()) {
      event.preventDefault();
      addPending(draft);
    }
  };

  const register = async () => {
    if (!canRegister) return;
    setBusy(true);
    const startRevision = getUserAiSnapshot().revision;
    const results: RegisterOutcome[] = [];
    let current = getUserAiSnapshot().configuration;
    try {
      for (const item of pending) {
        const provider = item.provider;
        if (!provider || !isQuickKeyProvider(provider)) continue;
        const name = providerName(provider);
        const verification = await verifyQuickKey(provider, item.key);
        if (verification.status === "rejected") {
          results.push({ id: item.id, tone: "error", text: `${name} 키가 거절됐어요. 키가 맞는지, 만료되지 않았는지 확인해 주세요. 등록하지 않았어요.` });
          continue;
        }
        if (verification.status === "unreachable") {
          results.push({ id: item.id, tone: "error", text: `브라우저에서 ${name}에 연결하지 못해 등록하지 않았어요. 네트워크를 확인한 뒤 다시 시도해 주세요. 이 서비스가 브라우저 접속을 막는다면 다른 서비스 키를 써 주세요.` });
          continue;
        }
        const added = addQuickKey(current, provider, item.key, {
          // 확인한 모델은 새 연결을 만들 때만 쓰인다. 이미 있는 연결은 사용자가 고른 모델을 그대로 두고 키만 더한다.
          model: verification.model,
          allowPaid: consent,
          openRouterFreeBillingConfirmed: item.openRouterFreeBillingConfirmed,
        });
        current = added.configuration;
        if (added.duplicate) {
          results.push({ id: item.id, tone: "warn", text: `${name} 키는 이미 등록돼 있어요.` });
        } else if (added.reenabled) {
          // 꺼 두었던 같은 키라 새로 만들지 않고 다시 켰다.
          results.push(verification.status === "verified"
            ? { id: item.id, tone: "ok", text: `꺼 두었던 ${name} 키를 확인하고 다시 켰어요.` }
            : { id: item.id, tone: "warn", text: `꺼 두었던 ${name} 키를 다시 켰어요. ${verification.reason} — 첫 실행 때 다시 확인돼요.` });
        } else if (verification.status === "verified") {
          results.push({ id: item.id, tone: "ok", text: `${name} 키를 확인하고 등록했어요.` });
        } else {
          results.push({ id: item.id, tone: "warn", text: `${name} 키를 등록했어요. ${verification.reason} — 첫 실행 때 다시 확인돼요.` });
        }
      }
      if (getUserAiSnapshot().revision !== startRevision) {
        setOutcomes([{ id: -1, tone: "error", text: "확인하는 동안 AI 설정이 바뀌었어요. 다시 등록해 주세요." }]);
        return;
      }
      setUserAiConfiguration(current);
      const skippedImageKeys = pending.filter((item) => item.provider === "fal");
      for (const item of skippedImageKeys) {
        results.push({ id: item.id, tone: "warn", text: "fal.ai 이미지 키는 연동 키 화면에서 등록해요. 아래 링크로 이동해 주세요." });
      }
      setOutcomes(results);
      setPending([]);
      setConsent(false);
    } catch (error) {
      setOutcomes([{ id: -1, tone: "error", text: error instanceof Error ? error.message : "키를 등록하지 못했어요." }]);
    } finally {
      setBusy(false);
    }
  };

  const removeKey = (connection: UserAiConnection, keyId: string) => {
    setUserAiConfiguration(removeQuickKey(getUserAiSnapshot().configuration, connection.id, keyId));
  };

  const updateConnectionDefaultModel = (connection: UserAiConnection, nextModel: string) => {
    const trimmed = nextModel.trim();
    if (!trimmed) return;
    const snapshot = getUserAiSnapshot().configuration;
    const nextConnections = snapshot.connections.map((item) => {
      if (item.id !== connection.id) return item;
      const models = userAiConnectionModels(item);
      const textModels = models.filter((entry) => entry.capability === "text");
      const activeText = [...textModels].filter((entry) => entry.enabled).sort((a, b) => a.priority - b.priority)[0] ?? textModels[0] ?? null;
      const nextModels = activeText
        ? models.map((entry) => (entry.id === activeText.id ? { ...entry, model: trimmed, label: trimmed, enabled: true } : entry))
        : [...models, { id: "text-1", label: trimmed, model: trimmed, capability: "text" as const, enabled: true, priority: 100 }];
      return { ...item, textModel: trimmed, models: nextModels };
    });
    setUserAiConfiguration({ ...snapshot, connections: nextConnections });
  };

  return (
    <section className="space-y-4" aria-labelledby={`${idBase}-title`} data-ai-quick-key-panel="true">
      <div className="rounded-2xl border border-line bg-panel/50 p-4 sm:p-5">
        <h3 id={`${idBase}-flow-title`} className="font-bold">지금 AI는 이렇게 동작해요</h3>
        <ol className="mt-3 grid gap-2 sm:grid-cols-2" aria-labelledby={`${idBase}-flow-title`}>
          <li className="flex items-start gap-3 rounded-xl border border-line bg-card/60 p-3" data-ai-flow-step="my-keys">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-sm font-bold text-accent">1</span>
            <span className="min-w-0">
              <strong className="block text-sm">내 키</strong>
              <span className="mt-0.5 block text-xs leading-5 text-fg-3">
                {keyOrder === "fixed"
                  ? "“하나만 고정”으로 고른 키만 써요. ToonStudio AI로 넘기지 않아요."
                  : keyOrder === "first"
                    ? `등록한 키 ${firstNow.size}개를 먼저 써요.`
                    : keyOrder === "after"
                      ? `“내가 정한 순서”에 따라 ToonStudio AI 다음에 등록한 키 ${firstNow.size}개를 써요.`
                      : keyCount > 0
                        ? "지금 먼저 쓰는 키가 없어요. 아래 목록에서 키 상태를 확인해 주세요."
                        : "등록한 키가 없으면 건너뛰어요."}
              </span>
            </span>
          </li>
          <li className="flex items-start gap-3 rounded-xl border border-line bg-card/60 p-3" data-ai-flow-step="toonstudio-ai">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-good/10 text-good" aria-hidden>
              <Compass size={15} />
            </span>
            <span className="min-w-0">
              <strong className="block text-sm">ToonStudio AI <span className="font-semibold text-good">· 키·비용 없이</span></strong>
              <span className="mt-0.5 block text-xs leading-5 text-fg-3">
                {keyOrder === "fixed"
                  ? "“하나만 고정”을 쓰는 동안은 쓰지 않아요. 고정을 풀면 키 없이도 바로 써요."
                  : premium?.configured
                    ? `고성능 AI(하루 ${premium.userDailyRequestLimit}회까지) → 무료 AI 순서로 이어서 처리해요. 로그인만 하면 돼요.`
                    : poolStatus?.configured
                      ? "무료 AI가 성능 순서로 이어서 처리해요. 로그인만 하면 돼요."
                      : poolStatus
                        ? "지금은 준비 중이에요. 내 키를 등록하면 바로 쓸 수 있어요."
                        : poolCheckFailed
                          ? "지금은 상태를 확인하지 못했어요. 잠시 뒤 다시 열거나 내 키를 등록해 주세요."
                          : "상태를 확인하는 중이에요."}
              </span>
            </span>
          </li>
        </ol>
      </div>

      <div className="rounded-2xl border border-accent/30 bg-panel/80 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent" aria-hidden>
            <KeyRound size={19} />
          </span>
          <div className="min-w-0">
            <h3 id={`${idBase}-title`} className="font-bold">내 키 등록 <span className="text-sm font-semibold text-fg-3">(선택)</span></h3>
            <p className="mt-1 text-sm leading-6 text-fg-2">
              API 키를 붙여 넣으면 어느 서비스 키인지 알아보고 주소·모델은 자동으로 맞춰요. 여러 개를 한꺼번에 붙여 넣어도 돼요.
            </p>
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <label htmlFor={`${idBase}-key`} className="sr-only">API 키 붙여넣기</label>
          <input
            id={`${idBase}-key`}
            type="password"
            className={`${INPUT} min-w-0`}
            value={draft}
            autoComplete="off"
            spellCheck={false}
            placeholder="여기에 API 키를 붙여 넣으세요"
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
          />
          <button type="button" className={`${BUTTON} shrink-0 whitespace-nowrap`} disabled={busy || !draft.trim()} onClick={() => addPending(draft)}>
            <Plus size={16} aria-hidden /> 추가
          </button>
        </div>

        {pending.length > 0 && (
          <ul className="mt-3 space-y-2" aria-label="등록할 키">
            {pending.map((item) => {
              const provider = item.provider;
              const options = item.candidates.length > 1 || !provider
                ? (item.candidates.length ? [...item.candidates, ...AI_KEY_PROVIDER_PICK_ORDER.filter((id) => !item.candidates.includes(id))] : AI_KEY_PROVIDER_PICK_ORDER)
                : null;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card/60 px-3 py-2" data-ai-pending-key={provider ?? "unknown"}>
                  <code className="text-xs text-fg-2" id={`${idBase}-pending-${item.id}`}>{maskAiKey(item.key)}</code>
                  {options ? (
                    <label className="flex min-w-0 items-center gap-2 text-xs text-fg-2">
                      <span>{provider ? "서비스" : "어느 서비스 키인가요?"}</span>
                      <select
                        className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                        value={provider ?? ""}
                        disabled={busy}
                        onChange={(event) => {
                          const value = event.target.value as AiKeyProviderId;
                          setPending((current) => current.map((entry) => (entry.id === item.id ? { ...entry, provider: value || null, openRouterFreeBillingConfirmed: false } : entry)));
                        }}
                      >
                        <option value="">선택해 주세요</option>
                        {options.map((id) => (
                          <option key={id} value={id}>{`${providerName(id)} · ${AI_KEY_PROVIDERS[id].cost === "paid" ? "유료" : "무료"}`}</option>
                        ))}
                      </select>
                    </label>
                  ) : provider ? (
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <CheckCircle2 size={15} className="text-good" aria-hidden />
                      {`${providerName(provider)} 키예요`}
                    </span>
                  ) : null}
                  {provider === "fal" ? (
                    <span className="text-xs text-fg-3">이미지 생성 키는 연동 키 화면에서 등록해요.</span>
                  ) : provider ? costBadge(AI_KEY_PROVIDERS[provider].cost === "paid" ? "paid" : "free") : null}
                  <button
                    type="button"
                    className={`${ICON_BUTTON} ml-auto`}
                    aria-label={`${maskAiKey(item.key)} 키 빼기`}
                    disabled={busy}
                    onClick={() => setPending((current) => current.filter((entry) => entry.id !== item.id))}
                  >
                    <X size={16} aria-hidden />
                  </button>
                  {provider === "openrouter" && (
                    <label className="flex w-full cursor-pointer items-start gap-2 py-2 text-sm text-fg-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        aria-describedby={`${idBase}-pending-${item.id}`}
                        checked={item.openRouterFreeBillingConfirmed === true}
                        disabled={busy}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setPending((current) => current.map((entry) => entry.id === item.id ? { ...entry, openRouterFreeBillingConfirmed: checked } : entry));
                        }}
                      />
                      {t("shared.aiStatus.settings.openRouterFreeConfirmation", "OpenRouter 계정에서 이 키의 추가 과금이 차단되고 조직이 강제하는 유료 플러그인이 모두 꺼져 있는지 확인했어요.")}
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {needsPaidConsent && (
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />
            <span>
              유료 서비스 키는 쓸 때마다 내 계정에 비용이 청구될 수 있어요. 등록하면 아래 설정의 유료 키 자동 사용이
              &ldquo;내 유료 키를 먼저 사용&rdquo;으로 바뀌어,
              {consentKeyOrder === "fixed"
                ? pastedKeyPinned
                  ? " “하나만 고정”으로 이 키를 써요."
                  : " 지금은 “하나만 고정”이라 고정한 키만 쓰고, 이 키는 고정할 키로 고를 때 써요."
                : consentKeyOrder === "after"
                  ? " “내가 정한 순서”에 따라 ToonStudio AI 다음에 이 키를 써요."
                  : " AI 기능이 이 키를 먼저 써요."}
              {otherPaidNames.length > 0 && ` 이미 등록한 유료 키(${otherPaidNames.join(", ")})도 함께 먼저 써요.`}
              {" 설정에서 언제든 바꿀 수 있어요."}
            </span>
          </label>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY_BUTTON} disabled={!canRegister} onClick={() => void register()}>
            {busy ? "키 확인 중…" : registrable.length > 1 ? `키 ${registrable.length}개 등록` : "등록"}
          </button>
          <button type="button" className={`${BUTTON} border-transparent text-fg-2 hover:border-line`} onClick={onOpenAdvancedWizard}>
            목록에 없는 서비스 직접 연결
          </button>
          <SettingsLink className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-semibold text-accent" to="/settings/api-keys">
            이미지·음성 연동 키 <ExternalLink size={14} aria-hidden />
          </SettingsLink>
        </div>

        {/* 알림 영역은 늘 두고 안의 목록만 바꾼다: 새로 생긴 live 영역은 화면 읽기 프로그램이 읽지 않을 수 있고,
            목록 자체에 status 역할을 주면 항목이 목록에서 떨어진다. */}
        <div role="status" aria-live="polite">
          {outcomes.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {outcomes.map((outcome) => (
                <li
                  key={`${outcome.id}-${outcome.text}`}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${outcome.tone === "ok" ? "bg-good/10 text-good" : outcome.tone === "warn" ? "bg-warn/10 text-fg-2" : "bg-bad/10 text-bad"}`}
                >
                  {outcome.tone === "ok" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> : <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />}
                  <span>{outcome.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {connections.length > 0 && (
        <div className="rounded-2xl border border-line bg-panel/50 p-4 sm:p-5">
          <h3 id={`${idBase}-registered-title`} className="font-bold">등록한 키</h3>
          <p className="mt-1 text-xs leading-5 text-fg-3">위에서부터 먼저 쓰고, 한도나 인증 오류가 나면 다음 키로 넘어가요. 순서는 "AI 사용 순서"에서 바꿀 수 있어요.</p>
          <ul className="mt-3 space-y-2" aria-labelledby={`${idBase}-registered-title`}>
            {connections.map((connection) => {
              const provider = quickKeyProviderOf(connection);
              // 꺼 둔 키도 보여 줘야 상태를 알고 지울 수 있다.
              const keys = allKeysOf(connection);
              const preset = provider ? QUICK_KEY_PRESETS[provider] : null;
              const showModelSwitcher = Boolean(provider && preset && preset.preferredModels.length > 1 && !preset.fixedModel);
              const currentTextModel = connection.textModel || preset?.model || "";
              const modelOptions = preset
                ? (currentTextModel && !preset.preferredModels.includes(currentTextModel)
                  ? [currentTextModel, ...preset.preferredModels]
                  : preset.preferredModels)
                : [];
              return (
                <li key={connection.id} className="rounded-xl border border-line bg-card/60 p-3" data-ai-registered-connection={provider ?? "custom"}>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">{provider ? providerName(provider) : connection.label}</strong>
                    {costBadge(connectionCostKind(connection))}
                    {showModelSwitcher ? (
                      <select
                        className="min-h-11 max-w-full rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg outline-none transition-colors focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`${provider ? providerName(provider) : connection.label} 기본 모델 변경`}
                        value={currentTextModel}
                        disabled={busy}
                        onChange={(event) => updateConnectionDefaultModel(connection, event.target.value)}
                      >
                        {modelOptions.map((modelId) => (
                          <option key={modelId} value={modelId}>
                            {modelId}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="truncate text-xs text-fg-3">{connection.textModel || connection.imageModel}</span>
                    )}
                    {connection.enabled === false && <span className="text-xs font-semibold text-warn">꺼짐</span>}
                  </div>
                  <ul className="mt-2 space-y-1">
                    {keys.map((key) => (
                      <li key={key.id} className="flex items-center gap-2 text-xs text-fg-2">
                        <code>{maskAiKey(key.apiKey)}</code>
                        <span className="text-fg-3">{key.label}</span>
                        {key.enabled === false && <span className="font-semibold text-warn">꺼짐</span>}
                        {connection.costPolicy === "openrouter-free" && !key.openRouterFreeBillingConfirmed && (
                          <span className="text-warn">{t("shared.aiStatus.settings.openRouterFreeSetupRequired", "고급 설정에서 이 키의 무료 계정 조건을 확인해 주세요.")}</span>
                        )}
                        {openRouterConnectionPrivacyIssue({ ...connection, openRouterPrivacy: key.openRouterPrivacy }) && (
                          <span className="text-warn">{t("shared.aiStatus.privacy.setupRequired", "고급 설정에서 이 OpenRouter 키의 데이터 처리 조건과 허용 제공자를 확인해 주세요. 확인 전에는 전송하지 않아요.")}</span>
                        )}
                        <button
                          type="button"
                          className={`${ICON_BUTTON} ml-auto`}
                          // 같은 서비스 연결이 둘이면 키 이름이 겹칠 수 있다(동의 분리). 옆에 보이는 가린 키로 구별한다.
                          aria-label={`${provider ? providerName(provider) : connection.label} ${key.label} ${maskAiKey(key.apiKey)} 삭제`}
                          onClick={() => removeKey(connection, key.id)}
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
