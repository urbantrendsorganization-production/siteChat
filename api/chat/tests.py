"""Tests for the SiteChat relay.

These exercise the contract that matters for the milestone: the API surface,
the zero-knowledge auth flow, the no-plaintext invariant, and a full
WebSocket ciphertext round-trip (visitor -> relay -> staff -> visitor).

All "crypto" here is fake base64 of the right byte length — the server treats
it as opaque, so the tests don't need real libsodium output.
"""
import base64
import uuid
from unittest import mock

from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.test import TestCase, TransactionTestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from .models import Business, Conversation, Message, Visitor


def b64(nbytes: int, fill: int = 1) -> str:
    return base64.b64encode(bytes([fill]) * nbytes).decode()


def business_payload(**overrides) -> dict:
    payload = {
        "team_public_key": b64(32),
        "wrapped_secret_key_admin": b64(48),
        "wrapped_secret_key_recovery": b64(48),
        "salt_wrap_admin": b64(16),
        "salt_auth": b64(16),
        "salt_wrap_recovery": b64(16),
        "salt_recovery_auth": b64(16),
        "nonce_admin": b64(24),
        "nonce_recovery": b64(24),
        "auth_verifier": b64(32),
        "recovery_auth_verifier": b64(32, fill=9),
    }
    payload.update(overrides)
    return payload


def make_business(**overrides) -> Business:
    data = business_payload(**overrides)
    return Business.objects.create(**data)


# Isolate HTTP tests from the Redis-backed throttle: swap in a per-process
# locmem cache. DRF freezes throttle *rates* as a class attribute at import, so
# overriding the rate via settings doesn't take effect — instead each test
# clears the cache in setUp (every test makes well under the per-minute limit),
# so the throttle counter never carries over between tests.
HTTP_TEST_OVERRIDES = override_settings(
    CACHES={
        "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
    },
)


def _clear_throttle_cache():
    from django.core.cache import cache

    cache.clear()


