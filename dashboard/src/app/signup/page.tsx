"use client";

/**
 * Signup: everything is generated in-browser. The admin code and recovery
 * passphrase are shown exactly once and never transmitted — only public keys,
 * wrapped secret-key copies, salts, nonces, and the auth verifier are POSTed.
 */
import Link from "next/link";
import { useState } from "react";

import { CodeBlock } from "@/components/code-block";
import { api, API_URL } from "@/lib/api";
import { generateSignupMaterial } from "@/lib/crypto";

type Created = { adminCode: string; recoveryPhrase: string };

export default function SignupPage() {
  const [created, setCreated] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  async function createBusiness() {
    setBusy(true);
    setError(null);
    try {
      const material = await generateSignupMaterial();
      const { id } = await api.createBusiness(material.payload);
      setCreated({
        adminCode: `${id}.${material.adminSecret}`,
        recoveryPhrase: material.recoveryPhrase,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signup failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-6 p-8 py-16">
      <h1 className="text-xl font-semibold">Create a business</h1>

      {!created && (
        <>
          <p className="text-sm text-zinc-600">
            We&apos;ll generate your team encryption keys, admin code, and recovery
            passphrase entirely in this browser. The server never sees any of
            them.
          </p>
          <button
            onClick={createBusiness}
            disabled={busy}
            className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50"
          >
            {busy ? "Generating… (Argon2id takes a moment)" : "Generate account"}
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </>
      )}

      {created && (
        <div className="flex flex-col gap-4">
          <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Save both of these now. They are shown <strong>once</strong> and are
            never stored by the server. If you lose <strong>both</strong> the
            admin code and the recovery passphrase, your conversation history is
            permanently unreadable.
          </div>

          <Secret label="Admin code" value={created.adminCode} />
          <Secret label="Recovery passphrase" value={created.recoveryPhrase} />

          <Embed businessId={created.adminCode.split(".")[0]} />

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            I have securely saved my admin code and recovery passphrase.
          </label>

          <Link
            href="/login"
            aria-disabled={!acknowledged}
            className={`self-start rounded-md px-4 py-2 text-sm text-white ${
              acknowledged ? "bg-zinc-900" : "pointer-events-none bg-zinc-300"
            }`}
          >
            Continue to login
          </Link>
        </div>
      )}
    </main>
  );
}

/**
 * Post-signup integration snippet, personalized with the public Business ID
 * (the part of the admin code before the first dot). The admin code itself is
 * a secret and deliberately never appears in any embeddable snippet.
 */
function Embed({ businessId }: { businessId: string }) {
  const snippet = `import { ChatWidget } from "@urbantrends/sitechat";

<ChatWidget
  businessId="${businessId}"
  apiUrl="${API_URL}"
/>;`;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-zinc-200 p-4">
      <div>
        <div className="text-sm font-medium">Add the widget to your site</div>
        <p className="mt-1 text-xs text-zinc-500">
          Install the SDK, then drop this in anywhere. It uses your public
          Business ID — safe to ship in your site&apos;s code.
        </p>
      </div>
      <CodeBlock label="Business ID (public)" code={businessId} />
      <CodeBlock label="Install" code="npm install @urbantrends/sitechat" />
      <CodeBlock label="Embed" code={snippet} />
      <Link href="/" className="text-xs text-blue-600 underline">
        Full integration guide →
      </Link>
    </div>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  function copy() {
    navigator.clipboard.writeText(value).then(
      () => {
        setState("copied");
        setTimeout(() => setState("idle"), 1500);
      },
      // These credentials are shown once — surface a failed copy so the user
      // knows to select and copy manually rather than assuming it worked.
      () => setState("failed"),
    );
  }

  return (
    <div>
      <div className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </div>
      <code className="block break-all rounded-md bg-zinc-100 p-3 text-sm">
        {value}
      </code>
      <button
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="mt-1 text-xs text-blue-600"
      >
        <span aria-live="polite">
          {state === "copied"
            ? "Copied"
            : state === "failed"
              ? "Copy failed — select manually"
              : "Copy"}
        </span>
      </button>
    </div>
  );
}
