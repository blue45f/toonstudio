import type { StudioVrmProjectionAttachmentStatus } from "../../vrm/StudioVrmWardrobePropsProjection";

interface Receipt {
  readonly item: string;
  readonly status: StudioVrmProjectionAttachmentStatus;
  readonly detail?: "asset-load-failed" | undefined;
}

type PropItem = { readonly uid: string; readonly propId: string };

export function createLinkedCutAttachmentReceipts() {
  const props = new Map<string, Receipt>();
  const wardrobe = new Map<string, Receipt>();
  const listeners = new Set<() => void>();
  let failures: readonly PropItem[] = [];
  // 손 탭을 나중에 열어도 실패를 읽을 수 있게 하고, 매 프레임의 본 연결 상태는 구독하지 않는다.
  const propFileFailures = {
    getSnapshot: () => failures,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  function publish(next: readonly PropItem[]) {
    failures = next;
    listeners.forEach(listener => listener());
  }
  function record(map: Map<string, Receipt>, key: string, receipt: Receipt) {
    if (receipt.status !== "detached" || map.get(key)?.item === receipt.item) map.set(key, receipt);
  }
  function pending(label: string, expected: string, receipt?: Receipt) {
    if (receipt?.item === expected && receipt.status === "ready") return null;
    if (receipt?.item === expected && receipt.detail === "asset-load-failed") {
      return { reason: `${label} 3D 파일을 불러오지 못해 기존 컷을 보존했어요.`, failed: true };
    }
    const status = receipt?.item === expected ? receipt.status : undefined;
    const reason = status === "detached" ? "장착 해제" : status === "unavailable" ? "모델 또는 본 연결 대기" : "장착 확인 대기";
    return { reason: `${label} ${reason}`, failed: false };
  }
  return {
    propFileFailures,
    // 기본 편집은 한 번 연 채 소품을 계속 교체할 수 있다. 이전 장착 기록은 실행 취소 대상이 아니다.
    retainProps(items: readonly PropItem[]) {
      if (!props.size && !failures.length) return;
      const current = new Map(items.map(item => [item.uid, item.propId]));
      for (const [uid, receipt] of props) if (current.get(uid) !== receipt.item) props.delete(uid);
      if (!failures.length) return;
      const next = failures.filter(item => current.get(item.uid) === item.propId);
      if (next.length !== failures.length) publish(next);
    },
    prop(uid: string, item: string, status: StudioVrmProjectionAttachmentStatus, detail?: "asset-load-failed") {
      record(props, uid, { item, status, detail });
      const failed = status === "unavailable" && detail === "asset-load-failed";
      const previous = failures.find(entry => entry.uid === uid && entry.propId === item);
      if (failed === Boolean(previous)) return;
      publish(failed ? [...failures, { uid, propId: item }] : failures.filter(entry => entry !== previous));
    },
    garment(slot: string, item: string, status: StudioVrmProjectionAttachmentStatus) {
      record(wardrobe, slot, { item, status });
    },
    issue(instances: readonly PropItem[], equips: Readonly<Record<string, { itemId: string } | undefined>>) {
      let first: ReturnType<typeof pending> = null;
      for (const { uid, propId } of instances) {
        const problem = pending(`소품 ${propId} (${uid})`, propId, props.get(uid));
        if (problem?.failed) return problem;
        first ??= problem;
      }
      for (const [slot, equip] of Object.entries(equips)) {
        if (equip) first ??= pending(`의상 ${slot} (${equip.itemId})`, equip.itemId, wardrobe.get(slot));
      }
      return first;
    },
  };
}
