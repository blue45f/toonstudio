type CommentErrorI18nModule = typeof import("./studio-producer-error-i18n-comments");

let cachedCommentErrorI18n: CommentErrorI18nModule | null = null;
let inflightCommentErrorI18n: Promise<CommentErrorI18nModule> | null = null;

function loadCommentErrorI18n(): Promise<CommentErrorI18nModule> {
  if (cachedCommentErrorI18n) return Promise.resolve(cachedCommentErrorI18n);
  if (!inflightCommentErrorI18n) {
    inflightCommentErrorI18n = import("./studio-producer-error-i18n-comments")
      .then((mod) => {
        cachedCommentErrorI18n = mod;
        return mod;
      })
      .catch((error: unknown) => {
        inflightCommentErrorI18n = null;
        throw error;
      });
  }
  return inflightCommentErrorI18n;
}

export async function resolveStudioCommentClusterErrorFromCauseAsync(
  cause: unknown,
): Promise<string | null> {
  try {
    const mod = await loadCommentErrorI18n();
    return mod.resolveStudioCommentClusterErrorFromCause(cause);
  } catch {
    return null;
  }
}
