export type AdminSection = { slug: string; label: string; summary: string; scope: string[] };

export const adminSections: AdminSection[] = [
  { slug: "orders", label: "Orders", summary: "View, search and fulfil customer orders.", scope: ["Search and filter orders", "Order details, payments and shipping", "Status updates with validated transitions and history", "Internal notes, cancellations, refunds", "Trigger customer notifications"] },
  { slug: "products", label: "Products", summary: "Create and manage the catalogue.", scope: ["Create, edit, publish and delete products", "Optional variants, SKUs, prices and sale prices", "Image gallery with the Cloudinary replace/delete lifecycle", "Categories, featured flag and SEO metadata"] },
  { slug: "categories", label: "Categories", summary: "Organise how products are grouped.", scope: ["Create, edit and delete categories", "Category images and ordering", "Active/inactive status and SEO"] },
  { slug: "inventory", label: "Inventory", summary: "Track stock and movements.", scope: ["Stock levels per variant", "Low-stock alerts", "Stock adjustments with movement history"] },
  { slug: "customers", label: "Customers", summary: "Look up customers and their orders.", scope: ["Customer list with search and filters", "Contact details and account status", "Order history"] },
  { slug: "shipping", label: "Shipping", summary: "State-wise charges and shipments.", scope: ["State shipping rules, free-shipping thresholds, active status", "Shipment and tracking references", "Provider adapter for future Shiprocket integration"] },
  { slug: "coupons", label: "Coupons", summary: "Discounts and promotions.", scope: ["Percentage and fixed discounts", "Minimum order, expiry and usage limits", "Active/inactive status"] },
  { slug: "content", label: "Content", summary: "Banners, static pages and homepage sections.", scope: ["Homepage banners and featured products", "Static and policy pages", "Contact information and store settings"] },
  { slug: "reports", label: "Reports", summary: "Sales, orders, products, inventory and customers.", scope: ["Sales and order reports", "Product performance", "Inventory and customer reports"] },
  { slug: "settings", label: "Settings", summary: "Store, tax, notifications and integrations.", scope: ["Store details and configurable tax rules", "Email and WhatsApp notification settings", "Admin users, roles and permissions"] },
];
