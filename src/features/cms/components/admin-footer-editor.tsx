"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/fields";
import { ConfirmDialog } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import {
  siteFooterConfigSchema,
  type FooterLinkGroup,
  type SiteFooterConfig,
} from "@/features/cms/site-config";

export default function AdminFooterEditor({
  initialConfig,
}: {
  initialConfig: SiteFooterConfig;
}) {
  const [savedConfig, setSavedConfig] = useState<SiteFooterConfig>(initialConfig);
  const [config, setConfig] = useState<SiteFooterConfig>(initialConfig);
  const [removeLinkTarget, setRemoveLinkTarget] = useState<{
    groupId: string;
    linkId: string;
    label: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const isDirty = useMemo(
    () => JSON.stringify(config) !== JSON.stringify(savedConfig),
    [config, savedConfig],
  );

  function updateGroup(groupId: string, updater: (g: FooterLinkGroup) => FooterLinkGroup) {
    setConfig((prev) => ({
      ...prev,
      linkGroups: prev.linkGroups.map((g) => (g.id === groupId ? updater(g) : g)),
    }));
    setError(null);
    setStatus(null);
  }

  function moveGroup(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= config.linkGroups.length) return;
    setConfig((prev) => {
      const next = [...prev.linkGroups];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item!);
      return {
        ...prev,
        linkGroups: next.map((g, i) => ({ ...g, sortOrder: i + 1 })),
      };
    });
    setError(null);
    setStatus(null);
  }

  function addLinkToGroup(groupId: string) {
    updateGroup(groupId, (g) => ({
      ...g,
      links: [
        ...g.links,
        {
          id: `${groupId}-${Math.random().toString(36).slice(2, 8)}`,
          label: "New link",
          href: "/products",
          enabled: true,
          isExternal: false,
        },
      ],
    }));
  }

  function confirmRemoveLink() {
    if (!removeLinkTarget) return;
    updateGroup(removeLinkTarget.groupId, (g) => ({
      ...g,
      links: g.links.filter((l) => l.id !== removeLinkTarget.linkId),
    }));
    setRemoveLinkTarget(null);
  }

  async function handleSave() {
    if (submittingRef.current) return;
    const parsed = siteFooterConfigSchema.safeParse(config);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please review footer settings.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setError(null);
    setStatus(null);

    try {
      const res = await fetch("/api/admin/content/footer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not save footer settings.");
        return;
      }

      const saved = json.footer as SiteFooterConfig;
      setSavedConfig(saved);
      setConfig(saved);
      setStatus("Footer configuration saved and storefront cache invalidated.");
    } catch {
      setError("Network error while saving footer settings.");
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
          <p className={adminType.eyebrow}>Footer Configuration</p>
          <p className="text-sm text-ink/75">
            Manage footer copy, link columns, and visibility. Store contact &amp; social URLs are read from{" "}
            <Link href="/admin/settings" className="font-semibold underline">
              Store Settings
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setConfig(savedConfig)}
            >
              Discard changes
            </Button>
          )}
          <Button type="button" disabled={saving || !isDirty} onClick={() => void handleSave()}>
            {saving ? "Saving…" : "Save footer"}
          </Button>
        </div>
      </div>

      <section className="space-y-4 border border-ink/20 bg-paper p-5 sm:p-6">
        <p className={adminType.eyebrow}>Brand &amp; Contact Visibility</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="footer-desc"
            label="Footer description"
            required
            value={config.description}
            onChange={(e) => setConfig((prev) => ({ ...prev, description: e.target.value }))}
          />
          <TextField
            id="footer-copy"
            label="Copyright text"
            required
            value={config.copyrightNote}
            onChange={(e) => setConfig((prev) => ({ ...prev, copyrightNote: e.target.value }))}
          />
        </div>
        <div className="flex flex-wrap gap-6 pt-1">
          <CheckboxField
            id="footer-show-contact"
            checked={config.showContactSection}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, showContactSection: e.target.checked }))
            }
          >
            Show Customer Care contact column (from Store Profile)
          </CheckboxField>
          <CheckboxField
            id="footer-show-social"
            checked={config.showSocialLinks}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, showSocialLinks: e.target.checked }))
            }
          >
            Show social links (when configured in Store Settings)
          </CheckboxField>
        </div>
      </section>

      <div className="space-y-4">
        {config.linkGroups.map((group, gIdx) => (
          <section key={group.id} className="space-y-4 border border-ink/20 bg-paper p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/15 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl">{group.title || "Untitled Group"}</h2>
                {group.enabled ? (
                  <Badge tone="success" uppercase={false}>Visible</Badge>
                ) : (
                  <Badge tone="neutral" uppercase={false}>Hidden</Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={gIdx === 0}
                  onClick={() => moveGroup(gIdx, -1)}
                  className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                >
                  Up
                </button>
                <button
                  type="button"
                  disabled={gIdx === config.linkGroups.length - 1}
                  onClick={() => moveGroup(gIdx, 1)}
                  className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-35"
                >
                  Down
                </button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => addLinkToGroup(group.id)}
                  disabled={group.links.length >= 12}
                >
                  + Add link
                </Button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                id={`fg-title-${group.id}`}
                label="Column heading"
                required
                value={group.title}
                onChange={(e) =>
                  updateGroup(group.id, (g) => ({ ...g, title: e.target.value }))
                }
              />
              <div className="flex items-end pb-2">
                <CheckboxField
                  id={`fg-enabled-${group.id}`}
                  checked={group.enabled}
                  onChange={(e) =>
                    updateGroup(group.id, (g) => ({ ...g, enabled: e.target.checked }))
                  }
                >
                  Show this column in footer
                </CheckboxField>
              </div>
            </div>

            <div className="space-y-3">
              {group.links.map((link) => (
                <div
                  key={link.id}
                  className="grid items-end gap-3 border border-ink/15 bg-linen/40 p-3 sm:grid-cols-[1fr_1fr_auto]"
                >
                  <TextField
                    id={`fl-label-${link.id}`}
                    label="Link label"
                    required
                    value={link.label}
                    onChange={(e) =>
                      updateGroup(group.id, (g) => ({
                        ...g,
                        links: g.links.map((l) =>
                          l.id === link.id ? { ...l, label: e.target.value } : l,
                        ),
                      }))
                    }
                  />
                  <TextField
                    id={`fl-href-${link.id}`}
                    label="Destination URL"
                    required
                    value={link.href}
                    onChange={(e) =>
                      updateGroup(group.id, (g) => ({
                        ...g,
                        links: g.links.map((l) =>
                          l.id === link.id ? { ...l, href: e.target.value } : l,
                        ),
                      }))
                    }
                  />
                  <div className="flex flex-wrap items-center gap-3 pb-1">
                    <CheckboxField
                      id={`fl-enabled-${link.id}`}
                      checked={link.enabled}
                      onChange={(e) =>
                        updateGroup(group.id, (g) => ({
                          ...g,
                          links: g.links.map((l) =>
                            l.id === link.id ? { ...l, enabled: e.target.checked } : l,
                          ),
                        }))
                      }
                    >
                      Visible
                    </CheckboxField>
                    {group.links.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setRemoveLinkTarget({
                            groupId: group.id,
                            linkId: link.id,
                            label: link.label,
                          })
                        }
                        className="min-h-10 border border-error/30 px-2.5 text-xs font-semibold text-error"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(removeLinkTarget)}
        onClose={() => setRemoveLinkTarget(null)}
        onConfirm={confirmRemoveLink}
        title={`Remove "${removeLinkTarget?.label}"?`}
        description="This will remove the link from this footer column once saved."
        confirmLabel="Remove link"
      />
    </div>
  );
}