@HTTP_TEST_OVERRIDES
class BusinessApiTests(TestCase):
    def setUp(self):
        _clear_throttle_cache()
        self.client = APIClient()

    def test_create_returns_only_id(self):
        resp = self.client.post(
            reverse("business-create"), business_payload(), format="json"
        )
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(list(resp.json().keys()), ["id"])
        uuid.UUID(resp.json()["id"])  # valid uuid

    def test_create_rejects_wrong_key_length(self):
        resp = self.client.post(
            reverse("business-create"),
            business_payload(team_public_key=b64(16)),
            format="json",
        )
        self.assertEqual(resp.status_code, 400)

    def test_public_key_endpoint(self):
        business = make_business()
        resp = self.client.get(
            reverse("business-public-key", args=[business.id])
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["team_public_key"], business.team_public_key)

    def test_auth_salt_then_verifier_flow(self):
        business = make_business()
        # GET serves the non-secret salt.
        resp = self.client.get(reverse("business-auth", args=[business.id]))
        self.assertEqual(resp.json()["salt_auth"], business.salt_auth)

        # Wrong verifier is rejected (distinct bytes from the stored one).
        bad = self.client.post(
            reverse("business-auth", args=[business.id]),
            {"auth_verifier": b64(32, fill=2)},
            format="json",
        )
        self.assertEqual(bad.status_code, 401)

        # Correct verifier mints a token.
        good = self.client.post(
            reverse("business-auth", args=[business.id]),
            {"auth_verifier": business.auth_verifier},
            format="json",
        )
        self.assertEqual(good.status_code, 201)
        self.assertIn("token", good.json())

    def test_keys_endpoint_requires_auth_and_matches_business(self):
        business = make_business()
        # Unauthenticated -> 401.
        self.assertEqual(
            self.client.get(reverse("business-keys", args=[business.id])).status_code,
            401,
        )
        token = self._login(business)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        resp = self.client.get(reverse("business-keys", args=[business.id]))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(
            resp.json()["wrapped_secret_key"], business.wrapped_secret_key_admin
        )
        # A token for one business can't read another's keys.
        other = make_business()
        self.assertEqual(
            self.client.get(reverse("business-keys", args=[other.id])).status_code,
            403,
        )

    def test_expired_session_is_rejected(self):
        from datetime import timedelta

        from django.utils import timezone

        from .models import DashboardSession

        business = make_business()
        token = self._login(business)
        DashboardSession.objects.filter(pk=token).update(
            expires_at=timezone.now() - timedelta(seconds=1)
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        resp = self.client.get(reverse("business-keys", args=[business.id]))
        self.assertEqual(resp.status_code, 401)
        # Expired session is purged on use.
        self.assertFalse(DashboardSession.objects.filter(pk=token).exists())

    def _login(self, business) -> str:
        resp = self.client.post(
            reverse("business-auth", args=[business.id]),
            {"auth_verifier": business.auth_verifier},
            format="json",
        )
        return resp.json()["token"]


@HTTP_TEST_OVERRIDES
class RecoveryFlowTests(TestCase):
    def setUp(self):
        _clear_throttle_cache()
        self.client = APIClient()
        self.business = make_business()

    def test_recovery_salt_then_verifier_then_reset(self):
        from .models import DashboardSession

        # GET serves the recovery salt.
        salt = self.client.get(
            reverse("business-recovery", args=[self.business.id])
        ).json()["salt_recovery_auth"]
        self.assertEqual(salt, self.business.salt_recovery_auth)

        # Wrong recovery verifier is rejected.
        bad = self.client.post(
            reverse("business-recovery", args=[self.business.id]),
            {"recovery_auth_verifier": b64(32, fill=1)},
            format="json",
        )
        self.assertEqual(bad.status_code, 401)

        # A stale session that should be revoked by the reset.
        stale = DashboardSession.objects.create(business=self.business)

        # Correct recovery verifier returns a session + the recovery-wrapped key.
        good = self.client.post(
            reverse("business-recovery", args=[self.business.id]),
            {"recovery_auth_verifier": self.business.recovery_auth_verifier},
            format="json",
        )
        self.assertEqual(good.status_code, 201)
        body = good.json()
        self.assertEqual(body["wrapped_secret_key"], self.business.wrapped_secret_key_recovery)
        token = body["token"]

        # Rotate the admin material with the recovery session token.
        new_material = {
            "salt_wrap_admin": b64(16, fill=7),
            "salt_auth": b64(16, fill=7),
            "nonce_admin": b64(24, fill=7),
            "wrapped_secret_key_admin": b64(48, fill=7),
            "auth_verifier": b64(32, fill=7),
        }
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        reset = self.client.post(
            reverse("business-reset-admin", args=[self.business.id]),
            new_material,
            format="json",
        )
        self.assertEqual(reset.status_code, 200)
        fresh_token = reset.json()["token"]

        # Old admin verifier no longer authenticates; the new one does.
        self.client.credentials()  # drop bearer
        old = self.client.post(
            reverse("business-auth", args=[self.business.id]),
            {"auth_verifier": self.business.auth_verifier},
            format="json",
        )
        self.assertEqual(old.status_code, 401)
        new = self.client.post(
            reverse("business-auth", args=[self.business.id]),
            {"auth_verifier": new_material["auth_verifier"]},
            format="json",
        )
        self.assertEqual(new.status_code, 201)

        # Every prior session is revoked (stale AND the recovery one); only the
        # freshly minted session survives.
        self.assertFalse(DashboardSession.objects.filter(pk=stale.token).exists())
        self.assertFalse(DashboardSession.objects.filter(pk=token).exists())
        self.assertTrue(DashboardSession.objects.filter(pk=fresh_token).exists())

        # The recovery passphrase itself is unchanged — recovery still works.
        again = self.client.post(
            reverse("business-recovery", args=[self.business.id]),
            {"recovery_auth_verifier": self.business.recovery_auth_verifier},
            format="json",
        )
        self.assertEqual(again.status_code, 201)

    def test_reset_admin_requires_auth(self):
        resp = self.client.post(
            reverse("business-reset-admin", args=[self.business.id]),
            {},
            format="json",
        )
        self.assertEqual(resp.status_code, 401)


@HTTP_TEST_OVERRIDES
class VisitorConversationTests(TestCase):
    def setUp(self):
        _clear_throttle_cache()
        self.client = APIClient()
        self.business = make_business()

    def test_visitor_registration(self):
        resp = self.client.post(
            reverse("visitor-create"), {"public_key": b64(32)}, format="json"
        )
        self.assertEqual(resp.status_code, 201)
        self.assertIn("id", resp.json())

    def test_conversation_get_or_create_is_idempotent(self):
        visitor = Visitor.objects.create(public_key=b64(32))
        body = {"business_id": str(self.business.id), "visitor_id": str(visitor.id)}
        first = self.client.post(reverse("conversation-list"), body, format="json")
        second = self.client.post(reverse("conversation-list"), body, format="json")
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Conversation.objects.count(), 1)

    def test_message_history_scoped_to_session_business(self):
        visitor = Visitor.objects.create(public_key=b64(32))
        conversation = Conversation.objects.create(
            business=self.business, visitor=visitor
        )
        Message.objects.create(
            id=uuid.uuid4(),
            conversation=conversation,
            sender=Message.Sender.VISITOR,
            ciphertext=b64(40),
        )
        login = self.client.post(
            reverse("business-auth", args=[self.business.id]),
            {"auth_verifier": self.business.auth_verifier},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.json()['token']}")
        resp = self.client.get(
            reverse("message-history", args=[conversation.id])
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.json()["results"]), 1)
        self.assertIn("ciphertext", resp.json()["results"][0])

    def test_message_history_rejects_other_business(self):
        # Business B owns the conversation; Business A's token must not read it.
        other = make_business()
        visitor = Visitor.objects.create(public_key=b64(32))
        b_conv = Conversation.objects.create(business=other, visitor=visitor)

        login = self.client.post(
            reverse("business-auth", args=[self.business.id]),
            {"auth_verifier": self.business.auth_verifier},
            format="json",
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.json()['token']}")
        resp = self.client.get(reverse("message-history", args=[b_conv.id]))
        self.assertEqual(resp.status_code, 403)


