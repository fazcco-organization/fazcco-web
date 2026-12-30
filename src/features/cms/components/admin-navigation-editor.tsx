"use client";

import { useMemo, useRef, useState } from "react";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/fields";
import { ConfirmDialog } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import {
  ESSENTIAL_NAV_HREFS,
  siteNavigationConfigSchema,
  type NavLinkItem,
  type SiteNavigationConfig,
} from "@/features/cms/site-config";

export default function AdminNavigationEditor({
  initialConfig,
}: {
  initialConfig: SiteNavigationConfig;
}) {
  const [savedConfig, setSavedConfig] = useState<SiteNavigationConfig>(initialConfig);
  const [links, setLinks] = useState<NavLinkItem[]>(() =>
    [...initialConfig.headerLinks].sort((a, b) => a.sortOrder - b.sortOrder),
  );
  const [removeTarget, setRemoveTarget] = useState<NavLinkItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const isDirty = useMemo(
    () => JSON.stringify(links) !== JSON.stringify(savedConfig.headerLinks),
    [links, savedConfig.headerLinks],
  );

  function addLink() {
    setLinks((prev) => [
      ...prev,
      {
        id: `nav-${Math.random().toString(36).slice(2, 8)}`,
        label: "New link",
        href: "/products",
        enabled: true,
        sortOrder: prev.length + 1,
        isExternal: false,
        isEssential: false,
      },
    ]);
    setError(null);
    setStatus(null);
  }

  function updateLink(id: string, patch: Partial<NavLinkItem>) {
    setLinks((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setError(null);
    setStatus(null);
  }

  function moveLink(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= links.length) return;
    setLinks((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return next.map((l, idx) => ({ ...l, sortOrder: idx + 1 }));
    });
    setError(null);
    setStatus(null);
  }

  function confirmRemove() {
    if (!removeTarget) return;
    setLinks((prev) =>
      prev
        .filter((l) => l.id !== removeTarget.id)
        .map((l, idx) => ({ ...l, sortOrder: idx + 1 })),
    );
    setRemoveTarget(null);
  }

  async function handleSave() {
    if (submittingRef.current) return;
    const parsed = siteNavigationConfigSchema.safeParse({ headerLinks: links });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please review navigation links.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setError(null);
    setStatus(null);

    try {
      const res = await fetch("/api/admin/content/navigation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not save navigation.");
        return;
      }

      const saved = json.navigation as SiteNavigationConfig;
      setSavedConfig(saved);
      setLinks(saved.headerLinks);
      setStatus("Header and mobile navigation saved.");
    } catch {
      setError("Network error while saving navigation.");
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}
      {status && (
        <div role="status" className="border border-success/40 bg-success/5 px-4 py-3 text-sm text-success">
          {status}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/20 bg-paper p-4 sm:px-6">
        <div className="space-y-0.5">
          <p className={adminType.eyebrow}>Header &amp; Mobile Navigation</p>
          <p className="text-sm text-ink/75">
            Active links appear in both desktop header and mobile drawer. The essential Catalog link (/products) cannot be removed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={addLink} disabled={links.length >= 12}>
            + Add link
          </Button>
          {isDirty && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setLinks(savedConfig.headerLinks)}
            >
              Discard changes
            </Button>
          )}
          <Button type="button" disabled={saving || !isDirty} onClick={() => void handleSave()}>
            {saving ? "Saving…" : "Save navigation"}
          </Button>
        </div>
      </div>

      <div className="space-y-4">
        {links.map((item, idx) => {
          const isEssential = item.isEssential || ESSENTIAL_NAV_HREFS.has(item.href);
          return (
            <div
              key={item.id}
              className="space-y-4 border border-ink/20 bg-paper p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[.14em] text-olive">
                    Link #{idx + 1}
                  </span>
                  {item.enabled ? (
                    <Badge tone="success" uppercase={false}>Enabled</Badge>
                  ) : (
                    <Badge tone="neutral" uppercase={false}>Hidden</Badge>
                  )}
                  {isEssential && <Badge tone="gold" uppercase={false}>Essential</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLink(idx, -1)}
                    className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    disabled={idx === links.length - 1}
                    onClick={() => moveLink(idx, 1)}
                    className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                  >
                    Down
                  </button>
                  {!isEssential && (
                    <button
                      type="button"
                      onClick={() => setRemoveTarget(item)}
                      className="min-h-9 border border-error/30 px-2.5 text-xs font-semibold text-error"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id={`nav-label-${item.id}`}
                  label="Label"
                  required
                  value={item.label}
                  onChange={(e) => updateLink(item.id, { label: e.target.value })}
                />
                <TextField
                  id={`nav-href-${item.id}`}
                  label="Destination URL"
                  required
                  disabled={isEssential}
                  value={item.href}
                  onChange={(e) => updateLink(item.id, { href: e.target.value })}
                />
              </div>

              <div className="flex flex-wrap gap-6">
                <CheckboxField
                  id={`nav-enabled-${item.id}`}
                  checked={item.enabled}
                  disabled={isEssential}
                  onChange={(e) => updateLink(item.id, { enabled: e.target.checked })}
                >
                  Visible in header &amp; mobile menu
                </CheckboxField>
                <CheckboxField
                  id={`nav-ext-${item.id}`}
                  checked={item.isExternal}
                  onChange={(e) => updateLink(item.id, { isExternal: e.target.checked })}
                >
                  Open in new tab (external link)
                </CheckboxField>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={confirmRemove}
        title={`Remove "${removeTarget?.label}"?`}
        description="This will remove the link from header and mobile navigation once saved."
        confirmLabel="Remove link"
      />
    </div>
  );
}
