import { NextResponse } from "next/server";
import { listProducts } from "@/features/products/queries";
import { ValidationError } from "@/lib/errors";
import { handleApiError } from "@/lib/http";
import { productListQuerySchema } from "@/lib/validation/schemas";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const parsed = productListQuerySchema.safeParse({
      category: url.searchParams.get("category") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid query parameters.");
    }

    const result = await listProducts({
      categorySlug: parsed.data.category,
      query: parsed.data.q,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    });

    if (result.status === "unavailable") {
      return NextResponse.json({ error: { code: "DATABASE_UNAVAILABLE", message: result.message } }, { status: 503 });
    }
    if (result.status === "error") {
      return NextResponse.json({ error: { code: "INTERNAL_ERROR", message: result.message } }, { status: 500 });
    }

    return NextResponse.json({ ...result.data, source: result.source });
  } catch (err) {
    return handleApiError(err);
  }
}
