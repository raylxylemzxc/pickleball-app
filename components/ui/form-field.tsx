import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const controlClassName = "mt-2 w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink outline-none transition placeholder:text-booked-text focus:border-accent focus:ring-4 focus:ring-hellblau/20";

export function FormField({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return <label className="block"><span className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink">{label}{required && <span className="ml-1 text-danger">*</span>}{hint && <span className="text-xs font-normal text-muted">{hint}</span>}</span>{children}</label>;
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${controlClassName} ${props.className ?? ""}`.trim()} />;
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${controlClassName} ${props.className ?? ""}`.trim()} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${controlClassName} min-h-28 resize-y ${props.className ?? ""}`.trim()} />;
}
