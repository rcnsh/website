export class MissingTokenError extends Error {}

export class PostWriteError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`GitHub contents write responded ${status}`);
    this.status = status;
  }
}

export function writeFailure(error: unknown, updating: boolean): { status: number; message: string } {
  const status = error instanceof PostWriteError ? error.status : null;

  if (status === 409 || status === 422) {
    return {
      status: 409,
      message: updating
        ? "This post changed on GitHub since you opened it. Copy your text, reload, and reapply it."
        : "A post with this slug already exists.",
    };
  }
  if (error instanceof MissingTokenError || (status !== null && status < 500)) {
    return { status: 502, message: "GitHub refused the commit. Check BLOG_REPO_TOKEN." };
  }
  return {
    status: 502,
    message: "GitHub did not confirm the commit. It may have landed, so check GitHub before saving again.",
  };
}
