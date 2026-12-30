import { useApp } from "@/shared/lib/store";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { serializeCharacterDocumentV3, type CharacterDocumentV3 } from "./character-document-document";
import { CharacterDocumentV3RepositoryError, type CharacterDocumentV3Repository } from "./character-document-repository";

type Port = Pick<CharacterDocumentV3Repository, "save"> & Partial<Pick<CharacterDocumentV3Repository, "load">>;
interface Submission {
  readonly edited: CharacterDocumentV3;
  readonly document: CharacterDocumentV3;
}

function matches(left: CharacterDocumentV3 | null, right: CharacterDocumentV3 | null) {
  return left === right || (left !== null && right !== null
    && serializeCharacterDocumentV3(left) === serializeCharacterDocumentV3(right));
}

/**
 * 같은 편집기에서 예약한 저장은 직전의 실제 저장본을 기준으로 삼는다.
 * 응답이 끊어지면 다음 요청 전에 문서를 다시 읽어 이미 확정된 결과만 이어받는다.
 */
export function createCharacterDocumentSave(
  repository: Port,
  stored: CharacterDocumentV3 | null,
  initial: CharacterDocumentV3,
  compose: (edited: CharacterDocumentV3, previous: CharacterDocumentV3, confirmed: CharacterDocumentV3 | null) =>
    CharacterDocumentV3 = (edited) => edited,
  current: () => boolean = () => true,
) {
  const { userId, authGeneration } = useApp.getState();
  const check = () => {
    const live = useApp.getState();
    if (!current() || live.authGeneration !== authGeneration || live.userId !== userId) {
      throw new CharacterDocumentV3RepositoryError("session-changed", "편집 중인 캐릭터가 바뀌었어요.");
    }
  };
  const conflict = () => new CharacterDocumentV3RepositoryError("revision-conflict",
    "다른 컷에서 캐릭터 원본을 바꿨어요. 현재 편집을 보존하고 다시 연결할 원본을 확인해 주세요.");
  let baseline = stored;
  let previous = initial;
  let uncertain: Submission | null = null;
  let tail = Promise.resolve();

  function accept({ edited, document }: Submission) {
    previous = edited;
    baseline = document;
    uncertain = null;
  }

  async function commit(edited: CharacterDocumentV3) {
    check();
    if (edited.documentId !== initial.documentId) {
      throw new CharacterDocumentV3RepositoryError("identity-mismatch", "편집 중인 캐릭터와 저장할 문서가 달라요.");
    }
    if (uncertain) {
      if (!repository.load) throw conflict();
      const actual = await repository.load(initial.documentId);
      check();
      if (matches(actual, uncertain.document)) accept(uncertain);
      else if (matches(actual, baseline)) uncertain = null;
      else throw conflict();
    }
    const document = compose(edited, previous, baseline);
    const submission = { edited, document };
    if (baseline && matches(document, baseline)) {
      // 포즈만 바뀌어 원본 쓰기를 생략하더라도 사라졌거나 교체된 원본을 연결하지 않는다.
      if (repository.load) {
        const actual = await repository.load(initial.documentId);
        check();
        if (!matches(actual, baseline)) throw conflict();
      }
    } else {
      try {
        await repository.save(document, {
          expectedStoredRevision: baseline?.revision ?? null, expectedStoredDocument: baseline,
        });
      } catch (cause) {
        if (isStudioLocalDatabaseCommitOutcomeUnknownError(cause)) uncertain = submission;
        throw cause;
      }
      check();
    }
    accept(submission);
  }

  return {
    save(edited: CharacterDocumentV3) {
      const run = tail.then(() => commit(edited));
      // 실패는 해당 요청자에게 전달하고 이후 명시적 재시도는 실행할 수 있게 한다.
      tail = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}
