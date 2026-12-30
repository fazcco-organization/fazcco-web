/**
 * Centralized Manrope typography tokens for the FAZCCO Admin Panel.
 *
 * Uses the existing `--font-manrope` (`font-sans`) configuration from the root layout.
 * Preserves Cinzel (`font-brand`) exclusively for the FAZCCO brand wordmark.
 */
export const adminType = {
  /** Page-level H1 titles (e.g. Dashboard, Orders, Products). */
  pageTitle: "font-sans text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-ink sm:text-3xl",
  /** Supporting subtitle directly below a page title. */
  pageSubtitle: "mt-1.5 font-sans text-sm font-normal leading-[1.5] text-ink/75",
  /** Subtle section/console eyebrow label (e.g. Admin Console). */
  eyebrow: "font-sans text-xs font-semibold leading-[1.3] tracking-[0.04em] text-olive",
  /** Major section headings (H2). */
  sectionHeading: "font-sans text-lg font-semibold leading-[1.3] tracking-[-0.015em] text-ink sm:text-xl",
  /** Card / subsection headings (H3 or compact H2). */
  cardHeading: "font-sans text-base font-semibold leading-[1.35] tracking-[-0.01em] text-ink sm:text-lg",
  /** Small subsection / audit / group heading. */
  subHeading: "font-sans text-xs font-semibold leading-[1.4] tracking-[0.01em] text-ink/75",
  /** Metric card label (concise, readable, no excessive tracking). */
  metricLabel: "font-sans text-xs font-medium leading-[1.4] tracking-[0.01em] text-ink/70",
  /** Metric card numeric value with tabular alignment. */
  metricValue: "font-sans text-2xl font-semibold leading-[1.15] tracking-[-0.02em] text-ink tabular-nums sm:text-3xl",
  /** Compact metric numeric value (e.g. inline stock counters in modals). */
  metricValueCompact: "font-sans text-lg font-semibold leading-[1.2] tracking-[-0.015em] text-ink tabular-nums sm:text-xl",
  /** Table header row (`<tr>`). */
  tableHeadRow: "border-b border-ink/15 font-sans text-xs font-semibold leading-[1.35] tracking-[0.01em] text-ink/75",
  /** Table body (`<tbody>` / cells). */
  tableBody: "font-sans text-sm font-normal leading-[1.45] text-ink",
  /** Definition list label (`<dt>`). */
  fieldLabelMeta: "font-sans text-xs font-medium leading-[1.4] tracking-[0.01em] text-ink/70",
  /** Small supporting metadata (minimum 12px for readability). */
  meta: "font-sans text-xs font-normal leading-[1.45] text-ink/70",
  /** Emphasized small metadata. */
  metaStrong: "font-sans text-xs font-medium leading-[1.45] text-ink/80",
  /** Modal / dialog heading. */
  modalTitle: "font-sans text-lg font-semibold leading-[1.3] tracking-[-0.015em] text-ink sm:text-xl",
  /** Sidebar navigation item. */
  navItem: "font-sans text-sm font-medium leading-[1.4]",
} as const;
