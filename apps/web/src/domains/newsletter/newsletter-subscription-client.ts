/**
 * 뉴스레터 서버 구독 클라이언트.
 *
 * 작가 연결은 사용자 id로만 한다. 외부 카탈로그 작가는 필명뿐이라 서버
 * 구독 대상이 아니며, 그쪽은 로컬 기록으로만 남는다. 구독·해지는 메일을
 * 보내지 않는다 — 실발송 릴레이는 별도 게이트 뒤에 닫혀 있다.
 */

import { api } from "@/platform/api";

import type { NewsletterCadence } from "./newsletter-types";

export interface ServerNewsletterSubscription {
  readonly id: string;
  readonly authorId: string;
  readonly authorDisplayName: string | null;
  readonly cadence: NewsletterCadence;
  readonly createdAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseSubscription(value: unknown): ServerNewsletterSubscription | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.authorId !== "string") {
    return null;
  }
  return {
    id: value.id,
    authorId: value.authorId,
    authorDisplayName:
      typeof value.authorDisplayName === "string" && value.authorDisplayName.trim()
        ? value.authorDisplayName
        : null,
    cadence: value.cadence === "instant" ? "instant" : "weekly",
    createdAt: typeof value.createdAt === "string" ? value.createdAt : null,
  };
}

export async function subscribeToAuthorNewsletter(
  authorId: string,
  cadence?: NewsletterCadence,
): Promise<ServerNewsletterSubscription> {
  const body = await api.post<unknown>("/newsletter/subscriptions", {
    authorId,
    ...(cadence ? { cadence } : {}),
  });
  const subscription = isRecord(body) ? parseSubscription(body.subscription) : null;
  if (!subscription) throw new Error("구독 결과를 확인하지 못했어요.");
  return subscription;
}

export async function unsubscribeFromAuthorNewsletter(
  authorId: string,
): Promise<boolean> {
  const body = await api.delete<unknown>(
    `/newsletter/subscriptions/${encodeURIComponent(authorId)}`,
  );
  if (!isRecord(body) || typeof body.unsubscribed !== "boolean") {
    throw new Error("구독 해지 결과를 확인하지 못했어요.");
  }
  return body.unsubscribed;
}

export async function fetchMyNewsletterSubscriptions(): Promise<
  readonly ServerNewsletterSubscription[]
> {
  const body = await api.get<unknown>("/newsletter/subscriptions/mine");
  if (!isRecord(body) || !Array.isArray(body.items)) {
    throw new Error("서버 구독 목록을 확인하지 못했어요.");
  }
  return body.items.flatMap((entry) => {
    const parsed = parseSubscription(entry);
    return parsed ? [parsed] : [];
  });
}

export async function updateAuthorNewsletterCadence(
  authorId: string,
  cadence: NewsletterCadence,
): Promise<ServerNewsletterSubscription> {
  const body = await api.patch<unknown>(
    `/newsletter/subscriptions/${encodeURIComponent(authorId)}`,
    { cadence },
  );
  const subscription = isRecord(body) ? parseSubscription(body.subscription) : null;
  if (!subscription) throw new Error("발송 주기 변경 결과를 확인하지 못했어요.");
  return subscription;
}

/** 작가 본인의 활성 서버 구독자 수. 로컬 기록 수와 합산하지 않는다. */
export async function fetchMyNewsletterSubscriberCount(): Promise<number> {
  const body = await api.get<unknown>("/newsletter/subscribers/count");
  if (
    !isRecord(body)
    || typeof body.subscriberCount !== "number"
    || !Number.isSafeInteger(body.subscriberCount)
    || body.subscriberCount < 0
  ) {
    throw new Error("서버 구독자 수를 확인하지 못했어요.");
  }
  return body.subscriberCount;
}

/** 해지 토큰 확정. 확인 버튼을 누른 뒤에만 호출한다(GET 프리페치 방지). */
export async function unsubscribeNewsletterByToken(
  token: string,
): Promise<boolean> {
  const body = await api.post<unknown>("/newsletter/unsubscribe", { token });
  if (!isRecord(body) || typeof body.unsubscribed !== "boolean") {
    throw new Error("구독 해지 결과를 확인하지 못했어요.");
  }
  return body.unsubscribed;
}
