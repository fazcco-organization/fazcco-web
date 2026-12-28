import "server-only";
import { getServerEnv } from "@/lib/env";

export type BrevoSendEmailInput = {
  to: { email: string; name?: string };
  subject: string;
  htmlContent?: string;
  textContent: string;
  replyTo?: { email: string; name?: string };
  tags?: string[];
};

export type BrevoSendEmailResult =
  | { ok: true; messageId: string | null }
  | { ok: false; errorCode: string; status: number | null; retryable: boolean; message: string };

/**
 * Sends a transactional email via the Brevo v3 SMTP/Transactional API.
 * Never logs API keys, recipient addresses, or sensitive payloads.
 */
export async function sendBrevoEmail(input: BrevoSendEmailInput): Promise<BrevoSendEmailResult> {
  const env = getServerEnv();
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
    return {
      ok: false,
      errorCode: "EMAIL_NOT_CONFIGURED",
      status: null,
      retryable: true,
      message: "Brevo email credentials are not configured.",
    };
  }

  const payload: Record<string, unknown> = {
    sender: {
      name: env.BREVO_SENDER_NAME,
      email: env.BREVO_SENDER_EMAIL,
    },
    to: [
      input.to.name?.trim()
        ? { email: input.to.email.trim(), name: input.to.name.trim() }
        : { email: input.to.email.trim() },
    ],
    subject: input.subject,
    textContent: input.textContent,
  };

  if (input.htmlContent) {
    payload.htmlContent = input.htmlContent;
  }
  if (input.replyTo) {
    payload.replyTo = input.replyTo;
  }
  if (input.tags && input.tags.length > 0) {
    payload.tags = input.tags;
  }

  let response: Response;
  try {
    response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": env.BREVO_API_KEY,
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const errName = err instanceof Error ? err.name : "NetworkError";
    return {
      ok: false,
      errorCode: errName,
      status: null,
      retryable: true,
      message: `Brevo network/timeout error (${errName})`,
    };
  }

  if (!response.ok) {
    const brevoErr = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
    const code = brevoErr?.code ?? `HTTP_${response.status}`;
    const retryable = response.status === 429 || response.status >= 500;
    return {
      ok: false,
      errorCode: code,
      status: response.status,
      retryable,
      message: `Brevo rejected email (${response.status}: ${code})`,
    };
  }

  const body = (await response.json().catch(() => null)) as { messageId?: string } | null;
  return {
    ok: true,
    messageId: typeof body?.messageId === "string" ? body.messageId : null,
  };
}
