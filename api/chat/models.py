"""
Data model for the SiteChat relay.

INVARIANT: the server is a dumb, untrusted relay. It stores and routes
ciphertext only. There is deliberately NO plaintext message column anywhere,
and the server never holds the admin code, recovery passphrase, wrapping keys,
or the unwrapped team secret key. All crypto material below is opaque
base64 the client produced; the server can't open any of it.
"""
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone

# All base64 blobs are stored as text. Sizes here are generous bounds, not
# crypto parameters — the actual primitives live client-side (libsodium).


class Business(models.Model):
    """An integrating company.

    Created from client-generated crypto material only. The team *public* key
    is plaintext; the team *secret* key is stored only as two wrapped copies
    (one under an admin-code-derived key, one under a recovery-passphrase-derived
    key) that the server cannot unwrap. The ``auth_verifier`` lets the server
    authenticate dashboard logins without ever seeing the admin code.
    """

    # This UUID is the public ``business_id`` — the part before the "." in the
    # admin code, returned by POST /api/businesses/.
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    team_public_key = models.TextField(help_text="base64 X25519 public key")

    # Team secret key, wrapped two ways with crypto_secretbox. The server never
    # learns the wrapping keys, so these are inert blobs to it.
    wrapped_secret_key_admin = models.TextField()
    wrapped_secret_key_recovery = models.TextField()

    # Argon2id (crypto_pwhash) salts. Distinct salt per derived value.
    salt_wrap_admin = models.TextField(help_text="base64 16-byte salt")
    salt_auth = models.TextField(help_text="base64 16-byte salt")
    salt_wrap_recovery = models.TextField(help_text="base64 16-byte salt")

    # crypto_secretbox nonces for each wrapped copy.
    nonce_admin = models.TextField(help_text="base64 24-byte nonce")
    nonce_recovery = models.TextField(help_text="base64 24-byte nonce")

    # Argon2id verifier derived from the admin code's secret. Compared, never
    # used to derive a key. Stored base64; compared in constant time.
    auth_verifier = models.TextField()

    # Recovery verifier: same construction as auth_verifier but derived from the
    # recovery passphrase (own salt + domain separator). Lets the server
    # authorize a recovery-based admin-code reset without ever seeing the
    # passphrase. The recovery *wrapping* key (which unwraps the team secret)
    # stays client-side; this only authorizes the reset.
    recovery_auth_verifier = models.TextField()
    salt_recovery_auth = models.TextField(help_text="base64 16-byte salt")

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"Business {self.id}"


class Visitor(models.Model):
    """An end user of a client's site.

    Ephemeral by default: identified by a server-issued ID and an X25519 public
    key generated in the widget. Staff seal replies to this public key.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    public_key = models.TextField(help_text="base64 X25519 public key")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"Visitor {self.id}"


class Conversation(models.Model):
    """One B2C thread between a visitor and a business."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="conversations"
    )
    visitor = models.ForeignKey(
        Visitor, on_delete=models.CASCADE, related_name="conversations"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        # MVP: one visitor ↔ one business is a single thread.
        constraints = [
            models.UniqueConstraint(
                fields=["business", "visitor"], name="uniq_business_visitor"
            )
        ]
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return f"Conversation {self.id}"


class Message(models.Model):
    """A single relayed message — ciphertext only.

    There is no plaintext column by design. ``ciphertext`` is an opaque base64
    sealed box the relay never inspects. ``id`` is the client-generated msg_id,
    so resending the same envelope is idempotent.
    """

    class Sender(models.TextChoices):
        VISITOR = "visitor"
        STAFF = "staff"

    id = models.UUIDField(primary_key=True, editable=False)
    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages"
    )
    sender = models.CharField(max_length=8, choices=Sender.choices)
    ciphertext = models.TextField(help_text="base64 crypto_box_seal output")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        # Stable pagination cursor: time then id as a tiebreaker.
        ordering = ["created_at", "id"]
        indexes = [
            models.Index(fields=["conversation", "created_at", "id"]),
        ]

    def __str__(self) -> str:
        return f"Message {self.id} ({self.sender})"


def _new_session_token() -> str:
    # 256-bit URL-safe opaque token. Not derived from any client secret.
    return secrets.token_urlsafe(32)


def _session_expiry():
    return timezone.now() + timedelta(hours=settings.SITECHAT_SESSION_TTL_HOURS)


class DashboardSession(models.Model):
    """A staff dashboard session, minted after a successful verifier check.

    The token is a server-side bearer credential; it carries no key material.
    Unlocking the team key still happens entirely client-side after login. The
    token expires so a leaked credential has a bounded window — note it gates
    GET /keys/, which returns the wrapped (still-encrypted) team secret key.
    """

    token = models.CharField(
        primary_key=True, max_length=64, default=_new_session_token, editable=False
    )
    business = models.ForeignKey(
        Business, on_delete=models.CASCADE, related_name="sessions"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Updated explicitly in the authenticator (auto_now can't be used with the
    # .update() we run there), so it tracks real last-seen, not creation time.
    last_seen = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField(default=_session_expiry)

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def __str__(self) -> str:
        return f"Session for {self.business_id}"
