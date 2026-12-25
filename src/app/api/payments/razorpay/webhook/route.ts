import { NextResponse } from "next/server";
import { processRazorpayWebhook } from "@/features/payments/service";
import { handleApiError } from "@/lib/http";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-razorpay-signature");
    const eventIdHeader = req.headers.get("x-razorpay-event-id");

    const result = await processRazorpayWebhook({
      rawBody,
      signature,
      eventIdHeader,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
