import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { enforceRateLimit } from "@/lib/auth/rate-limit";
import { isDatabaseConfigured } from "@/lib/db";
import { getServerEnv, isContactEmailConfigured } from "@/lib/env";
import { getRequestMeta, handleApiError, parseJsonBody } from "@/lib/http";
import { contactFormSchema } from "@/lib/validation/schemas";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await parseJsonBody(req, contactFormSchema);
    const meta = getRequestMeta(req);

    if (isDatabaseConfigured()) {
      await enforceRateLimit({
        scope: "contact_form",
        identifier: meta.ip ?? body.email,
        maxRequests: 5,
        windowMs: 15 * 60_000,
      });
    }

    if (!isContactEmailConfigured()) {
      return NextResponse.json(
        {
          error: {
            code: "EMAIL_NOT_CONFIGURED",
            message: "Online message delivery is not configured yet. Please use one of the direct support options on this page.",
          },
        },
        { status: 503 },
      );
    }

    const env = getServerEnv();
    const recipientEmail = env.CONTACT_RECIPIENT_EMAIL || env.BREVO_SENDER_EMAIL!;
    const textContent = [
      `Name: ${body.fullName}`,
      `Email: ${body.email}`,
      `Phone: ${body.phone ?? "Not provided"}`,
      `Subject: ${body.subject}`,
      "",
      body.message,
    ].join("\n");

    let response: Response;
    try {
      response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-key": env.BREVO_API_KEY!,
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          sender: {
            name: env.BREVO_SENDER_NAME,
            email: env.BREVO_SENDER_EMAIL,
          },
          to: [{ email: recipientEmail, name: env.BREVO_SENDER_NAME }],
          replyTo: { email: body.email, name: body.fullName },
          subject: `[FAZCCO Contact] ${body.subject}`,
          textContent,
        }),
      });
    } catch (fetchErr) {
      console.error(
        "[contact] Brevo request error:",
        fetchErr instanceof Error ? fetchErr.name : "unknown",
      );
      return NextResponse.json(
        {
          error: {
            code: "EMAIL_DELIVERY_FAILED",
            message: "We could not deliver your message right now. Please try again later.",
          },
        },
        { status: 502 },
      );
    }

    if (!response.ok) {
      const brevoErr = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
      console.error("[contact] Brevo rejected email:", {
        status: response.status,
        code: brevoErr?.code ?? "unknown",
      });
      return NextResponse.json(
        {
          error: {
            code: "EMAIL_DELIVERY_FAILED",
            message: "We could not deliver your message right now. Please try again later.",
          },
        },
        { status: 502 },
      );
    }

    return NextResponse.json({ ok: true, message: "Thank you. Your message has been sent." }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
