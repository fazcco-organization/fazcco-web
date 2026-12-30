"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { StatePanel } from "@/components/shared/states";
import Badge from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/fields";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { adminType } from "@/features/admin/typography";
import CmsPageRenderer from "@/features/cms/components/cms-page-renderer";
import {
  CMS_PAGE_KINDS,
  cmsPageInputSchema,
  type CmsPageDto,
  type CmsPageKind,
  type CmsSection,
} from "@/features/cms/pages";

type SectionDraft = {
  id: string;
  heading: string;
  bodyText: string;
};

type EditorState = {
  mode: "create" | "edit";
  publicId: string | null;
  isSystem: boolean;
  isPublished: boolean;
  publishedAt: string | null;
  slug: string;
  slugTouched: boolean;
  kind: CmsPageKind;
  eyebrow: string;
  title: string;
  intro: string;
  sections: SectionDraft[];
  seoTitle: string;
  seoDescription: string;
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function makeSectionId(): string {
  return `sec-${Math.random().toString(36).slice(2, 8)}`;
}

function sectionsToDraft(sections: CmsSection[]): SectionDraft[] {
  return sections.map((s) => ({
    id: s.id,
    heading: s.heading,
    bodyText: s.body.join("\n\n"),
  }));
}

function draftToSections(drafts: SectionDraft[]): CmsSection[] {
  return drafts.map((d) => ({
    id: d.id,
    heading: d.heading.trim(),
    body: d.bodyText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0),
  }));
}

function createEmptyEditor(): EditorState {
  return {
    mode: "create",
    publicId: null,
    isSystem: false,
    isPublished: false,
    publishedAt: null,
    slug: "",
    slugTouched: false,
    kind: "editorial",
    eyebrow: "",
    title: "",
    intro: "",
    sections: [{ id: makeSectionId(), heading: "", bodyText: "" }],
    seoTitle: "",
    seoDescription: "",
  };
}

function pageToEditor(page: CmsPageDto): EditorState {
  return {
    mode: "edit",
    publicId: page.publicId,
    isSystem: page.isSystem,
    isPublished: page.isPublished,
    publishedAt: page.publishedAt,
    slug: page.slug,
    slugTouched: true,
    kind: page.kind,
    eyebrow: page.eyebrow ?? "",
    title: page.title,
    intro: page.intro ?? "",
    sections:
      page.sections.length > 0
        ? sectionsToDraft(page.sections)
        : [{ id: makeSectionId(), heading: "", bodyText: "" }],
    seoTitle: page.seoTitle ?? "",
    seoDescription: page.seoDescription ?? "",
  };
}

