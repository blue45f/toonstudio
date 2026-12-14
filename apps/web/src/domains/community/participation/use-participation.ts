import { useCallback, useEffect, useRef, useState } from "react";
import type { CommunityParticipationInput } from "@toonstudio/contracts/community-participation";

import { httpStatus, isAppApiError } from "@/platform/api";

import { getParticipationStatus, submitParticipation } from "./participation-api";
import { buildParticipationInput, emptyParticipationDraft, ParticipationDraftError, type ParticipationDraft, type ParticipationProblem } from "./participation-model";
import { appendParticipationReceipt, makeParticipationReceipt, makePendingParticipationReceipt, readParticipationReceipts, saveParticipationReceipts, type ParticipationLocalReceipt } from "./participation-receipts";
import type { ParticipationQuestion, ParticipationRole } from "./participation-questions";

interface SubmissionState {
  readonly phase: "idle" | "sending" | "failed" | "accepted";
  readonly pending: boolean;
  readonly submissionId: string | null;
  readonly problem: ParticipationProblem | "unavailable" | "network" | "limited" | "conflict" | "receipt" | null;
}
const EMPTY_SUBMISSION: SubmissionState = { phase: "idle", pending: false, submissionId: null, problem: null };

interface ParticipationOptions {
  readonly creatorQuestions?: readonly ParticipationQuestion[];
}