class NoPlaintextInvariantTests(TestCase):
    def test_message_model_has_no_plaintext_column(self):
        forbidden = {"plaintext", "body", "text", "content", "message", "plain"}
        field_names = {f.name for f in Message._meta.get_fields()}
        self.assertEqual(field_names & forbidden, set())
        # The only content-bearing field is the opaque ciphertext blob.
        self.assertIn("ciphertext", field_names)


@override_settings(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
)
class WebsocketRoundTripTests(TransactionTestCase):
    """Full ciphertext round-trip through the relay.

    relay_state (Redis-backed rate limiting + presence) is patched out so the
    test needs no Redis; that logic is orthogonal to the relay path.
    """

    def _app(self):
        from .routing import websocket_urlpatterns

        return URLRouter(websocket_urlpatterns)

    async def _connect(self, conversation_id, query):
        communicator = WebsocketCommunicator(
            self._app(), f"ws/chat/{conversation_id}/?{query}"
        )
        connected, _ = await communicator.connect()
        self.assertTrue(connected)
        return communicator

    async def _next_of_type(self, communicator, msg_type, tries=5):
        for _ in range(tries):
            event = await communicator.receive_json_from(timeout=2)
            if event.get("type") == msg_type:
                return event
        self.fail(f"did not receive a {msg_type} event")

    async def _run_round_trip(self):
        business = await self._acreate_business()
        visitor = await self._acreate_visitor()
        conversation = await self._acreate_conversation(business, visitor)
        token = await self._acreate_session(business)

        staff = await self._connect(
            conversation.id, f"role=staff&token={token}"
        )
        visitor_conn = await self._connect(
            conversation.id, f"role=visitor&visitor_id={visitor.id}"
        )

        # Visitor -> staff. ciphertext is opaque; we only assert it round-trips
        # and the relay stamps sender from the connection, not the envelope.
        v_cipher = b64(40)
        await visitor_conn.send_json_to(
            {
                "type": "message",
                "msg_id": str(uuid.uuid4()),
                "ciphertext": v_cipher,
                "sender": "staff",  # spoof attempt — must be ignored
            }
        )
        relayed = await self._next_of_type(staff, "message")
        self.assertEqual(relayed["ciphertext"], v_cipher)
        self.assertEqual(relayed["sender"], "visitor")

        # Staff -> visitor.
        s_cipher = b64(52)
        await staff.send_json_to(
            {"type": "message", "msg_id": str(uuid.uuid4()), "ciphertext": s_cipher}
        )
        reply = await self._next_of_type(visitor_conn, "message")
        self.assertEqual(reply["ciphertext"], s_cipher)
        self.assertEqual(reply["sender"], "staff")

        await staff.disconnect()
        await visitor_conn.disconnect()

        # Both messages persisted as ciphertext.
        self.assertEqual(await self._amessage_count(conversation), 2)

    def test_round_trip(self):
        no_limit = mock.AsyncMock(return_value=True)
        with mock.patch.multiple(
            "chat.consumers.relay_state",
            allow_connect=no_limit,
            allow_send=no_limit,
            staff_connected=mock.AsyncMock(),
            staff_disconnected=mock.AsyncMock(),
            staff_online_count=mock.AsyncMock(return_value=1),
        ):
            from asgiref.sync import async_to_sync

            async_to_sync(self._run_round_trip)()

    # --- async ORM helpers ---------------------------------------------------

    @staticmethod
    async def _acreate_business():
        from channels.db import database_sync_to_async

        return await database_sync_to_async(make_business)()

    @staticmethod
    async def _acreate_visitor():
        from channels.db import database_sync_to_async

        return await database_sync_to_async(Visitor.objects.create)(
            public_key=b64(32)
        )

    @staticmethod
    async def _acreate_conversation(business, visitor):
        from channels.db import database_sync_to_async

        return await database_sync_to_async(Conversation.objects.create)(
            business=business, visitor=visitor
        )

    @staticmethod
    async def _acreate_session(business):
        from channels.db import database_sync_to_async

        from .models import DashboardSession

        session = await database_sync_to_async(DashboardSession.objects.create)(
            business=business
        )
        return session.token

    @staticmethod
    async def _amessage_count(conversation):
        from channels.db import database_sync_to_async

        return await database_sync_to_async(conversation.messages.count)()


