import Link from "next/link";
import { Breadcrumbs, StatePanel } from "@/components/shared/states";
import Badge, { type BadgeTone } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { canAccessPermissions } from "@/lib/auth/permissions-client";
import type { AdminPermission, AuthenticatedAdmin } from "@/lib/auth/permissions";
import type { OrderStatus, PaymentStatus } from "@/lib/db/schema";
import { formatMoney } from "@/lib/money";
import type { AdminDashboardData } from "./dashboard";
import { getPermittedAdminSections } from "./sections";
import { adminType } from "./typography";

function orderStatusTone(status: OrderStatus): BadgeTone {
  switch (status) {
    case "delivered":
      return "success";
    case "cancelled":
    case "refunded":
      return "error";
    case "pending_payment":
      return "gold";
    case "shipped":
    case "out_for_delivery":
      return "olive";
    default:
      return "neutral";
  }
}

function paymentStatusTone(status: PaymentStatus): BadgeTone {
  switch (status) {
    case "paid":
      return "success";
    case "failed":
    case "refunded":
      return "error";
    case "pending":
      return "gold";
    default:
      return "neutral";
  }
}

function formatStatusLabel(value: string): string {
  const text = value.replaceAll("_", " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function formatOrderDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

const QUICK_ACTIONS: { href: string; label: string; permissions: readonly AdminPermission[] }[] = [
  { href: "/admin/orders", label: "View orders", permissions: ["orders:read"] },
  { href: "/admin/products", label: "View products", permissions: ["products:read"] },
  { href: "/admin/categories", label: "Manage categories", permissions: ["categories:write", "products:read"] },
  { href: "/admin/inventory", label: "Manage inventory", permissions: ["inventory:read"] },
];

export default function AdminDashboardView({
  admin,
  data,
}: {
  admin: Pick<AuthenticatedAdmin, "name" | "roleSlug" | "permissions">;
  data: AdminDashboardData;
}) {
  const orderCards = [
    { label: "Total orders", value: String(data.orders.totalOrders) },
    { label: "Total revenue", value: formatMoney(data.orders.totalRevenuePaise) },
    { label: "Pending orders", value: String(data.orders.pendingOrders) },
    { label: "Processing orders", value: String(data.orders.processingOrders) },
    { label: "Shipped orders", value: String(data.orders.shippedOrders) },
    { label: "Delivered orders", value: String(data.orders.deliveredOrders) },
    { label: "Cancelled orders", value: String(data.orders.cancelledOrders) },
    { label: "Pending payments", value: String(data.orders.pendingPayments) },
  ];

  const inventoryCards = [
    { label: "Active products", value: String(data.inventory.activeProducts) },
    { label: "Available units", value: String(data.inventory.totalUnitsAvailable) },
    { label: "Low-stock products", value: String(data.inventory.lowStockProducts) },
    { label: "Out-of-stock products", value: String(data.inventory.outOfStockProducts) },
  ];

  const quickActions = QUICK_ACTIONS.filter((action) => canAccessPermissions(admin, action.permissions));
  const permittedSections = getPermittedAdminSections(admin);

  return (
    <div className="space-y-10">
      <div>
        <Breadcrumbs items={[{ label: "Dashboard" }]} />
        <h1 className={adminType.pageTitle}>Dashboard</h1>
        <p className={adminType.pageSubtitle}>
          Signed in as <span className="font-semibold text-ink">{admin.name}</span>. Live store overview in INR.
        </p>
      </div>

      {/* A. Order & Revenue Metrics */}
      <section aria-labelledby="orders-metrics-heading">
        <h2 id="orders-metrics-heading" className={`mb-3 ${adminType.sectionHeading}`}>
          Orders &amp; Revenue
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {orderCards.map((card) => (
            <li key={card.label} className="min-w-0 border border-ink/20 bg-paper p-4">
              <p className={adminType.metricLabel}>{card.label}</p>
              <p className={`mt-2.5 ${adminType.metricValue}`}>{card.value}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* B. Inventory Overview */}
      <section aria-labelledby="inventory-overview-heading">
        <h2 id="inventory-overview-heading" className={`mb-3 ${adminType.sectionHeading}`}>
          Inventory Overview
        </h2>
        <ul className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {inventoryCards.map((card) => (
            <li key={card.label} className="min-w-0 border border-ink/20 bg-paper p-4">
              <p className={adminType.metricLabel}>{card.label}</p>
              <p className={`mt-2.5 ${adminType.metricValue}`}>{card.value}</p>
            </li>
          ))}
        </ul>
        {data.inventory.activeProducts === 0 && (
          <div className="mt-3 border border-ink/20 bg-paper px-4 py-3 text-sm text-ink/80">
            No active products in the catalogue yet. Active products and stock counts will appear here once added.
          </div>
        )}
      </section>

      {/* C. Recent Orders */}
      <section aria-labelledby="recent-orders-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="recent-orders-heading" className={adminType.sectionHeading}>
            Recent Orders
          </h2>
          {canAccessPermissions(admin, ["orders:read"]) && (
            <Link href="/admin/orders" className="text-sm font-semibold underline hover:text-olive">
              View all orders
            </Link>
          )}
        </div>

        {data.recentOrders.length === 0 ? (
          <div className="border border-ink/20 bg-paper">
            <StatePanel icon="package" typography="sans" title="No orders yet" className="py-10">
              <p>Customer orders will appear here once checkout orders are placed.</p>
            </StatePanel>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto border border-ink/20 bg-paper md:block">
              <table className={`w-full border-collapse text-left ${adminType.tableBody}`}>
                <thead>
                  <tr className={adminType.tableHeadRow}>
                    <th className="whitespace-nowrap px-4 py-3">Order</th>
                    <th className="whitespace-nowrap px-4 py-3">Date</th>
                    <th className="whitespace-nowrap px-4 py-3">Customer</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Total</th>
                    <th className="whitespace-nowrap px-4 py-3">Payment</th>
                    <th className="whitespace-nowrap px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/10">
                  {data.recentOrders.map((order) => (
                    <tr key={order.orderNumber}>
                      <td className="px-4 py-3 font-semibold">{order.orderNumber}</td>
                      <td className="px-4 py-3 text-ink/80">{formatOrderDate(order.createdAt)}</td>
                      <td className="px-4 py-3">{order.customerDisplayName}</td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">{formatMoney(order.totalPaise)}</td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                          {formatStatusLabel(order.paymentStatus)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={orderStatusTone(order.status)} uppercase={false}>
                          {formatStatusLabel(order.status)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="grid gap-3 md:hidden">
              {data.recentOrders.map((order) => (
                <li key={order.orderNumber} className="border border-ink/20 bg-paper p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{order.orderNumber}</p>
                      <p className={adminType.meta}>{formatOrderDate(order.createdAt)}</p>
                    </div>
                    <p className="text-base font-semibold tabular-nums">{formatMoney(order.totalPaise)}</p>
                  </div>
                  <p className="mt-2 text-sm text-ink/85">{order.customerDisplayName}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge tone={paymentStatusTone(order.paymentStatus)} uppercase={false}>
                      {formatStatusLabel(order.paymentStatus)}
                    </Badge>
                    <Badge tone={orderStatusTone(order.status)} uppercase={false}>
                      {formatStatusLabel(order.status)}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* D. Quick Actions */}
      {quickActions.length > 0 && (
        <section aria-labelledby="quick-actions-heading">
          <h2 id="quick-actions-heading" className={`mb-3 ${adminType.sectionHeading}`}>
            Quick Actions
          </h2>
          <div className="flex flex-wrap gap-3">
            {quickActions.map((action) => (
              <LinkButton key={action.href} href={action.href} variant="outline">
                {action.label}
              </LinkButton>
            ))}
          </div>
        </section>
      )}

      {/* Available Modules */}
      <section aria-labelledby="modules-heading">
        <h2 id="modules-heading" className={`mb-3 ${adminType.sectionHeading}`}>
          Available Modules
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {permittedSections.map((s) => (
            <li key={s.slug}>
              <Link
                href={`/admin/${s.slug}`}
                className="block h-full border border-ink/20 bg-paper p-4 transition-colors hover:border-olive"
              >
                <span className="block font-semibold">{s.label}</span>
                <span className="mt-1 block text-sm text-ink/75">{s.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
