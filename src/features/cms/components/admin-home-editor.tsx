"use client";

import { useMemo, useRef, useState } from "react";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextAreaField, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import HomeSectionsRenderer from "@/features/cms/components/home-sections-renderer";
import {
  homeSectionsConfigSchema,
  type HomeSection,
  type HomeSectionsConfig,
} from "@/features/cms/site-config";
import MediaPickerModal from "@/features/media/components/media-picker-modal";

type ImageTarget =
  | { kind: "hero" }
  | { kind: "story" }
  | { kind: "care-tile"; index: number }
  | { kind: "care-bottom" }
  | { kind: "range-primary" }
  | { kind: "range-secondary" }
  | { kind: "ingredients-fg" }
  | { kind: "ingredients-bg" }
  | { kind: "routine-tile"; index: number }
  | { kind: "recommended-bg" }
  | { kind: "philosophy-bg" };

export default function AdminHomeEditor({
  initialConfig,
}: {
  initialConfig: HomeSectionsConfig;
}) {
  const [savedConfig, setSavedConfig] = useState<HomeSectionsConfig>(initialConfig);
  const [sections, setSections] = useState<HomeSection[]>(() =>
    [...initialConfig.sections].sort((a, b) => a.sortOrder - b.sortOrder),
  );
  const [selectedId, setSelectedId] = useState<HomeSection["id"]>(
    initialConfig.sections[0]?.id ?? "hero",
  );
  const [pickerTarget, setPickerTarget] = useState<ImageTarget | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const isDirty = useMemo(
    () => JSON.stringify(sections) !== JSON.stringify(savedConfig.sections),
    [sections, savedConfig.sections],
  );

  const selected = sections.find((s) => s.id === selectedId) ?? sections[0]!;

  function updateSection(id: HomeSection["id"], updater: (prev: HomeSection) => HomeSection) {
    setSections((prev) => prev.map((s) => (s.id === id ? updater(s) : s)));
    setError(null);
    setStatus(null);
  }

  function moveSection(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return next.map((s, idx) => ({ ...s, sortOrder: idx + 1 }));
    });
    setError(null);
    setStatus(null);
  }

  function applyPickedImage(url: string, altText: string | null) {
    if (!pickerTarget) return;
    const alt = altText ?? "";
    switch (pickerTarget.kind) {
      case "hero":
        updateSection("hero", (s) =>
          s.type === "hero" ? { ...s, imageUrl: url, imageAlt: alt || s.imageAlt } : s,
        );
        break;
      case "story":
        updateSection("story", (s) =>
          s.type === "story" ? { ...s, imageUrl: url, imageAlt: alt || s.imageAlt } : s,
        );
        break;
      case "care-tile":
        updateSection("care", (s) => {
          if (s.type !== "care") return s;
          const tiles = [...s.leftTiles];
          tiles[pickerTarget.index] = {
            ...tiles[pickerTarget.index]!,
            imageUrl: url,
            imageAlt: alt || tiles[pickerTarget.index]!.imageAlt,
          };
          return { ...s, leftTiles: tiles };
        });
        break;
      case "care-bottom":
        updateSection("care", (s) =>
          s.type === "care" ? { ...s, bottomImageUrl: url, bottomImageAlt: alt || s.bottomImageAlt } : s,
        );
        break;
      case "range-primary":
        updateSection("range", (s) =>
          s.type === "range" ? { ...s, primaryImageUrl: url, primaryImageAlt: alt || s.primaryImageAlt } : s,
        );
        break;
      case "range-secondary":
        updateSection("range", (s) =>
          s.type === "range"
            ? { ...s, secondaryImageUrl: url, secondaryImageAlt: alt || s.secondaryImageAlt }
            : s,
        );
        break;
      case "ingredients-fg":
        updateSection("ingredients", (s) =>
          s.type === "ingredients"
            ? { ...s, foregroundImageUrl: url, foregroundImageAlt: alt || s.foregroundImageAlt }
            : s,
        );
        break;
      case "ingredients-bg":
        updateSection("ingredients", (s) =>
          s.type === "ingredients" ? { ...s, backgroundImageUrl: url } : s,
        );
        break;
      case "routine-tile":
        updateSection("routine", (s) => {
          if (s.type !== "routine") return s;
          const tiles = [...s.tiles];
          tiles[pickerTarget.index] = { ...tiles[pickerTarget.index]!, imageUrl: url };
          return { ...s, tiles };
        });
        break;
      case "recommended-bg":
        updateSection("recommended", (s) =>
          s.type === "recommended" ? { ...s, backgroundImageUrl: url } : s,
        );
        break;
      case "philosophy-bg":
        updateSection("philosophy", (s) =>
          s.type === "philosophy" ? { ...s, backgroundImageUrl: url } : s,
        );
        break;
    }
    setPickerTarget(null);
  }

  async function handleSave() {
    if (submittingRef.current) return;
    const parsed = homeSectionsConfigSchema.safeParse({ sections });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid homepage configuration.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setError(null);
    setStatus(null);

    try {
      const res = await fetch("/api/admin/content/home", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not save homepage sections.");
        return;
      }

      const saved = json.homeSections as HomeSectionsConfig;
      setSavedConfig(saved);
      setSections(saved.sections);
      setStatus("Homepage configuration saved and live cache invalidated.");
    } catch {
      setError("Network error while saving homepage configuration.");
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
          <p className={adminType.eyebrow}>Homepage Sections</p>
          <p className="text-sm text-ink/75">
            Reorder sections, toggle visibility, edit copy/CTAs, and choose Cloudinary media.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => setPreviewOpen(true)}>
            Preview homepage
          </Button>
          {isDirty && (
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setSections(savedConfig.sections)}
            >
              Discard changes
            </Button>
          )}
          <Button type="button" disabled={saving || !isDirty} onClick={() => void handleSave()}>
            {saving ? "Saving…" : "Save homepage"}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[0.95fr_1.45fr]">
        <aside aria-label="Homepage sections list" className="divide-y divide-ink/15 border border-ink/20 bg-paper">
          {sections.map((sec, idx) => {
            const active = sec.id === selected.id;
            return (
              <div
                key={sec.id}
                className={`flex items-center justify-between gap-3 p-3.5 ${
                  active ? "bg-linen/80" : "bg-paper"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(sec.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">{sec.label}</span>
                    {sec.enabled ? (
                      <Badge tone="success" uppercase={false}>Visible</Badge>
                    ) : (
                      <Badge tone="neutral" uppercase={false}>Hidden</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-ink/60">Order #{sec.sortOrder}</p>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Move ${sec.label} up`}
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    className="min-h-9 border border-ink/25 px-2 text-xs font-semibold disabled:opacity-35"
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${sec.label} down`}
                    disabled={idx === sections.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    className="min-h-9 border border-ink/25 px-2 text-xs font-semibold disabled:opacity-35"
                  >
                    Down
                  </button>
                </div>
              </div>
            );
          })}
        </aside>

        <section className="space-y-5 border border-ink/20 bg-paper p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/15 pb-4">
            <div>
              <p className={adminType.eyebrow}>Section Editor</p>
              <h2 className="mt-1 font-display text-2xl">{selected.label}</h2>
            </div>
            <CheckboxField
              id={`sec-enabled-${selected.id}`}
              checked={selected.enabled}
              onChange={(e) =>
                updateSection(selected.id, (s) => ({ ...s, enabled: e.target.checked }))
              }
            >
              Show this section on homepage
            </CheckboxField>
          </div>

          {selected.type === "hero" && (
            <div className="space-y-4">
              <TextField
                id="hero-title-input"
                label="Hero display title"
                required
                value={selected.title}
                onChange={(e) =>
                  updateSection("hero", (s) =>
                    s.type === "hero" ? { ...s, title: e.target.value } : s,
                  )
                }
              />
              <div className="space-y-2">
                <TextField
                  id="hero-img-input"
                  label="Hero background image URL"
                  required
                  value={selected.imageUrl}
                  onChange={(e) =>
                    updateSection("hero", (s) =>
                      s.type === "hero" ? { ...s, imageUrl: e.target.value } : s,
                    )
                  }
                />
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "hero" })}>
                  Choose from Media Library
                </Button>
              </div>
            </div>
          )}

          {selected.type === "story" && (
            <div className="space-y-4">
              <TextField
                id="story-heading"
                label="Heading"
                required
                value={selected.heading}
                onChange={(e) =>
                  updateSection("story", (s) =>
                    s.type === "story" ? { ...s, heading: e.target.value } : s,
                  )
                }
              />
              <TextAreaField
                id="story-paragraphs"
                label="Paragraphs (separate with a blank line)"
                required
                rows={4}
                value={selected.paragraphs.join("\n\n")}
                onChange={(e) =>
                  updateSection("story", (s) =>
                    s.type === "story"
                      ? {
                          ...s,
                          paragraphs: e.target.value
                            .split(/\n\s*\n/)
                            .map((p) => p.trim())
                            .filter(Boolean),
                        }
                      : s,
                  )
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="story-cta-label"
                  label="CTA label"
                  required
                  value={selected.ctaLabel}
                  onChange={(e) =>
                    updateSection("story", (s) =>
                      s.type === "story" ? { ...s, ctaLabel: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="story-cta-href"
                  label="CTA destination"
                  required
                  value={selected.ctaHref}
                  onChange={(e) =>
                    updateSection("story", (s) =>
                      s.type === "story" ? { ...s, ctaHref: e.target.value } : s,
                    )
                  }
                />
              </div>
              <div className="space-y-2">
                <TextField
                  id="story-image-url"
                  label="Story image URL"
                  required
                  value={selected.imageUrl}
                  onChange={(e) =>
                    updateSection("story", (s) =>
                      s.type === "story" ? { ...s, imageUrl: e.target.value } : s,
                    )
                  }
                />
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "story" })}>
                  Choose from Media Library
                </Button>
              </div>
            </div>
          )}

          {selected.type === "care" && (
            <div className="space-y-4">
              <TextField
                id="care-heading"
                label="Heading"
                required
                value={selected.heading}
                onChange={(e) =>
                  updateSection("care", (s) =>
                    s.type === "care" ? { ...s, heading: e.target.value } : s,
                  )
                }
              />
              <TextAreaField
                id="care-desc"
                label="Description"
                required
                rows={3}
                value={selected.description}
                onChange={(e) =>
                  updateSection("care", (s) =>
                    s.type === "care" ? { ...s, description: e.target.value } : s,
                  )
                }
              />
              {selected.leftTiles.map((tile, idx) => (
                <div key={`care-tile-${idx}`} className="space-y-2 border border-ink/15 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[.14em] text-olive">
                    Photo Tile {idx + 1}
                  </p>
                  <TextField
                    id={`care-tile-href-${idx}`}
                    label="Destination URL"
                    required
                    value={tile.href}
                    onChange={(e) =>
                      updateSection("care", (s) => {
                        if (s.type !== "care") return s;
                        const next = [...s.leftTiles];
                        next[idx] = { ...next[idx]!, href: e.target.value };
                        return { ...s, leftTiles: next };
                      })
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPickerTarget({ kind: "care-tile", index: idx })}
                  >
                    Choose Tile {idx + 1} Image
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "care-bottom" })}>
                Choose Bottom Strip Image
              </Button>
            </div>
          )}

          {selected.type === "range" && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="range-heading"
                  label="Heading"
                  required
                  value={selected.heading}
                  onChange={(e) =>
                    updateSection("range", (s) =>
                      s.type === "range" ? { ...s, heading: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="range-watermark"
                  label="Watermark word"
                  required
                  value={selected.watermarkText}
                  onChange={(e) =>
                    updateSection("range", (s) =>
                      s.type === "range" ? { ...s, watermarkText: e.target.value } : s,
                    )
                  }
                />
              </div>
              <TextField
                id="range-subtitle"
                label="Subtitle"
                required
                value={selected.subtitle}
                onChange={(e) =>
                  updateSection("range", (s) =>
                    s.type === "range" ? { ...s, subtitle: e.target.value } : s,
                  )
                }
              />
              <TextAreaField
                id="range-desc"
                label="Description"
                required
                rows={3}
                value={selected.description}
                onChange={(e) =>
                  updateSection("range", (s) =>
                    s.type === "range" ? { ...s, description: e.target.value } : s,
                  )
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="range-cta-label"
                  label="CTA label"
                  required
                  value={selected.ctaLabel}
                  onChange={(e) =>
                    updateSection("range", (s) =>
                      s.type === "range" ? { ...s, ctaLabel: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="range-cta-href"
                  label="CTA destination"
                  required
                  value={selected.ctaHref}
                  onChange={(e) =>
                    updateSection("range", (s) =>
                      s.type === "range" ? { ...s, ctaHref: e.target.value } : s,
                    )
                  }
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "range-primary" })}>
                  Choose Primary Image
                </Button>
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "range-secondary" })}>
                  Choose Secondary Image
                </Button>
              </div>
            </div>
          )}

          {selected.type === "ingredients" && (
            <div className="space-y-4">
              <TextField
                id="ing-heading"
                label="Heading"
                required
                value={selected.heading}
                onChange={(e) =>
                  updateSection("ingredients", (s) =>
                    s.type === "ingredients" ? { ...s, heading: e.target.value } : s,
                  )
                }
              />
              <TextAreaField
                id="ing-desc"
                label="Description"
                required
                rows={3}
                value={selected.description}
                onChange={(e) =>
                  updateSection("ingredients", (s) =>
                    s.type === "ingredients" ? { ...s, description: e.target.value } : s,
                  )
                }
              />
              <TextField
                id="ing-badges"
                label="Ingredient pills (comma-separated, up to 3)"
                required
                value={selected.badges.join(", ")}
                onChange={(e) =>
                  updateSection("ingredients", (s) =>
                    s.type === "ingredients"
                      ? {
                          ...s,
                          badges: e.target.value
                            .split(",")
                            .map((b) => b.trim())
                            .filter(Boolean)
                            .slice(0, 3),
                        }
                      : s,
                  )
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="ing-cta-label"
                  label="CTA label"
                  required
                  value={selected.ctaLabel}
                  onChange={(e) =>
                    updateSection("ingredients", (s) =>
                      s.type === "ingredients" ? { ...s, ctaLabel: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="ing-cta-href"
                  label="CTA destination"
                  required
                  value={selected.ctaHref}
                  onChange={(e) =>
                    updateSection("ingredients", (s) =>
                      s.type === "ingredients" ? { ...s, ctaHref: e.target.value } : s,
                    )
                  }
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "ingredients-fg" })}>
                  Choose Foreground Image
                </Button>
                <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "ingredients-bg" })}>
                  Choose Background Image
                </Button>
              </div>
            </div>
          )}

          {selected.type === "routine" && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="routine-l1"
                  label="Editorial line 1"
                  required
                  value={selected.editorialLine1}
                  onChange={(e) =>
                    updateSection("routine", (s) =>
                      s.type === "routine" ? { ...s, editorialLine1: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="routine-l2"
                  label="Editorial line 2"
                  required
                  value={selected.editorialLine2}
                  onChange={(e) =>
                    updateSection("routine", (s) =>
                      s.type === "routine" ? { ...s, editorialLine2: e.target.value } : s,
                    )
                  }
                />
              </div>
              <TextField
                id="routine-heading"
                label="Section heading"
                required
                value={selected.heading}
                onChange={(e) =>
                  updateSection("routine", (s) =>
                    s.type === "routine" ? { ...s, heading: e.target.value } : s,
                  )
                }
              />
              <TextAreaField
                id="routine-desc"
                label="Description"
                required
                rows={3}
                value={selected.description}
                onChange={(e) =>
                  updateSection("routine", (s) =>
                    s.type === "routine" ? { ...s, description: e.target.value } : s,
                  )
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  id="routine-cta-label"
                  label="CTA label"
                  required
                  value={selected.ctaLabel}
                  onChange={(e) =>
                    updateSection("routine", (s) =>
                      s.type === "routine" ? { ...s, ctaLabel: e.target.value } : s,
                    )
                  }
                />
                <TextField
                  id="routine-cta-href"
                  label="CTA destination"
                  required
                  value={selected.ctaHref}
                  onChange={(e) =>
                    updateSection("routine", (s) =>
                      s.type === "routine" ? { ...s, ctaHref: e.target.value } : s,
                    )
                  }
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {selected.tiles.map((tile, idx) => (
                  <div key={`routine-tile-${idx}`} className="space-y-2 border border-ink/15 p-3">
                    <TextField
                      id={`rt-name-${idx}`}
                      label={`Step ${idx + 1} label`}
                      required
                      value={tile.name}
                      onChange={(e) =>
                        updateSection("routine", (s) => {
                          if (s.type !== "routine") return s;
                          const next = [...s.tiles];
                          next[idx] = { ...next[idx]!, name: e.target.value };
                          return { ...s, tiles: next };
                        })
                      }
                    />
                    <TextField
                      id={`rt-href-${idx}`}
                      label="Destination URL"
                      required
                      value={tile.href}
                      onChange={(e) =>
                        updateSection("routine", (s) => {
                          if (s.type !== "routine") return s;
                          const next = [...s.tiles];
                          next[idx] = { ...next[idx]!, href: e.target.value };
                          return { ...s, tiles: next };
                        })
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setPickerTarget({ kind: "routine-tile", index: idx })}
                    >
                      Choose Step {idx + 1} Image
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selected.type === "recommended" && (
            <div className="space-y-4">
              <TextField
                id="rec-title"
                label="Shelf title"
                required
                value={selected.title}
                onChange={(e) =>
                  updateSection("recommended", (s) =>
                    s.type === "recommended" ? { ...s, title: e.target.value } : s,
                  )
                }
              />
              <TextField
                id="rec-intro"
                label="Intro line"
                required
                value={selected.intro}
                onChange={(e) =>
                  updateSection("recommended", (s) =>
                    s.type === "recommended" ? { ...s, intro: e.target.value } : s,
                  )
                }
              />
              <TextField
                id="rec-max"
                label="Maximum featured products (1–16)"
                type="number"
                min={1}
                max={16}
                required
                value={String(selected.maxItems)}
                onChange={(e) =>
                  updateSection("recommended", (s) =>
                    s.type === "recommended"
                      ? { ...s, maxItems: Math.max(1, Math.min(16, Number(e.target.value) || 8)) }
                      : s,
                  )
                }
              />
              <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "recommended-bg" })}>
                Choose Background Image
              </Button>
            </div>
          )}

          {selected.type === "philosophy" && (
            <div className="space-y-4">
              <TextField
                id="phil-heading"
                label="Heading"
                required
                value={selected.heading}
                onChange={(e) =>
                  updateSection("philosophy", (s) =>
                    s.type === "philosophy" ? { ...s, heading: e.target.value } : s,
                  )
                }
              />
              <TextField
                id="phil-subtitle"
                label="Subtitle"
                required
                value={selected.subtitle}
                onChange={(e) =>
                  updateSection("philosophy", (s) =>
                    s.type === "philosophy" ? { ...s, subtitle: e.target.value } : s,
                  )
                }
              />
              <Button type="button" variant="outline" onClick={() => setPickerTarget({ kind: "philosophy-bg" })}>
                Choose Background Image
              </Button>
            </div>
          )}
        </section>
      </div>

      <MediaPickerModal
        open={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        onSelect={(asset) => applyPickedImage(asset.secureUrl, asset.altText)}
        canUpload
        title="Choose Homepage Section Image"
      />

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Homepage Preview"
        maxWidthClass="max-w-5xl"
      >
        <div className="max-h-[75vh] overflow-y-auto border border-ink/15">
          <HomeSectionsRenderer
            sections={sections}
            featured={{ status: "ok", data: [] }}
            isPreview
          />
        </div>
      </Modal>
    </div>
  );
}
