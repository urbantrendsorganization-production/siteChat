"use client";

/**
 * A copy-to-clipboard code block for the docs / onboarding snippets. Plain
 * Tailwind to match the rest of the dashboard (no shadcn primitives in use).
 */
import { useState } from "react";

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="relative">
      {label && (
        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500">
          {label}
        </div>
      )}
      <pre className="overflow-x-auto rounded-md bg-zinc-900 p-4 text-sm leading-relaxed text-zinc-100">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={label ? `Copy ${label}` : "Copy code"}
        className="absolute right-2 top-2 rounded bg-zinc-700/80 px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-600"
        style={{ top: label ? "1.75rem" : "0.5rem" }}
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
