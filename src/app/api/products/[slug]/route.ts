import { NextResponse } from "next/server";
import { getProductBySlug } from "@/features/products/queries";
import { NotFoundError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";

export async function GET(_req: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const result = await getProductBySlug(slug);
    if (result.status === "unavailable") {
      return NextResponse.json({ error: { code: "DATABASE_UNAVAILABLE", message: result.message } }, { status: 503 });
    }
    if (result.status === "error") {
      return NextResponse.json({ error: { code: "INTERNAL_ERROR", message: result.message } }, { status: 500 });
    }
    if (!result.data) {
      throw new NotFoundError("Product not found.");
    }
    return NextResponse.json({ product: result.data, source: result.source });
  } catch (err) {
    return handleApiError(err);
  }
}
