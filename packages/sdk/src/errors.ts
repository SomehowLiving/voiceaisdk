export type VoiceErrorCode =
  | "unsupported"
  | "auth"
  | "rate_limited"
  | "timeout"
  | "network"
  | "provider_error"
  | "closed"
  | "invalid_audio";

export interface VoiceErrorOptions {
  /** Name of the provider that failed, such as `"deepgram"`. */
  provider?: string;
  cause?: unknown;
  message?: string;
  /** HTTP status, when the error came from an HTTP response. */
  status?: number;
}

const DEFAULT_MESSAGES: Record<VoiceErrorCode, string> = {
  unsupported: "This provider or session does not support the requested feature",
  auth: "The provider rejected the credentials",
  rate_limited: "The provider is rate limiting requests",
  timeout: "The operation timed out",
  network: "The provider could not be reached",
  provider_error: "The provider returned an error",
  closed: "The session is closed",
  invalid_audio: "The audio could not be decoded",
};

/** The only error type the SDK throws for provider and session failures. */
export class VoiceError extends Error {
  readonly code: VoiceErrorCode;
  readonly provider: string | undefined;
  readonly status: number | undefined;

  constructor(code: VoiceErrorCode, options: VoiceErrorOptions = {}) {
    const base = options.message ?? DEFAULT_MESSAGES[code];
    super(options.provider ? `${options.provider}: ${base}` : base, { cause: options.cause });
    this.name = "VoiceError";
    this.code = code;
    this.provider = options.provider;
    this.status = options.status;
  }

  static is(value: unknown, code?: VoiceErrorCode): value is VoiceError {
    return value instanceof VoiceError && (code === undefined || value.code === code);
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    ((error as { name: unknown }).name === "AbortError" || (error as { name: unknown }).name === "TimeoutError")
  );
}

/** Maps an HTTP status to the matching error code. */
export function errorFromStatus(status: number, provider: string, detail?: string): VoiceError {
  const code: VoiceErrorCode =
    status === 401 || status === 403
      ? "auth"
      : status === 429
        ? "rate_limited"
        : status === 408 || status === 504
          ? "timeout"
          : status === 415
            ? "invalid_audio"
            : "provider_error";
  return new VoiceError(code, {
    provider,
    status,
    message: detail ? `HTTP ${status}: ${detail.slice(0, 300)}` : `HTTP ${status}`,
  });
}

/** Wraps any thrown value as a VoiceError. Abort errors are returned unchanged. */
export function toVoiceError(error: unknown, provider?: string): unknown {
  if (error instanceof VoiceError || isAbortError(error)) return error;
  if (error instanceof TypeError && /fetch|network|socket|connect/i.test(error.message)) {
    // `fetch` says only "fetch failed"; the useful part (ETIMEDOUT, ENOTFOUND, ...) is on its cause.
    const reason = (error.cause as { code?: unknown } | undefined)?.code;
    const message = typeof reason === "string" ? `${error.message} (${reason})` : error.message;
    return new VoiceError("network", { provider, cause: error, message });
  }
  const message = error instanceof Error ? error.message : String(error);
  return new VoiceError("provider_error", { provider, cause: error, message });
}
