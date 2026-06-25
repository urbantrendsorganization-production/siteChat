"use client";

/**
 * Login: enter the admin code, derive the auth verifier locally, authenticate,
 * then fetch the wrapped team key and unwrap it in-browser. The raw admin code
 * and the unwrapped key never leave this tab.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api";
import { deriveAuthVerifier, splitAdminCode, unwrapTeamKey } from "@/lib/crypto";
import { useSession } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const { setSession } = useSession();
  const [adminCode, setAdminCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { businessId, secret } = splitAdminCode(adminCode.trim());

      const { salt_auth } = await api.getAuthSalt(businessId);
      const verifier = await deriveAuthVerifier(secret, salt_auth);
      const { token } = await api.authenticate(businessId, verifier);

      const keys = await api.getKeys(businessId, token);
      const teamKeyPair = await unwrapTeamKey(
        secret,
        keys.wrapped_secret_key,
        keys.salt_wrap,
        keys.nonce,
      );

      setSession({ businessId, token, teamKeyPair });
      router.push("/inbox");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Login failed — check your admin code",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-8">
      <h1 className="text-xl font-semibold">Staff login</h1>
      <form onSubmit={login} className="flex flex-col gap-3">
        <label className="text-sm font-medium">Admin code</label>
        <input
          value={adminCode}
          onChange={(e) => setAdminCode(e.target.value)}
          placeholder="{business_id}.{secret}"
          autoComplete="off"
          className="rounded-md border border-zinc-300 p-2 font-mono text-sm"
        />
        <button
          type="submit"
          disabled={busy || !adminCode}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {busy ? "Unlocking… (Argon2id takes a moment)" : "Unlock inbox"}
        </button>
        {error && <p className="break-all text-sm text-red-600">{error}</p>}
      </form>
      <Link href="/recovery" className="text-xs text-blue-600">
        Lost your admin code? Recover with your passphrase
      </Link>
    </main>
  );
}