@override_settings(
    DEBUG=False,
    CORS_ALLOW_ALL_ORIGINS=False,
    CORS_ALLOWED_ORIGINS=["https://urbantrends.dev"],
    CACHES={
        "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
    },
)
class CorsPerRouteTests(TestCase):
    """Public widget routes accept any Origin; authenticated dashboard routes
    stay restricted to CORS_ALLOWED_ORIGINS (chat/cors.py)."""

    FOREIGN = "https://some-customer-site.example"
    DASHBOARD = "https://urbantrends.dev"

    def setUp(self):
        self.client = APIClient()

    def _preflight(self, path, method, origin):
        # A CORS preflight is short-circuited by the middleware before the view,
        # so this exercises only the origin policy, not the endpoint's body.
        return self.client.options(
            path,
            HTTP_ORIGIN=origin,
            HTTP_ACCESS_CONTROL_REQUEST_METHOD=method,
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type",
        )

    # --- public routes: any origin allowed ---

    def test_visitor_register_allows_any_origin(self):
        resp = self._preflight("/api/visitors/", "POST", self.FOREIGN)
        self.assertEqual(resp["access-control-allow-origin"], self.FOREIGN)

    def test_open_conversation_allows_any_origin(self):
        resp = self._preflight("/api/conversations/", "POST", self.FOREIGN)
        self.assertEqual(resp["access-control-allow-origin"], self.FOREIGN)

    def test_public_key_allows_any_origin(self):
        # Simple GET (no preflight); CORS header is added on the actual response,
        # even the 404 for an unknown business.
        resp = self.client.get(
            f"/api/businesses/{uuid.uuid4()}/public-key/",
            HTTP_ORIGIN=self.FOREIGN,
        )
        self.assertEqual(resp["access-control-allow-origin"], self.FOREIGN)

    # --- authenticated routes: allowlist only ---

    def test_conversation_list_blocks_foreign_origin(self):
        resp = self._preflight("/api/conversations/", "GET", self.FOREIGN)
        self.assertNotIn("access-control-allow-origin", resp)

    def test_conversation_list_allows_dashboard_origin(self):
        resp = self._preflight("/api/conversations/", "GET", self.DASHBOARD)
        self.assertEqual(resp["access-control-allow-origin"], self.DASHBOARD)

    def test_keys_route_blocks_foreign_origin(self):
        resp = self._preflight(
            f"/api/businesses/{uuid.uuid4()}/keys/", "GET", self.FOREIGN
        )
        self.assertNotIn("access-control-allow-origin", resp)

    def test_signup_blocks_foreign_origin(self):
        resp = self._preflight("/api/businesses/", "POST", self.FOREIGN)
        self.assertNotIn("access-control-allow-origin", resp)


