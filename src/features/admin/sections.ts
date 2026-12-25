import { hasAdminPermission, type AdminPermission, type AuthenticatedAdmin } from "@/lib/auth/permissions";

export type AdminSection = {
  slug: string;
  label: string;
  summary: string;
  requiredAnyPermissions: readonly AdminPermission[];
  scope: string[];
};

export const DASHBOARD_PERMISSIONS: readonly AdminPermission[] = ["dashboard:read"];

export const adminSections: AdminSection[] = [
  {
    slug: "orders",
    label: "Orders",
    summary: "View, search and fulfil customer orders.",
    requiredAnyPermissions: ["orders:read"],
    scope: ["Search and filter orders", "Order details, payments and shipping", "Status updates with validated transitions and history", "Internal notes, cancellations, refunds", "Trigger customer notifications"],
  },
  {
    slug: "products",
    label: "Products",
    summary: "Create and manage the catalogue.",
    requiredAnyPermissions: ["products:read"],
    scope: ["Create, edit, publish and delete products", "Optional variants, SKUs, prices and sale prices", "Image gallery with the Cloudinary replace/delete lifecycle", "Categories, featured flag and SEO metadata"],
  },
  {
    slug: "categories",
    label: "Categories",
    summary: "Organise how products are grouped.",
    requiredAnyPermissions: ["categories:write", "products:read"],
    scope: ["Create, edit and delete categories", "Category images and ordering", "Active/inactive status and SEO"],
  },
  {
    slug: "inventory",
    label: "Inventory",
    summary: "Track stock and movements.",
    requiredAnyPermissions: ["inventory:read"],
    scope: ["Stock levels per variant", "Low-stock alerts", "Stock adjustments with movement history"],
  },
  {
    slug: "shipping",
    label: "Shipping",
    summary: "State-wise charges and shipments.",
    requiredAnyPermissions: ["shipping:write"],
    scope: ["State shipping rules, free-shipping thresholds, active status", "Shipment and tracking references", "Provider adapter for future Shiprocket integration"],
  },
  {
    slug: "coupons",
    label: "Coupons",
    summary: "Discounts and promotions.",
    requiredAnyPermissions: ["coupons:write"],
    scope: ["Percentage and fixed discounts", "Minimum order, expiry and usage limits", "Active/inactive status"],
  },
  {
    slug: "media",
    label: "Media",
    summary: "Product and editorial asset library.",
    requiredAnyPermissions: ["products:write", "content:write"],
    scope: ["Browse uploaded media assets", "Alt text and metadata management", "Cloudinary upload/replace/delete lifecycle"],
  },
  {
    slug: "customers",
    label: "Customers",
    summary: "Look up customers and their orders.",
    requiredAnyPermissions: ["customers:read"],
    scope: ["Customer list with search and filters", "Contact details and account status", "Order history"],
  },
  {
    slug: "content",
    label: "Content",
    summary: "Banners, static pages and homepage sections.",
    requiredAnyPermissions: ["content:write"],
    scope: ["Homepage banners and featured products", "Static and policy pages", "Contact information and store settings"],
  },
  {
    slug: "reports",
    label: "Reports",
    summary: "Sales, orders, products, inventory and customers.",
    requiredAnyPermissions: ["reports:read"],
    scope: ["Sales and order reports", "Product performance", "Inventory and customer reports"],
  },
  {
    slug: "administrators",
    label: "Administrators",
    summary: "Manage admin accounts and role assignments.",
    requiredAnyPermissions: ["admins:manage"],
    scope: ["Create and deactivate admin accounts", "Assign RBAC roles", "Revoke active admin sessions"],
  },
  {
    slug: "settings",
    label: "Store Settings",
    summary: "Store, tax, notifications and integrations.",
    requiredAnyPermissions: ["settings:write"],
    scope: ["Store details and configurable tax rules", "Email and WhatsApp notification settings", "Operational preferences"],
  },
];

export function canAccessPermissions(
  admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">,
  requiredAny: readonly AdminPermission[],
): boolean {
  return requiredAny.some((perm) => hasAdminPermission(admin, perm));
}

export function canAccessAdminSection(
  admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">,
  section: AdminSection,
): boolean {
  return canAccessPermissions(admin, section.requiredAnyPermissions);
}

export function getPermittedAdminSections(
  admin: Pick<AuthenticatedAdmin, "roleSlug" | "permissions">,
): AdminSection[] {
  return adminSections.filter((section) => canAccessAdminSection(admin, section));
}
