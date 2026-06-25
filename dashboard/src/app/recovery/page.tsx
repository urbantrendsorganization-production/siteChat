"use client";

/**
 * Recovery: lost the admin code, but you still have the recovery passphrase.
 *
 * Flow (everything secret stays in-browser):
 *   1. Prove the passphrase via a recovery verifier (server authorizes a reset).
 *   2. Unwrap the team secret key from the recovery-wrapped copy.
 *   3. Generate a brand-new admin code and re-wrap the team key under it.
 *   4. POST the new admin material; the old admin code stops working.
 *
 * The recovery passphrase itself is unchanged and keeps working.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api";
import {
  deriveRecoveryVerifier,
  isValidRecoveryPhrase,
  rewrapForNewAdminCode,
  unwrapTeamKeyWithRecovery,
} from "@/lib/crypto";
import { useSession } from "@/lib/session";

export default function RecoveryPage() {
  const router = useRouter();
  const { setSession } = useSession();
  const [businessId, setBusinessId] = useState("");
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newAdminCode, setNewAdminCode] = useState<string | null>(null);

  async function recover(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const id = businessId.trim();
      const recoveryPhrase = phrase.trim();
      if (!isValidRecoveryPhrase(recoveryPhrase)) {
        throw new Error("That doesn't look like a valid recovery passphrase.");
      }

      const { salt_recovery_auth } = await api.getRecoverySalt(id);
      const verifier = await deriveRecoveryVerifier(
        recoveryPhrase,
        salt_recovery_auth,
      );
      const recovered = await api.recover(id, verifier);

      const teamKeyPair = await unwrapTeamKeyWithRecovery(
        recoveryPhrase,
        recovered.wrapped_secret_key,
        recovered.salt_wrap,
        recovered.nonce,
      );

      // Rotate to a fresh admin code that wraps the recovered team key. The
      // reset revokes the recovery session and returns a fresh inbox session.
      const { adminSecret, material } = await rewrapForNewAdminCode(
        teamKeyPair.secretKey,
      );
      const { token } = await api.resetAdmin(id, recovered.token, material);

      setSession({ businessId: id, token, teamKeyPair });
      setNewAdminCode(`${id}.${adminSecret}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Recovery failed — check your details",
      );
    } finally {
      setBusy(false);
    }
  }

  if (newAdminCode) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-8">
        <h1 className="text-xl font-semibold">Recovery complete</h1>
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Your <strong>new admin code</strong> is below. The old one no longer
          works. Save this now — it&apos;s shown once. Your recovery passphrase is
          unchanged and still valid.
        </div>
        <div>
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500">
            New admin code
          </div>
          <code className="block break-all rounded-md bg-zinc-100 p-3 text-sm">
            {newAdminCode}
          </code>
          <button
            onClick={() => navigator.clipboard.writeText(newAdminCode)}
            className="mt-1 text-xs text-blue-600"
          >
            Copy
          </button>
        </div>
        <button
          onClick={() => router.push("/inbox")}
          className="self-start rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
        >
          Continue to inbox
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-8">
      <h1 className="text-xl font-semibold">Recover access</h1>
      <p className="text-sm text-zinc-600">
        Enter your business ID and recovery passphrase. We&apos;ll restore your
        team key in this browser and issue a new admin code.
      </p>
      <form onSubmit={recover} className="flex flex-col gap-3">
        <label className="text-sm font-medium">Business ID</label>
        <input
          value={businessId}
          onChange={(e) => setBusinessId(e.target.value)}
          placeholder="business id (the part before the . in your admin code)"
          autoComplete="off"
          className="rounded-md border border-zinc-300 p-2 font-mono text-sm"
        />
        <label className="text-sm font-medium">Recovery passphrase</label>
        <textarea
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          placeholder="your 24-word recovery passphrase"
          rows={3}
          autoComplete="off"
          className="rounded-md border border-zinc-300 p-2 font-mono text-sm"
        />
        <button
          type="submit"
          disabled={busy || !businessId || !phrase}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {busy ? "Recovering… (Argon2id takes a moment)" : "Recover & reset admin code"}
        </button>
        {error && <p className="break-all text-sm text-red-600">{error}</p>}
      </form>
      <Link href="/login" className="text-xs text-blue-600">
        Back to login
      </Link>
    </main>
  );
}