class RoleAwareWsOriginTests(TestCase):
    """The relay WS accepts visitor connections from any Origin and restricts
    staff connections to the configured dashboard origins (chat/ws_security.py)."""

    STAFF_ORIGINS = ["https://urbantrends.dev"]

    def _drive(self, query, origin):
        import asyncio

        from .ws_security import RoleAwareOriginValidator

        state = {"inner": False}
        sent = []

        class _Stop(Exception):
            pass

        async def inner(scope, receive, send):
            state["inner"] = True  # reached only if the origin check passed

        async def receive():
            return {"type": "websocket.connect"}

        async def send(message):
            # The pass-through stub sends nothing, so any send here is a denial;
            # stop immediately to avoid looping the denier.
            sent.append(message)
            raise _Stop()

        scope = {
            "type": "websocket",
            "query_string": query.encode(),
            "headers": [(b"origin", origin.encode())],
        }
        validator = RoleAwareOriginValidator(inner, self.STAFF_ORIGINS)
        try:
            asyncio.run(validator(scope, receive, send))
        except _Stop:
            pass
        return state["inner"], sent

    def test_visitor_passes_through_any_origin(self):
        reached, _ = self._drive("role=visitor&visitor_id=abc", "https://anything.example")
        self.assertTrue(reached)

    def test_staff_allowed_origin_passes(self):
        reached, _ = self._drive("role=staff&token=t", "https://urbantrends.dev")
        self.assertTrue(reached)

    def test_staff_foreign_origin_denied(self):
        reached, sent = self._drive("role=staff&token=t", "https://evil.example")
        self.assertFalse(reached)
        self.assertTrue(sent, "expected the staff validator to deny the connection")

    def test_token_triggers_origin_check_even_without_role(self):
        # A staff client must not be able to skip the origin check by omitting or
        # changing `role` — the token presence alone gates it.
        reached, sent = self._drive("token=t", "https://evil.example")
        self.assertFalse(reached)
        self.assertTrue(sent)

    def test_token_with_spoofed_visitor_role_still_checked(self):
        reached, sent = self._drive("role=visitor&token=t", "https://evil.example")
        self.assertFalse(reached)
        self.assertTrue(sent)
