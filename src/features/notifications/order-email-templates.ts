import { resolveSiteUrl } from "@/config/site";
import { DEFAULT_STORE_PROFILE } from "@/features/settings/store-profile";
import { formatMoney } from "@/lib/money";

export type OrderEmailTemplateName = "order_confirmed" | "order_shipped" | "order_delivered";

export type OrderEmailItem = {
  productName: string;
  variantLabel: string;
  quantity: number;
  lineTotalPaise: number;
};

export type OrderEmailShippingAddress = {
  fullName: string;
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  stateName: string;
  pincode: string;
};

export type OrderEmailPayload = {
  orderNumber: string;
  orderDateIso: string;
  customerName: string;
  paymentMethod: "cod" | "razorpay";
  currency: string;
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  items: OrderEmailItem[];
  shippingAddress: OrderEmailShippingAddress | null;
  trackingId?: string | null;
  courierName?: string | null;
  trackingUrl?: string | null;
  estimatedDeliveryDate?: string | null;
  siteUrl: string;
  storeProfile?: {
    businessName?: string;
    websiteUrl?: string;
    supportEmail?: string;
    supportPhone?: string;
    businessAddress?: string;
  };
};

export type RenderedOrderEmail = {
  subject: string;
  htmlContent: string;
  textContent: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInr(paise: number): string {
  return formatMoney(paise);
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function buildAbsoluteUrl(siteUrl: string, path: string): string {
  const origin = resolveSiteUrl(siteUrl);
  return new URL(path, origin).toString();
}

export function buildOrderTrackingUrl(siteUrl: string, orderNumber: string): string {
  return buildAbsoluteUrl(siteUrl, `/track-order?order=${encodeURIComponent(orderNumber)}`);
}

function formatAddressLines(addr: OrderEmailShippingAddress | null): string[] {
  if (!addr) return [];
  const lines = [addr.fullName, addr.line1];
  if (addr.line2) lines.push(addr.line2);
  lines.push(`${addr.city}, ${addr.district}`);
  lines.push(`${addr.stateName} - ${addr.pincode}`);
  return lines;
}

function renderItemsHtml(payload: OrderEmailPayload): string {
  const rows = payload.items
    .map((item) => {
      const label = item.variantLabel ? ` (${escapeHtml(item.variantLabel)})` : "";
      return `
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #deded4;font-size:14px;line-height:1.45;color:#29271d;">
            <strong style="font-weight:600;">${escapeHtml(item.productName)}</strong>${label}
            <div style="font-size:12px;color:#5c5848;margin-top:2px;">Qty: ${item.quantity}</div>
          </td>
          <td align="right" style="padding:10px 0;border-bottom:1px solid #deded4;font-size:14px;font-weight:600;color:#29271d;white-space:nowrap;vertical-align:top;">
            ${escapeHtml(formatInr(item.lineTotalPaise))}
          </td>
        </tr>`;
    })
    .join("");

  const summaryRows: string[] = [];
  if (payload.discountPaise > 0) {
    summaryRows.push(`
      <tr>
        <td style="padding:6px 0;font-size:13px;color:#5c5848;">Subtotal</td>
        <td align="right" style="padding:6px 0;font-size:13px;color:#29271d;">${escapeHtml(formatInr(payload.subtotalPaise))}</td>
      </tr>
      <tr>
        <td style="padding:6px 0;font-size:13px;color:#2f5d2b;">Discount</td>
        <td align="right" style="padding:6px 0;font-size:13px;color:#2f5d2b;">-${escapeHtml(formatInr(payload.discountPaise))}</td>
      </tr>`);
  }
  if (payload.shippingPaise > 0) {
    summaryRows.push(`
      <tr>
        <td style="padding:6px 0;font-size:13px;color:#5c5848;">Shipping</td>
        <td align="right" style="padding:6px 0;font-size:13px;color:#29271d;">${escapeHtml(formatInr(payload.shippingPaise))}</td>
      </tr>`);
  }
  if (payload.taxPaise > 0) {
    summaryRows.push(`
      <tr>
        <td style="padding:6px 0;font-size:13px;color:#5c5848;">Tax</td>
        <td align="right" style="padding:6px 0;font-size:13px;color:#29271d;">${escapeHtml(formatInr(payload.taxPaise))}</td>
      </tr>`);
  }

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:8px;">
      ${rows}
      ${summaryRows.join("")}
      <tr>
        <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#29271d;">Total</td>
        <td align="right" style="padding:12px 0 0;font-size:15px;font-weight:700;color:#29271d;white-space:nowrap;">${escapeHtml(formatInr(payload.totalPaise))}</td>
      </tr>
    </table>`;
}

function renderEmailShell(opts: {
  siteUrl: string;
  preheader: string;
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  storeProfile?: OrderEmailPayload["storeProfile"];
}): string {
  const logoUrl = buildAbsoluteUrl(opts.siteUrl, "/images/fazcco-butterfly.png");
  const businessName = opts.storeProfile?.businessName?.trim() || DEFAULT_STORE_PROFILE.businessName;
  const websiteUrl = opts.storeProfile?.websiteUrl?.trim() || DEFAULT_STORE_PROFILE.websiteUrl;
  const supportEmail = opts.storeProfile?.supportEmail?.trim() || DEFAULT_STORE_PROFILE.supportEmail;
  const supportPhone = opts.storeProfile?.supportPhone?.trim() || DEFAULT_STORE_PROFILE.supportPhone;
  const businessAddress = opts.storeProfile?.businessAddress?.trim() || DEFAULT_STORE_PROFILE.businessAddress;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(opts.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8f4eb;color:#29271d;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f4eb;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border:1px solid #deded4;">
          <tr>
            <td align="center" style="padding:28px 28px 20px;border-bottom:1px solid #deded4;background-color:#f8f4eb;">
              <img src="${escapeHtml(logoUrl)}" alt="FAZCCO" width="56" style="display:block;width:56px;height:auto;border:0;margin:0 auto 10px;" />
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;letter-spacing:0.22em;color:#29271d;font-weight:400;">FAZCCO</div>
              <div style="margin-top:10px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#3f4330;font-weight:600;">${escapeHtml(opts.eyebrow)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;font-weight:400;color:#29271d;">${escapeHtml(opts.heading)}</h1>
              ${opts.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px;background-color:#f0e9db;border-top:1px solid #deded4;text-align:center;font-size:12px;line-height:1.5;color:#5c5848;">
              <div style="font-weight:600;color:#29271d;letter-spacing:0.08em;">${escapeHtml(businessName)} SKINCARE</div>
              <div style="margin-top:4px;">Need help with your order? Email <a href="mailto:${escapeHtml(supportEmail)}" style="color:#29271d;text-decoration:underline;">${escapeHtml(supportEmail)}</a> or call <a href="tel:${escapeHtml(supportPhone.replace(/[^\d+]/g, ""))}" style="color:#29271d;text-decoration:underline;">${escapeHtml(supportPhone)}</a>.</div>
              <div style="margin-top:4px;font-size:11px;color:#6f6a58;">${escapeHtml(businessAddress)} · <a href="${escapeHtml(websiteUrl)}" style="color:#5c5848;text-decoration:underline;">${escapeHtml(websiteUrl)}</a></div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderTrackButtonHtml(trackingUrl: string, label = "Track Your Order"): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 16px;">
      <tr>
        <td align="center" style="background-color:#3f4330;">
          <a href="${escapeHtml(trackingUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:12px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#ffffff;text-decoration:none;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:0 0 20px;font-size:12px;line-height:1.5;color:#5c5848;word-break:break-all;">
      Tracking link: <a href="${escapeHtml(trackingUrl)}" style="color:#3f4330;text-decoration:underline;">${escapeHtml(trackingUrl)}</a>
    </p>`;
}

export function renderOrderConfirmedEmail(payload: OrderEmailPayload): RenderedOrderEmail {
  const trackingUrl = buildOrderTrackingUrl(payload.siteUrl, payload.orderNumber);
  const formattedDate = formatOrderDate(payload.orderDateIso);
  const formattedTotal = formatInr(payload.totalPaise);
  const paymentLabel = payload.paymentMethod === "cod" ? "Cash on Delivery (COD)" : "Online Payment (Razorpay)";
  const addressLines = formatAddressLines(payload.shippingAddress);
  const trackingId = payload.trackingId?.trim() || null;

  const subject = `Your FAZCCO Order is Confirmed! — ${payload.orderNumber}`;

  const codReminderHtml =
    payload.paymentMethod === "cod"
      ? `<div style="margin:16px 0;padding:14px 16px;background-color:#f0e9db;border-left:3px solid #a36c17;font-size:13px;line-height:1.5;color:#29271d;">
          <strong>Cash on Delivery Reminder:</strong> Please keep ${escapeHtml(formattedTotal)} ready at the time of delivery.
        </div>`
      : "";

  const trackingInfoHtml = trackingId
    ? `<p style="margin:0 0 8px;font-size:13px;color:#29271d;"><strong>Tracking ID:</strong> ${escapeHtml(trackingId)}</p>`
    : `<p style="margin:0 0 8px;font-size:13px;color:#5c5848;">Your tracking ID will be shared once your order is dispatched.</p>`;

  const addressHtml =
    addressLines.length > 0
      ? `<div style="margin-top:22px;padding-top:18px;border-top:1px solid #deded4;">
          <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#3f4330;margin-bottom:6px;">Shipping Address</div>
          <p style="margin:0;font-size:13px;line-height:1.55;color:#29271d;">${addressLines.map(escapeHtml).join("<br />")}</p>
        </div>`
      : "";

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Dear ${escapeHtml(payload.customerName)},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Thank you for your order with FAZCCO. Your order has been confirmed and is now being prepared with care.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f4eb;border:1px solid #deded4;padding:14px 16px;margin-bottom:18px;">
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order ID</td>
        <td align="right" style="padding:4px 0;font-size:13px;font-weight:600;color:#29271d;">${escapeHtml(payload.orderNumber)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order Date</td>
        <td align="right" style="padding:4px 0;font-size:13px;color:#29271d;">${escapeHtml(formattedDate)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Payment Method</td>
        <td align="right" style="padding:4px 0;font-size:13px;color:#29271d;">${escapeHtml(paymentLabel)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order Total</td>
        <td align="right" style="padding:4px 0;font-size:14px;font-weight:700;color:#29271d;">${escapeHtml(formattedTotal)}</td>
      </tr>
    </table>
    ${codReminderHtml}
    ${trackingInfoHtml}
    ${renderTrackButtonHtml(trackingUrl)}
    <div style="margin-top:20px;padding-top:18px;border-top:1px solid #deded4;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#3f4330;margin-bottom:6px;">Order Summary</div>
      ${renderItemsHtml(payload)}
    </div>
    ${addressHtml}`;

  const textLines = [
    `FAZCCO — Order Confirmed`,
    ``,
    `Dear ${payload.customerName},`,
    `Thank you for your order with FAZCCO. Your order has been confirmed and is now being prepared.`,
    ``,
    `Order ID: ${payload.orderNumber}`,
    `Order Date: ${formattedDate}`,
    `Payment Method: ${paymentLabel}`,
    `Order Total: ${formattedTotal}`,
    ...(payload.paymentMethod === "cod"
      ? [`Cash on Delivery Reminder: Please keep ${formattedTotal} ready at the time of delivery.`]
      : []),
    trackingId ? `Tracking ID: ${trackingId}` : `Your tracking ID will be shared once your order is dispatched.`,
    ``,
    `Items:`,
    ...payload.items.map(
      (i) => `- ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""} x ${i.quantity} — ${formatInr(i.lineTotalPaise)}`,
    ),
    ...(addressLines.length > 0 ? [``, `Shipping Address:`, ...addressLines] : []),
    ``,
    `Track Your Order: ${trackingUrl}`,
  ];

  return {
    subject,
    htmlContent: renderEmailShell({
      siteUrl: payload.siteUrl,
      preheader: `Order ${payload.orderNumber} confirmed (${formattedTotal}).`,
      eyebrow: "Order Confirmed",
      heading: "Your order is confirmed",
      bodyHtml,
      storeProfile: payload.storeProfile,
    }),
    textContent: textLines.join("\n"),
  };
}

export function renderOrderShippedEmail(payload: OrderEmailPayload): RenderedOrderEmail {
  const trackingUrl = buildOrderTrackingUrl(payload.siteUrl, payload.orderNumber);
  const trackingId = payload.trackingId?.trim() || null;
  const courierName = payload.courierName?.trim() || null;
  const courierTrackingUrl = payload.trackingUrl?.trim() || null;
  const eta = payload.estimatedDeliveryDate?.trim() || null;

  const subject = `Your FAZCCO Order Has Been Shipped! — ${payload.orderNumber}`;

  const shipmentRows: string[] = [
    `<tr>
      <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order ID</td>
      <td align="right" style="padding:4px 0;font-size:13px;font-weight:600;color:#29271d;">${escapeHtml(payload.orderNumber)}</td>
    </tr>`,
  ];

  if (courierName) {
    shipmentRows.push(`<tr>
      <td style="padding:4px 0;font-size:13px;color:#5c5848;">Courier</td>
      <td align="right" style="padding:4px 0;font-size:13px;font-weight:600;color:#29271d;">${escapeHtml(courierName)}</td>
    </tr>`);
  }

  if (eta) {
    shipmentRows.push(`<tr>
      <td style="padding:4px 0;font-size:13px;color:#5c5848;">Estimated Delivery</td>
      <td align="right" style="padding:4px 0;font-size:13px;color:#29271d;">${escapeHtml(eta)}</td>
    </tr>`);
  }

  const trackingIdBoxHtml = trackingId
    ? `<div style="margin:0 0 18px;padding:14px 16px;background-color:#f0e9db;border:1px solid #deded4;">
        <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#3f4330;margin-bottom:6px;">Tracking ID (Tap to copy)</div>
        <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:0.06em;color:#29271d;word-break:break-all;">${escapeHtml(trackingId)}</div>
      </div>`
    : `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#5c5848;">Tracking details will be updated on your order tracking page shortly.</p>`;

  const externalLinkHtml = courierTrackingUrl
    ? `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#29271d;">
        Courier tracking link: <a href="${escapeHtml(courierTrackingUrl)}" target="_blank" rel="noopener noreferrer" style="color:#3f4330;font-weight:600;text-decoration:underline;word-break:break-all;">${escapeHtml(courierTrackingUrl)}</a>
      </p>`
    : "";

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Dear ${escapeHtml(payload.customerName)},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Good news—your FAZCCO order has been dispatched and is on its way to you.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f4eb;border:1px solid #deded4;padding:14px 16px;margin-bottom:16px;">
      ${shipmentRows.join("")}
    </table>
    ${trackingIdBoxHtml}
    ${externalLinkHtml}
    ${renderTrackButtonHtml(trackingUrl)}
    <div style="margin-top:20px;padding-top:18px;border-top:1px solid #deded4;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#3f4330;margin-bottom:6px;">Order Summary</div>
      ${renderItemsHtml(payload)}
    </div>`;

  const textLines = [
    `FAZCCO — Order Shipped`,
    ``,
    `Dear ${payload.customerName},`,
    `Good news—your FAZCCO order has been dispatched and is on its way to you.`,
    ``,
    `Order ID: ${payload.orderNumber}`,
    ...(courierName ? [`Courier: ${courierName}`] : []),
    ...(trackingId
      ? [`Tracking ID: ${trackingId}`]
      : [`Tracking details will be updated on your order tracking page shortly.`]),
    ...(courierTrackingUrl ? [`Courier Tracking Link: ${courierTrackingUrl}`] : []),
    ...(eta ? [`Estimated Delivery: ${eta}`] : []),
    ``,
    `Items:`,
    ...payload.items.map(
      (i) => `- ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""} x ${i.quantity} — ${formatInr(i.lineTotalPaise)}`,
    ),
    `Total: ${formatInr(payload.totalPaise)}`,
    ``,
    `Track Your Order: ${trackingUrl}`,
  ];

  return {
    subject,
    htmlContent: renderEmailShell({
      siteUrl: payload.siteUrl,
      preheader: `Your FAZCCO order ${payload.orderNumber} has been shipped.`,
      eyebrow: "Order Shipped",
      heading: "Your order is on the way",
      bodyHtml,
      storeProfile: payload.storeProfile,
    }),
    textContent: textLines.join("\n"),
  };
}

export function renderOrderDeliveredEmail(payload: OrderEmailPayload): RenderedOrderEmail {
  const trackingUrl = buildOrderTrackingUrl(payload.siteUrl, payload.orderNumber);
  const formattedTotal = formatInr(payload.totalPaise);

  const subject = `Your FAZCCO Order Has Been Delivered! — ${payload.orderNumber}`;

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;">Dear ${escapeHtml(payload.customerName)},</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Your FAZCCO order <strong>${escapeHtml(payload.orderNumber)}</strong> has been delivered. We hope you enjoy your skincare ritual.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8f4eb;border:1px solid #deded4;padding:14px 16px;margin-bottom:16px;">
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order ID</td>
        <td align="right" style="padding:4px 0;font-size:13px;font-weight:600;color:#29271d;">${escapeHtml(payload.orderNumber)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#5c5848;">Order Total</td>
        <td align="right" style="padding:4px 0;font-size:14px;font-weight:700;color:#29271d;">${escapeHtml(formattedTotal)}</td>
      </tr>
    </table>
    ${renderTrackButtonHtml(trackingUrl, "View Order Details")}
    <div style="margin-top:20px;padding-top:18px;border-top:1px solid #deded4;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#3f4330;margin-bottom:6px;">Order Summary</div>
      ${renderItemsHtml(payload)}
    </div>
    <p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:#29271d;">Thank you for choosing FAZCCO. If you have any questions about your order, simply reply to this email.</p>`;

  const textLines = [
    `FAZCCO — Order Delivered`,
    ``,
    `Dear ${payload.customerName},`,
    `Your FAZCCO order ${payload.orderNumber} has been delivered. We hope you enjoy your skincare ritual.`,
    ``,
    `Order ID: ${payload.orderNumber}`,
    `Order Total: ${formattedTotal}`,
    ``,
    `Items:`,
    ...payload.items.map(
      (i) => `- ${i.productName}${i.variantLabel ? ` (${i.variantLabel})` : ""} x ${i.quantity} — ${formatInr(i.lineTotalPaise)}`,
    ),
    ``,
    `View Order Details: ${trackingUrl}`,
    ``,
    `Thank you for choosing FAZCCO.`,
  ];

  return {
    subject,
    htmlContent: renderEmailShell({
      siteUrl: payload.siteUrl,
      preheader: `Your FAZCCO order ${payload.orderNumber} has been delivered.`,
      eyebrow: "Order Delivered",
      heading: "Your order has arrived",
      bodyHtml,
      storeProfile: payload.storeProfile,
    }),
    textContent: textLines.join("\n"),
  };
}

export function renderOrderStatusEmail(
  templateName: OrderEmailTemplateName,
  payload: OrderEmailPayload,
): RenderedOrderEmail {
  switch (templateName) {
    case "order_confirmed":
      return renderOrderConfirmedEmail(payload);
    case "order_shipped":
      return renderOrderShippedEmail(payload);
    case "order_delivered":
      return renderOrderDeliveredEmail(payload);
  }
}