function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default function AdminContentManager({ initialPages }: { initialPages: CmsPageDto[] }) {
  const [pages, setPages] = useState<CmsPageDto[]>(initialPages);
  const [filterKind, setFilterKind] = useState<"all" | CmsPageKind>("all");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [previewPage, setPreviewPage] = useState<{
    eyebrow: string | null;
    title: string;
    intro: string | null;
    sections: CmsSection[];
    isPublished: boolean;
    publishedAt: string | null;
  } | null>(null);

  const [publishConfirm, setPublishConfirm] = useState<{
    page: CmsPageDto;
    nextPublished: boolean;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<CmsPageDto | null>(null);

  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const submittingRef = useRef(false);

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pages.filter((p) => {
      if (filterKind !== "all" && p.kind !== filterKind) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.eyebrow ?? "").toLowerCase().includes(q)
      );
    });
  }, [pages, filterKind, search]);

  function openCreate() {
    setFieldErrors({});
    setErrorMessage(null);
    setStatusMessage(null);
    setEditor(createEmptyEditor());
  }

  function openEdit(page: CmsPageDto) {
    setFieldErrors({});
    setErrorMessage(null);
    setStatusMessage(null);
    setEditor(pageToEditor(page));
  }

  function openPreviewFromEditor(state: EditorState) {
    setPreviewPage({
      eyebrow: state.eyebrow.trim() || null,
      title: state.title.trim() || "Untitled page",
      intro: state.intro.trim() || null,
      sections: draftToSections(state.sections),
      isPublished: state.isPublished,
      publishedAt: state.publishedAt,
    });
  }

  function openPreviewFromList(page: CmsPageDto) {
    setPreviewPage({
      eyebrow: page.eyebrow,
      title: page.title,
      intro: page.intro,
      sections: page.sections,
      isPublished: page.isPublished,
      publishedAt: page.publishedAt,
    });
  }

  async function handleSave(e: FormEvent, publishOverride?: boolean) {
    e.preventDefault();
    if (!editor || submittingRef.current) return;

    const payload = {
      slug: editor.slug,
      kind: editor.kind,
      eyebrow: editor.eyebrow || null,
      title: editor.title,
      intro: editor.intro || null,
      sections: draftToSections(editor.sections),
      seoTitle: editor.seoTitle || null,
      seoDescription: editor.seoDescription || null,
      isPublished: publishOverride ?? editor.isPublished,
    };

    const parsed = cmsPageInputSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      setErrorMessage(parsed.error.issues[0]?.message ?? "Please review the highlighted fields.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const url =
        editor.mode === "create"
          ? "/api/admin/content/pages"
          : `/api/admin/content/pages/${editor.publicId}`;
      const method = editor.mode === "create" ? "POST" : "PATCH";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(data?.error?.message ?? "Failed to save CMS page.");
        return;
      }

      const saved = data.page as CmsPageDto;
      setPages((prev) => {
        const idx = prev.findIndex((p) => p.publicId === saved.publicId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [saved, ...prev];
      });
      setEditor(pageToEditor(saved));
      setFieldErrors({});
      setStatusMessage(
        saved.isPublished
          ? `Saved and published "/${saved.slug}".`
          : `Saved draft for "/${saved.slug}".`,
      );
    } catch {
      setErrorMessage("Network error while saving page.");
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  async function handleConfirmPublish() {
    if (!publishConfirm) return;
    const { page, nextPublished } = publishConfirm;
    setActionBusyId(page.publicId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/admin/content/pages/${page.publicId}/publish`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: nextPublished }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(data?.error?.message ?? "Failed to update publication status.");
        return;
      }

      const updated = data.page as CmsPageDto;
      setPages((prev) => prev.map((p) => (p.publicId === updated.publicId ? updated : p)));
      if (editor?.publicId === updated.publicId) {
        setEditor(pageToEditor(updated));
      }
      setStatusMessage(
        updated.isPublished
          ? `Published "/${updated.slug}".`
          : `Unpublished "/${updated.slug}" — now hidden from visitors.`,
      );
    } catch {
      setErrorMessage("Network error while updating publication status.");
    } finally {
      setActionBusyId(null);
      setPublishConfirm(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteConfirm) return;
    const target = deleteConfirm;
    setActionBusyId(target.publicId);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/admin/content/pages/${target.publicId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(data?.error?.message ?? "Failed to delete page.");
        return;
      }

      setPages((prev) => prev.filter((p) => p.publicId !== target.publicId));
      if (editor?.publicId === target.publicId) {
        setEditor(null);
      }
      setStatusMessage(`Deleted "/${target.slug}".`);
    } catch {
      setErrorMessage("Network error while deleting page.");
    } finally {
      setActionBusyId(null);
      setDeleteConfirm(null);
    }
  }

  function updateSection(idx: number, patch: Partial<SectionDraft>) {
    if (!editor) return;
    setEditor((prev) => {
      if (!prev) return prev;
      const next = [...prev.sections];
      next[idx] = { ...next[idx]!, ...patch };
      return { ...prev, sections: next };
    });
  }

  function moveSection(idx: number, dir: -1 | 1) {
    if (!editor) return;
    const target = idx + dir;
    if (target < 0 || target >= editor.sections.length) return;
    setEditor((prev) => {
      if (!prev) return prev;
      const next = [...prev.sections];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item!);
      return { ...prev, sections: next };
    });
  }

  function removeSection(idx: number) {
    if (!editor || editor.sections.length <= 1) return;
    setEditor((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        sections: prev.sections.filter((_, i) => i !== idx),
      };
    });
  }

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div role="alert" className="border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
          {errorMessage}
        </div>
      )}
      {statusMessage && (
        <div role="status" className="border border-success/40 bg-success/5 px-4 py-3 text-sm text-success">
          {statusMessage}
        </div>
      )}

      {editor ? (
        <form onSubmit={(e) => void handleSave(e)} noValidate className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-ink/20 bg-paper p-4 sm:px-6">
            <div>
              <p className={adminType.eyebrow}>
                {editor.mode === "create" ? "New CMS Page" : `Editing /${editor.slug}`}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-2xl">{editor.title || "Untitled Page"}</h2>
                {editor.isPublished ? (
                  <Badge tone="success" uppercase={false}>Published</Badge>
                ) : (
                  <Badge tone="gold" uppercase={false}>Draft</Badge>
                )}
                {editor.isSystem && <Badge tone="neutral" uppercase={false}>Core Route</Badge>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => openPreviewFromEditor(editor)}
              >
                Preview
              </Button>
              <Button type="button" variant="outline" onClick={() => setEditor(null)}>
                Back to pages
              </Button>
            </div>
          </div>

          <section className="space-y-4 border border-ink/20 bg-paper p-5 sm:p-6">
            <p className={adminType.eyebrow}>Page Details</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                id="cms-title"
                label="Page title"
                required
                value={editor.title}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          title: nextTitle,
                          slug:
                            prev.mode === "create" && !prev.slugTouched
                              ? slugify(nextTitle)
                              : prev.slug,
                        }
                      : prev,
                  );
                }}
                error={fieldErrors.title}
              />
              <TextField
                id="cms-slug"
                label="URL slug"
                required
                disabled={editor.isSystem}
                hint={
                  editor.isSystem
                    ? "Core system route slug cannot be changed."
                    : "Lowercase letters, numbers, and hyphens (e.g. skincare-guide)."
                }
                value={editor.slug}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, slug: e.target.value.toLowerCase(), slugTouched: true } : prev,
                  )
                }
                error={fieldErrors.slug}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                id="cms-kind"
                label="Page type"
                required
                value={editor.kind}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, kind: e.target.value as CmsPageKind } : prev,
                  )
                }
              >
                {CMS_PAGE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k.charAt(0).toUpperCase() + k.slice(1)}
                  </option>
                ))}
              </SelectField>
              <TextField
                id="cms-eyebrow"
                label="Eyebrow label"
                placeholder="Policies, About FAZCCO, Skincare"
                value={editor.eyebrow}
                onChange={(e) =>
                  setEditor((prev) => (prev ? { ...prev, eyebrow: e.target.value } : prev))
                }
                error={fieldErrors.eyebrow}
              />
            </div>

            <TextAreaField
              id="cms-intro"
              label="Introductory summary"
              rows={2}
              placeholder="Optional short intro displayed above the page sections."
              value={editor.intro}
              onChange={(e) =>
                setEditor((prev) => (prev ? { ...prev, intro: e.target.value } : prev))
              }
              error={fieldErrors.intro}
            />
          </section>

          <section className="space-y-4 border border-ink/20 bg-paper p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className={adminType.eyebrow}>Structured Content</p>
                <h3 className="mt-1 font-display text-xl">Sections</h3>
                <p className="text-xs text-ink/70">
                  Separate paragraphs with a blank line. Plain text only — no raw HTML required.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          sections: [
                            ...prev.sections,
                            { id: makeSectionId(), heading: "", bodyText: "" },
                          ],
                        }
                      : prev,
                  )
                }
              >
                + Add section
              </Button>
            </div>

            <div className="space-y-4">
              {editor.sections.map((sec, idx) => (
                <div key={sec.id} className="space-y-3 border border-ink/15 bg-linen/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[.16em] text-olive">
                      Section {idx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-40"
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        disabled={idx === editor.sections.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        className="min-h-9 border border-ink/25 px-2.5 text-xs font-semibold disabled:opacity-40"
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        disabled={editor.sections.length <= 1}
                        onClick={() => removeSection(idx)}
                        className="min-h-9 border border-error/30 px-2.5 text-xs font-semibold text-error disabled:opacity-40"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <TextField
                    id={`sec-heading-${sec.id}`}
                    label="Section heading"
                    required
                    value={sec.heading}
                    onChange={(e) => updateSection(idx, { heading: e.target.value })}
                    error={fieldErrors[`sections.${idx}.heading`]}
                  />
                  <TextAreaField
                    id={`sec-body-${sec.id}`}
                    label="Paragraphs"
                    required
                    rows={4}
                    value={sec.bodyText}
                    onChange={(e) => updateSection(idx, { bodyText: e.target.value })}
                    error={fieldErrors[`sections.${idx}.body`]}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4 border border-ink/20 bg-paper p-5 sm:p-6">
            <p className={adminType.eyebrow}>Search Engine Metadata</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                id="cms-seo-title"
                label="SEO title"
                placeholder="Defaults to page title if blank"
                value={editor.seoTitle}
                onChange={(e) =>
                  setEditor((prev) => (prev ? { ...prev, seoTitle: e.target.value } : prev))
                }
                error={fieldErrors.seoTitle}
              />
              <TextField
                id="cms-seo-desc"
                label="SEO description"
                placeholder="Concise summary for search results"
                value={editor.seoDescription}
                onChange={(e) =>
                  setEditor((prev) => (prev ? { ...prev, seoDescription: e.target.value } : prev))
                }
                error={fieldErrors.seoDescription}
              />
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : editor.isPublished ? "Save published changes" : "Save draft"}
            </Button>
            {!editor.isPublished ? (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={(e) => void handleSave(e as unknown as FormEvent, true)}
              >
                Save &amp; publish
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={(e) => void handleSave(e as unknown as FormEvent, false)}
              >
                Unpublish to draft
              </Button>
            )}
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 border border-ink/20 bg-paper p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              {(["all", ...CMS_PAGE_KINDS] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`min-h-10 border px-3.5 text-xs font-semibold uppercase tracking-[.14em] ${
                    filterKind === k
                      ? "border-olive bg-olive text-white"
                      : "border-ink/25 bg-white/60 text-ink hover:border-ink"
                  }`}
                >
                  {k === "all" ? "All pages" : k}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                aria-label="Search CMS pages"
                placeholder="Search title or slug…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-11 border border-ink/30 bg-white/60 px-3.5 text-sm text-ink placeholder:text-ink/50"
              />
              <Button type="button" onClick={openCreate}>
                New page
              </Button>
            </div>
          </div>

          {filteredPages.length === 0 ? (
            <div className="border border-ink/20 bg-paper">
              <StatePanel
                icon="search"
                typography="sans"
                title="No pages match your filter"
              >
                <p>Try clearing your search or create a new CMS page.</p>
              </StatePanel>
            </div>
          ) : (
            <div className="divide-y divide-ink/15 border border-ink/20 bg-paper">
              {filteredPages.map((page) => {
                const busy = actionBusyId === page.publicId;
                return (
                  <div
                    key={page.publicId}
                    className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-xl text-ink">{page.title}</h2>
                        {page.isPublished ? (
                          <Badge tone="success" uppercase={false}>Published</Badge>
                        ) : (
                          <Badge tone="gold" uppercase={false}>Draft</Badge>
                        )}
                        <Badge tone="neutral" uppercase={false}>{page.kind}</Badge>
                        {page.isSystem && <Badge tone="neutral" uppercase={false}>Core</Badge>}
                      </div>
                      <p className="text-xs text-ink/70">
                        Route: <span className="font-mono">/{page.slug}</span> · Updated{" "}
                        {formatUpdated(page.updatedAt)}
                        {page.updatedByAdminName ? ` by ${page.updatedByAdminName}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => openPreviewFromList(page)}
                      >
                        Preview
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => openEdit(page)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant={page.isPublished ? "outline" : "solid"}
                        disabled={busy}
                        onClick={() =>
                          setPublishConfirm({ page, nextPublished: !page.isPublished })
                        }
                      >
                        {page.isPublished ? "Unpublish" : "Publish"}
                      </Button>
                      {!page.isSystem && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => setDeleteConfirm(page)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={Boolean(previewPage)}
        onClose={() => setPreviewPage(null)}
        title="Page Preview"
        maxWidthClass="max-w-3xl"
      >
        {previewPage && (
          <div className="max-h-[75vh] overflow-y-auto pr-1">
            <CmsPageRenderer
              eyebrow={previewPage.eyebrow}
              title={previewPage.title}
              intro={previewPage.intro}
              sections={previewPage.sections}
              publishedAt={previewPage.publishedAt}
              showDraftNotice={!previewPage.isPublished}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(publishConfirm)}
        onClose={() => setPublishConfirm(null)}
        onConfirm={() => void handleConfirmPublish()}
        title={
          publishConfirm?.nextPublished
            ? `Publish "${publishConfirm.page.title}"?`
            : `Unpublish "${publishConfirm?.page.title}"?`
        }
        description={
          publishConfirm?.nextPublished
            ? `Publishing makes "/${publishConfirm.page.slug}" immediately visible to storefront visitors. Confirm all copy and legal details are accurate.`
            : `Unpublishing hides "/${publishConfirm?.page.slug}" from storefront visitors until published again.`
        }
        confirmLabel={publishConfirm?.nextPublished ? "Publish page" : "Unpublish page"}
        busy={Boolean(publishConfirm && actionBusyId === publishConfirm.page.publicId)}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={`Delete "${deleteConfirm?.title}"?`}
        description={`This permanently removes "/${deleteConfirm?.slug}" and cannot be undone.`}
        confirmLabel="Delete page"
        busy={Boolean(deleteConfirm && actionBusyId === deleteConfirm.publicId)}
      />
    </div>
  );
}
