/** A temporary failure in a dependency that is worth trying again. */
export class Retryable extends Error {
  constructor(message: string, readonly waitMs?: number) { super(message); }
}

/** An expected failure with a stable code that clients and the agent can act on. */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
  toJSON() {
    return { error: { code: this.code, message: this.message, ...this.details } };
  }
}
