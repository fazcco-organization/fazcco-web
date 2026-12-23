import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const control =
  "block min-h-12 w-full border bg-white/60 px-4 py-3 text-base text-ink placeholder:text-ink/45 focus-visible:outline-olive aria-[invalid=true]:border-error";
const controlBorder = "border-ink/30";

type FieldShell = { id: string; label: string; hint?: string; error?: string; className?: string };

function Shell({ id, label, hint, error, className = "", children, optional }: FieldShell & { children: ReactNode; optional?: boolean }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
        {optional && <span className="ml-1 font-normal text-ink/60">(optional)</span>}
      </label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink/70">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-error">{error}</p>}
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

export function TextField({ id, label, hint, error, className, required, ...rest }: FieldShell & Omit<InputHTMLAttributes<HTMLInputElement>, "id">) {
  return (
    <Shell {...{ id, label, hint, error, className }} optional={!required}>
      <input id={id} name={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} className={`${control} ${controlBorder}`} {...rest} />
    </Shell>
  );
}

export function SelectField({ id, label, hint, error, className, required, children, ...rest }: FieldShell & Omit<SelectHTMLAttributes<HTMLSelectElement>, "id">) {
  return (
    <Shell {...{ id, label, hint, error, className }} optional={!required}>
      <select id={id} name={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} className={`${control} ${controlBorder}`} {...rest}>
        {children}
      </select>
    </Shell>
  );
}

export function TextAreaField({ id, label, hint, error, className, required, ...rest }: FieldShell & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">) {
  return (
    <Shell {...{ id, label, hint, error, className }} optional={!required}>
      <textarea id={id} name={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} rows={5} className={`${control} ${controlBorder}`} {...rest} />
    </Shell>
  );
}

export function CheckboxField({ id, children, ...rest }: { id: string; children: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type">) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-start gap-3 text-sm">
      <input id={id} name={id} type="checkbox" className="mt-0.5 size-5 shrink-0 accent-olive" {...rest} />
      <span>{children}</span>
    </label>
  );
}