export function useParticipation({ creatorQuestions }: ParticipationOptions = {}) {
  const [activeRole, setActiveRole] = useState<ParticipationRole | null>(null);
  const [drafts, setDrafts] = useState<Record<ParticipationRole, ParticipationDraft>>(() => ({
    reader: emptyParticipationDraft(), creator: emptyParticipationDraft(), updates: emptyParticipationDraft(),
  }));
  const [submissions, setSubmissions] = useState<Record<ParticipationRole, SubmissionState>>({
    reader: EMPTY_SUBMISSION, creator: EMPTY_SUBMISSION, updates: EMPTY_SUBMISSION,
  });
  const [availability, setAvailability] = useState<"loading" | "available" | "unavailable">("loading");
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [receiptState, setReceiptState] = useState(readParticipationReceipts);
  const receiptRef = useRef(receiptState.receipts);
  const pendingRef = useRef(new Map<ParticipationRole, CommunityParticipationInput>());
  const requestRef = useRef(new Map<ParticipationRole, AbortController>());
  const confirmedBackupsRef = useRef(new Set<string>());

  useEffect(() => {
    const controller = new AbortController();
    setAvailability("loading");
    void getParticipationStatus(controller.signal).then(() => {
      if (!controller.signal.aborted) setAvailability("available");
    }).catch(() => {
      if (!controller.signal.aborted) setAvailability("unavailable");
    });
    return () => controller.abort();
  }, [statusAttempt]);

  useEffect(() => {
    const requests = requestRef.current;
    return () => { for (const request of requests.values()) request.abort(); };
  }, []);

  const hasUnsentInput = Object.values(drafts).some((draft) => draft.ageGroup !== "undisclosed"
    || Object.values(draft.answers).some((value) => value.length > 0) || Object.values(draft.contact).some(Boolean))
    || Object.values(submissions).some((submission) => submission.pending);
  useEffect(() => {
    if (!hasUnsentInput) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [hasUnsentInput]);

  const setReceipts = useCallback((receipts: readonly ParticipationLocalReceipt[]) => {
    receiptRef.current = receipts;
    const saved = saveParticipationReceipts(receipts);
    setReceiptState({ receipts, failed: !saved });
    return saved;
  }, []);
  const addReceipt = useCallback((receipt: ParticipationLocalReceipt) => {
    return setReceipts(appendParticipationReceipt(receiptRef.current, receipt));
  }, [setReceipts]);
  const reopenDraft = useCallback((role: ParticipationRole, submissionId: string) => {
    if (pendingRef.current.get(role)?.submissionId !== submissionId) return;
    pendingRef.current.delete(role);
    confirmedBackupsRef.current.delete(submissionId);
    setDrafts((previous) => ({ ...previous, [role]: { ...previous[role], storageConsent: false } }));
  }, []);
  const removeReceipt = useCallback((submissionId: string) => {
    setReceipts(receiptRef.current.filter((receipt) => receipt.submissionId !== submissionId));
    for (const [role, pending] of pendingRef.current) {
      if (pending.submissionId !== submissionId) continue;
      requestRef.current.get(role)?.abort();
      reopenDraft(role, submissionId);
    }
    setSubmissions((previous) => ({
      reader: previous.reader.submissionId === submissionId ? EMPTY_SUBMISSION : previous.reader,
      creator: previous.creator.submissionId === submissionId ? EMPTY_SUBMISSION : previous.creator,
      updates: previous.updates.submissionId === submissionId ? EMPTY_SUBMISSION : previous.updates,
    }));
  }, [reopenDraft, setReceipts]);

  const updateDraft = (role: ParticipationRole, update: (previous: ParticipationDraft) => ParticipationDraft) => {
    if (pendingRef.current.has(role)) return;
    setDrafts((previous) => ({ ...previous, [role]: update(previous[role]) }));
    setSubmissions((previous) => ({ ...previous, [role]: EMPTY_SUBMISSION }));
  };

  const editAfterConflict = (role: ParticipationRole) => {
    const submission = submissions[role];
    const pending = pendingRef.current.get(role);
    if (submission.problem !== "conflict" || !pending || pending.submissionId !== submission.submissionId || requestRef.current.has(role)) return;
    // 원래 요청이 이미 저장됐을 수 있어 철회증은 남긴다. 새 번호는 사용자가 다시 제출할 때 발급한다.
    reopenDraft(role, pending.submissionId);
    setSubmissions((previous) => ({ ...previous, [role]: EMPTY_SUBMISSION }));
  };

  const send = async (role: ParticipationRole) => {
    if (requestRef.current.has(role) || submissions[role].problem === "conflict") return;
    if (availability !== "available") {
      setSubmissions((previous) => ({ ...previous, [role]: { ...previous[role], phase: "failed", problem: "unavailable" } }));
      return;
    }
    const retryingSubmission = pendingRef.current.has(role);
    let input = pendingRef.current.get(role);
    try {
      input ??= buildParticipationInput(role, drafts[role], undefined, role === "creator" ? creatorQuestions : undefined);
    } catch (error) {
      setSubmissions((previous) => ({ ...previous, [role]: { phase: "failed", pending: false, submissionId: null, problem: error instanceof ParticipationDraftError ? error.problem : "invalid" } }));
      return;
    }
    pendingRef.current.set(role, input);
    // 서버가 저장한 뒤 응답만 유실되어도 새로고침 후 철회할 수 있도록, 개인정보 없이 권한만 먼저 보관한다.
    const credentialPreserved = receiptRef.current.some((receipt) => receipt.submissionId === input.submissionId)
      ? setReceipts(receiptRef.current) : addReceipt(makePendingParticipationReceipt(input));
    if (!credentialPreserved && !confirmedBackupsRef.current.has(input.submissionId)) {
      setSubmissions((previous) => ({ ...previous, [role]: { phase: "failed", pending: true, submissionId: input.submissionId, problem: "receipt" } }));
      return;
    }
    const controller = new AbortController();
    requestRef.current.set(role, controller);
    setSubmissions((previous) => ({ ...previous, [role]: { phase: "sending", pending: true, submissionId: input.submissionId, problem: null } }));
    try {
      const receipt = await submitParticipation(input, controller.signal);
      if (controller.signal.aborted) return;
      addReceipt(makeParticipationReceipt(input, receipt));
      pendingRef.current.delete(role);
      confirmedBackupsRef.current.delete(input.submissionId);
      setDrafts((previous) => ({ ...previous, [role]: emptyParticipationDraft() }));
      setSubmissions((previous) => ({ ...previous, [role]: { phase: "accepted", pending: false, submissionId: input.submissionId, problem: null } }));
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = httpStatus(error);
      // 이번 요청의 입력 거부는 편집을 풀지만, 재시도 거부가 이전 요청의 미접수를 증명하지는 않는다.
      // 이전 전송이 이미 저장됐을 수 있으므로 재시도에서는 미확인 철회증을 유지한다.
      const rejected = status === 400 || status === 422;
      const conflict = status === 409 && isAppApiError(error) && error.code === "participation_conflict";
      if (rejected) {
        reopenDraft(role, input.submissionId);
        if (!retryingSubmission) setReceipts(receiptRef.current.filter((receipt) => receipt.submissionId !== input.submissionId));
      }
      setSubmissions((previous) => ({ ...previous, [role]: {
        phase: "failed", pending: !rejected, submissionId: rejected ? null : input.submissionId,
        problem: rejected ? "invalid" : status === 429 ? "limited" : conflict ? "conflict" : "network",
      } }));
    } finally {
      requestRef.current.delete(role);
    }
  };

  const startFresh = (role: ParticipationRole) => {
    if (pendingRef.current.has(role)) return;
    setDrafts((previous) => ({ ...previous, [role]: emptyParticipationDraft() }));
    setSubmissions((previous) => ({ ...previous, [role]: EMPTY_SUBMISSION }));
  };

  return {
    activeRole, setActiveRole, drafts, updateDraft, submissions, send, startFresh, editAfterConflict,
    availability, refreshAvailability: () => setStatusAttempt((value) => value + 1),
    receipts: receiptState.receipts, receiptStorageFailed: receiptState.failed, addReceipt, removeReceipt,
    confirmReceiptBackup: (submissionId: string, confirmed: boolean) => {
      if (confirmed) confirmedBackupsRef.current.add(submissionId);
      else confirmedBackupsRef.current.delete(submissionId);
    },
  };
}
