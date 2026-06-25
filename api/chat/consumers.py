"""WebSocket relay consumer.

The relay routes and persists opaque ciphertext. It NEVER inspects, decrypts,
or validates message content beyond shape (string, size cap). Sender identity
comes from the authenticated connection, not from the client-supplied envelope
field — a connected visitor can't claim to be staff and vice versa.

Connection (query string on ws/chat/<conversation_id>/):
  staff:   ?role=staff&token=<session token>
  visitor: ?role=visitor&visitor_id=<uuid>
"""
import uuid
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.utils import timezone

from . import relay_state
from .models import Conversation, DashboardSession, Message

# Hard cap on a single ciphertext blob. A sealed box of a chat message is tiny;
# this only exists to stop a client from shipping multi-megabyte payloads.
MAX_CIPHERTEXT_CHARS = 64 * 1024

RELAYED_TYPES = {"message", "typing", "presence"}


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.conversation_id = self.scope["url_route"]["kwargs"]["conversation_id"]
        params = parse_qs(self.scope.get("query_string", b"").decode())
        self.role = (params.get("role") or [""])[0]
        token = (params.get("token") or [""])[0]
        visitor_id = (params.get("visitor_id") or [""])[0]

        conversation = await self._load_conversation(self.conversation_id)
        if conversation is None:
            await self.close(code=4404)
            return

        # Authenticate the connection against the conversation.
        if self.role == "staff":
            self.business_id = await self._staff_business_id(token)
            if self.business_id is None or self.business_id != str(
                conversation.business_id
            ):
                await self.close(code=4401)
                return
            self.rate_key = f"staff:{token}"
            self.sender = Message.Sender.STAFF
        elif self.role == "visitor":
            if visitor_id != str(conversation.visitor_id):
                await self.close(code=4401)
                return
            self.business_id = str(conversation.business_id)
            self.visitor_id = visitor_id
            self.rate_key = f"visitor:{visitor_id}"
            self.sender = Message.Sender.VISITOR
        else:
            await self.close(code=4400)
            return

        # Rate-limit connection attempts.
        if not await relay_state.allow_connect(self.rate_key):
            await self.close(code=4429)
            return

        self.group_name = f"conv.{self.conversation_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

        if self.role == "staff":
            await relay_state.staff_connected(self.business_id)
        # Let the other side know presence changed.
        await self._broadcast(
            {"type": "presence", "sender": self.sender, "state": "online"},
            persist=False,
        )

    async def disconnect(self, code):
        if not hasattr(self, "group_name"):
            return
        if self.role == "staff":
            await relay_state.staff_disconnected(self.business_id)
        await self._broadcast(
            {"type": "presence", "sender": self.sender, "state": "offline"},
            persist=False,
        )
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        msg_type = content.get("type")
        if msg_type not in RELAYED_TYPES:
            await self.send_json({"type": "error", "detail": "unknown type"})
            return

        if not await relay_state.allow_send(self.rate_key):
            await self.send_json({"type": "error", "detail": "rate limited"})
            return

        if msg_type == "message":
            await self._handle_message(content)
        else:
            # typing / presence: relay only, never persisted.
            await self._broadcast(
                {"type": msg_type, "sender": self.sender}, persist=False
            )

    async def _handle_message(self, content):
        ciphertext = content.get("ciphertext")
        msg_id = content.get("msg_id")
        if not isinstance(ciphertext, str) or not ciphertext:
            await self.send_json({"type": "error", "detail": "missing ciphertext"})
            return
        if len(ciphertext) > MAX_CIPHERTEXT_CHARS:
            await self.send_json({"type": "error", "detail": "ciphertext too large"})
            return
        try:
            msg_id = str(uuid.UUID(str(msg_id)))
        except (ValueError, TypeError):
            await self.send_json({"type": "error", "detail": "invalid msg_id"})
            return

        created, ts = await self._persist(msg_id, ciphertext)

        payload = {
            "type": "message",
            "conversation_id": self.conversation_id,
            "sender": self.sender,
            "msg_id": msg_id,
            "ciphertext": ciphertext,
            "ts": ts,
        }
        await self._broadcast(payload, persist=False)
        await self.send_json({"type": "ack", "msg_id": msg_id, "ts": ts})

        # Off-channel notify only for genuinely new visitor messages with no
        # staff session live.
        if created and self.sender == Message.Sender.VISITOR:
            if await relay_state.staff_online_count(self.business_id) == 0:
                await self._enqueue_notification()

    async def _broadcast(self, payload, *, persist):
        payload = {**payload, "conversation_id": self.conversation_id}
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "relay.event",
                "payload": payload,
                "origin": self.channel_name,
            },
        )

    async def relay_event(self, event):
        # Don't echo a sender's own message back to itself (it has the ack).
        if event.get("origin") == self.channel_name:
            return
        await self.send_json(event["payload"])

    # --- DB / task helpers (sync ORM wrapped for the async consumer) ---------

    @database_sync_to_async
    def _load_conversation(self, conversation_id):
        try:
            return Conversation.objects.get(pk=conversation_id)
        except (Conversation.DoesNotExist, ValueError):
            return None

    @database_sync_to_async
    def _staff_business_id(self, token):
        if not token:
            return None
        try:
            session = DashboardSession.objects.select_related("business").get(
                token=token
            )
        except DashboardSession.DoesNotExist:
            return None
        if session.is_expired:
            return None
        return str(session.business_id)

    @database_sync_to_async
    def _persist(self, msg_id, ciphertext):
        message, created = Message.objects.get_or_create(
            id=msg_id,
            defaults={
                "conversation_id": self.conversation_id,
                "sender": self.sender,
                "ciphertext": ciphertext,
            },
        )
        if created:
            Conversation.objects.filter(pk=self.conversation_id).update(
                updated_at=timezone.now()
            )
        return created, message.created_at.isoformat()

    async def _enqueue_notification(self):
        from .tasks import notify_new_message

        await database_sync_to_async(notify_new_message.delay)(
            self.business_id, self.conversation_id
        )
