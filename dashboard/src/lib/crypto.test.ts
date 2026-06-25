import sodium from "libsodium-wrappers-sumo";
import { describe, expect, it } from "vitest";

import {
  deriveAuthVerifier,
  deriveRecoveryVerifier,
  generateSignupMaterial,
  openSealed,
  ready,
  rewrapForNewAdminCode,
  sealTo,
  splitAdminCode,
  unwrapTeamKey,
  unwrapTeamKeyWithRecovery,
} from "./crypto";

describe("admin-code crypto contract", () => {
  it("unwraps the team key with the admin secret and recovers its public key", async () => {
    const m = await generateSignupMaterial();

    const team = await unwrapTeamKey(
      m.adminSecret,
      m.payload.wrapped_secret_key_admin,
      m.payload.salt_wrap_admin,
      m.payload.nonce_admin,
    );
    // The recovered public key must match what was registered server-side.
    expect(team.publicKey).toBe(m.payload.team_public_key);
  });

  it("re-derives the same auth verifier the server stored", async () => {
    const m = await generateSignupMaterial();
    const verifier = await deriveAuthVerifier(m.adminSecret, m.payload.salt_auth);
    expect(verifier).toBe(m.payload.auth_verifier);
  });

  it("fails to unwrap with the wrong secret (MAC check)", async () => {
    const m = await generateSignupMaterial();
    await expect(
      unwrapTeamKey(
        "wrong-secret",
        m.payload.wrapped_secret_key_admin,
        m.payload.salt_wrap_admin,
        m.payload.nonce_admin,
      ),
    ).rejects.toThrow();
  });

  it("recovers the same team key via the recovery passphrase", async () => {
    const m = await generateSignupMaterial();
    const team = await unwrapTeamKeyWithRecovery(
      m.recoveryPhrase,
      m.payload.wrapped_secret_key_recovery,
      m.payload.salt_wrap_recovery,
      m.payload.nonce_recovery,
    );
    expect(team.publicKey).toBe(m.payload.team_public_key);
  });

  it("rejects a wrong recovery passphrase", async () => {
    const m = await generateSignupMaterial();
    await expect(
      unwrapTeamKeyWithRecovery(
        "wrong words here",
        m.payload.wrapped_secret_key_recovery,
        m.payload.salt_wrap_recovery,
        m.payload.nonce_recovery,
      ),
    ).rejects.toThrow();
  });

  it("re-derives the same recovery verifier the server stored", async () => {
    const m = await generateSignupMaterial();
    const verifier = await deriveRecoveryVerifier(
      m.recoveryPhrase,
      m.payload.salt_recovery_auth,
    );
    expect(verifier).toBe(m.payload.recovery_auth_verifier);
  });

  it("rotates to a new admin code that unwraps the same team key", async () => {
    const m = await generateSignupMaterial();
    // Recover the team secret via the recovery passphrase.
    const team = await unwrapTeamKeyWithRecovery(
      m.recoveryPhrase,
      m.payload.wrapped_secret_key_recovery,
      m.payload.salt_wrap_recovery,
      m.payload.nonce_recovery,
    );
    // Build a fresh admin code wrapping that recovered key.
    const { adminSecret, material } = await rewrapForNewAdminCode(team.secretKey);
    // The new admin secret must unwrap to the same public key.
    const rotated = await unwrapTeamKey(
      adminSecret,
      material.wrapped_secret_key_admin,
      material.salt_wrap_admin,
      material.nonce_admin,
    );
    expect(rotated.publicKey).toBe(m.payload.team_public_key);
    // And the new admin secret must reproduce the new auth verifier.
    const verifier = await deriveAuthVerifier(adminSecret, material.salt_auth);
    expect(verifier).toBe(material.auth_verifier);
  });

  it("splits an admin code on the first dot only", () => {
    const { businessId, secret } = splitAdminCode("the-id.a.b.c");
    expect(businessId).toBe("the-id");
    expect(secret).toBe("a.b.c");
  });
});

describe("sealed-box message round-trip", () => {
  it("visitor -> staff and staff -> visitor", async () => {
    await ready();
    const m = await generateSignupMaterial();
    const team = await unwrapTeamKey(
      m.adminSecret,
      m.payload.wrapped_secret_key_admin,
      m.payload.salt_wrap_admin,
      m.payload.nonce_admin,
    );

    // A visitor keypair (as the widget would generate).
    const v = sodium.crypto_box_keypair();
    const visitor = {
      publicKey: sodium.to_base64(v.publicKey, sodium.base64_variants.ORIGINAL),
      secretKey: sodium.to_base64(v.privateKey, sodium.base64_variants.ORIGINAL),
    };

    // Visitor -> staff: sealed to the team public key, opened by staff.
    const toStaff = await sealTo("hi from visitor", team.publicKey);
    expect(await openSealed(toStaff, team)).toBe("hi from visitor");

    // Staff -> visitor: sealed to the visitor public key, opened by visitor.
    const toVisitor = await sealTo("hi from staff", visitor.publicKey);
    expect(await openSealed(toVisitor, visitor)).toBe("hi from staff");
  });
});
