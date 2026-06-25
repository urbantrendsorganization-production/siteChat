"""DRF serializers.

The server treats all crypto fields as opaque base64, but it validates shape
(valid base64, expected byte length) to catch client bugs early. Validating
length is not "reading" the material — it never decrypts or derives anything.
"""
import base64
import binascii

from rest_framework import serializers

from .models import Business, Conversation, Message, Visitor

# Expected decoded byte lengths for libsodium primitives (X25519 / Argon2id /
# crypto_secretbox). Wrapped-key blobs are variable (key + MAC + framing) so
# they're only checked for valid base64.
_X25519_KEY_LEN = 32
_PWHASH_SALT_LEN = 16
_SECRETBOX_NONCE_LEN = 24
_VERIFIER_LEN = 32


def _b64field(expected_len: int | None = None) -> serializers.CharField:
    def validate_b64(value: str) -> str:
        try:
            raw = base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError):
            raise serializers.ValidationError("Must be valid base64.")
        if expected_len is not None and len(raw) != expected_len:
            raise serializers.ValidationError(
                f"Expected {expected_len} bytes, got {len(raw)}."
            )
        return value

    return serializers.CharField(validators=[validate_b64])


class BusinessCreateSerializer(serializers.ModelSerializer):
    team_public_key = _b64field(_X25519_KEY_LEN)
    wrapped_secret_key_admin = _b64field()
    wrapped_secret_key_recovery = _b64field()
    salt_wrap_admin = _b64field(_PWHASH_SALT_LEN)
    salt_auth = _b64field(_PWHASH_SALT_LEN)
    salt_wrap_recovery = _b64field(_PWHASH_SALT_LEN)
    nonce_admin = _b64field(_SECRETBOX_NONCE_LEN)
    nonce_recovery = _b64field(_SECRETBOX_NONCE_LEN)
    auth_verifier = _b64field(_VERIFIER_LEN)
    recovery_auth_verifier = _b64field(_VERIFIER_LEN)
    salt_recovery_auth = _b64field(_PWHASH_SALT_LEN)

    class Meta:
        model = Business
        fields = [
            "id",
            "team_public_key",
            "wrapped_secret_key_admin",
            "wrapped_secret_key_recovery",
            "salt_wrap_admin",
            "salt_auth",
            "salt_wrap_recovery",
            "salt_recovery_auth",
            "nonce_admin",
            "nonce_recovery",
            "auth_verifier",
            "recovery_auth_verifier",
        ]
        read_only_fields = ["id"]
        # Defence in depth: this is a create-only serializer. Marking the secret
        # material write-only ensures it can never be echoed back in a response,
        # even if a future caller serializes a Business instance.
        extra_kwargs = {
            "auth_verifier": {"write_only": True},
            "recovery_auth_verifier": {"write_only": True},
            "wrapped_secret_key_admin": {"write_only": True},
            "wrapped_secret_key_recovery": {"write_only": True},
            "salt_wrap_admin": {"write_only": True},
            "salt_auth": {"write_only": True},
            "salt_wrap_recovery": {"write_only": True},
            "salt_recovery_auth": {"write_only": True},
            "nonce_admin": {"write_only": True},
            "nonce_recovery": {"write_only": True},
        }


class AdminMaterialResetSerializer(serializers.Serializer):
    """New admin-side crypto material posted during a recovery reset.

    Only the admin path is rotated; the team keypair and the recovery copy are
    unchanged (the same recovery passphrase keeps working). The server stores
    these opaque blobs — it can't and doesn't unwrap anything.
    """

    salt_wrap_admin = _b64field(_PWHASH_SALT_LEN)
    salt_auth = _b64field(_PWHASH_SALT_LEN)
    nonce_admin = _b64field(_SECRETBOX_NONCE_LEN)
    wrapped_secret_key_admin = _b64field()
    auth_verifier = _b64field(_VERIFIER_LEN)


class VisitorCreateSerializer(serializers.ModelSerializer):
    public_key = _b64field(_X25519_KEY_LEN)

    class Meta:
        model = Visitor
        fields = ["id", "public_key"]
        read_only_fields = ["id"]


class MessageSerializer(serializers.ModelSerializer):
    msg_id = serializers.UUIDField(source="id", read_only=True)
    ts = serializers.DateTimeField(source="created_at", read_only=True)

    class Meta:
        model = Message
        fields = ["msg_id", "sender", "ciphertext", "ts"]


class ConversationSerializer(serializers.ModelSerializer):
    visitor_id = serializers.UUIDField(source="visitor.id", read_only=True)
    visitor_public_key = serializers.CharField(
        source="visitor.public_key", read_only=True
    )

    class Meta:
        model = Conversation
        fields = [
            "id",
            "visitor_id",
            "visitor_public_key",
            "created_at",
            "updated_at",
        ]
