"""DRF endpoints for the SiteChat API.

Surface (all JSON):
  POST /api/businesses/                  create business (client crypto only)
  GET  /api/businesses/{id}/public-key/  team public key (widget encrypts to it)
  GET  /api/businesses/{id}/auth/        non-secret auth salt (pre-login)
  POST /api/businesses/{id}/auth/        verifier check -> session token
  GET  /api/businesses/{id}/keys/        (auth) wrapped team secret key + salt/nonce
  POST /api/visitors/                    register visitor public key
  GET  /api/conversations/               (auth) staff conversation list
  POST /api/conversations/               visitor get-or-create a conversation
  GET  /api/conversations/{id}/messages/ (auth) paginated ciphertext history
"""
import base64
import binascii
import hmac

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .authentication import DashboardTokenAuthentication
from .models import Business, Conversation, DashboardSession, Visitor
from .serializers import (
    AdminMaterialResetSerializer,
    BusinessCreateSerializer,
    ConversationSerializer,
    MessageSerializer,
    VisitorCreateSerializer,
)

# Argon2id verifiers are 32 raw bytes, base64-encoded on the wire.
_VERIFIER_LEN = 32


def _is_valid_verifier(raw) -> bool:
    """Shape check for an incoming base64 verifier before constant-time compare."""
    if not isinstance(raw, str) or not raw:
        return False
    try:
        return len(base64.b64decode(raw, validate=True)) == _VERIFIER_LEN
    except (binascii.Error, ValueError):
        return False


class BusinessCreateView(APIView):
    """Create a business from client-generated crypto material.

    The body carries only public/wrapped material and the auth verifier. The
    admin code and recovery passphrase are generated and shown by the client
    and are never transmitted. Returns only the business ID.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = BusinessCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        business = serializer.save()
        return Response({"id": str(business.id)}, status=status.HTTP_201_CREATED)


class BusinessPublicKeyView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request, business_id):
        business = get_object_or_404(Business, pk=business_id)
        return Response({"team_public_key": business.team_public_key})


class BusinessAuthView(APIView):
    """Dashboard login.

    GET returns the non-secret Argon2id salt so the client can re-derive the
    auth verifier from the entered admin code. POST submits that verifier; on a
    constant-time match the server mints a session token. The raw admin code is
    never transmitted.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    # Throttle verifier guesses (free oracle / brute-force surface).
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def get(self, request, business_id):
        business = get_object_or_404(Business, pk=business_id)
        return Response({"salt_auth": business.salt_auth})

    def post(self, request, business_id):
        business = get_object_or_404(Business, pk=business_id)
        provided = request.data.get("auth_verifier")
        if not _is_valid_verifier(provided):
            return Response(
                {"detail": "A valid auth_verifier is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Constant-time compare on the base64 strings.
        if not hmac.compare_digest(provided, business.auth_verifier):
            return Response(
                {"detail": "Invalid admin code."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        session = DashboardSession.objects.create(business=business)
        return Response(
            {"token": session.token, "business_id": str(business.id)},
            status=status.HTTP_201_CREATED,
        )


class BusinessKeysView(APIView):
    """Authenticated: return the admin-wrapped team secret key + salt + nonce so
    the dashboard can unwrap it locally. Server cannot unwrap it itself."""

    authentication_classes = [DashboardTokenAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, business_id):
        business = request.user.business
        if str(business.id) != str(business_id):
            raise PermissionDenied("Session does not match this business.")
        return Response(
            {
                "wrapped_secret_key": business.wrapped_secret_key_admin,
                "salt_wrap": business.salt_wrap_admin,
                "nonce": business.nonce_admin,
            }
        )


class BusinessRecoveryView(APIView):
    """Recovery login (lost admin code, user has the recovery passphrase).

    GET returns the non-secret recovery salt so the client can derive the
    recovery verifier. POST submits that verifier; on a constant-time match the
    server mints a session token and returns the *recovery-wrapped* team secret
    key material so the client can unwrap the team key locally. The reset of the
    admin code itself happens via ResetAdminView using the returned token.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def get(self, request, business_id):
        business = get_object_or_404(Business, pk=business_id)
        return Response({"salt_recovery_auth": business.salt_recovery_auth})

    def post(self, request, business_id):
        business = get_object_or_404(Business, pk=business_id)
        provided = request.data.get("recovery_auth_verifier")
        if not _is_valid_verifier(provided):
            return Response(
                {"detail": "A valid recovery_auth_verifier is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not hmac.compare_digest(provided, business.recovery_auth_verifier):
            return Response(
                {"detail": "Invalid recovery passphrase."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        session = DashboardSession.objects.create(business=business)
        return Response(
            {
                "token": session.token,
                "business_id": str(business.id),
                "wrapped_secret_key": business.wrapped_secret_key_recovery,
                "salt_wrap": business.salt_wrap_recovery,
                "nonce": business.nonce_recovery,
            },
            status=status.HTTP_201_CREATED,
        )


class ResetAdminView(APIView):
    """Authenticated (via a recovery session): rotate the admin-code material.

    Replaces the admin-side salts, nonce, wrapped copy, and auth verifier with
    fresh values the client derived from a NEW admin code (wrapping the team
    secret it just recovered). The team keypair and the recovery copy are left
    untouched, so the existing recovery passphrase keeps working. EVERY session
    is revoked — including the recovery session used to make this call, since
    recovery implies the old admin code may be compromised — and a fresh inbox
    session is minted and returned for the caller to continue with.
    """

    authentication_classes = [DashboardTokenAuthentication]
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, business_id):
        if str(request.user.business.id) != str(business_id):
            raise PermissionDenied("Session does not match this business.")
        serializer = AdminMaterialResetSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # Lock the row so two concurrent resets can't interleave (one would
        # otherwise orphan the admin code it just showed the user).
        business = Business.objects.select_for_update().get(pk=business_id)
        business.salt_wrap_admin = data["salt_wrap_admin"]
        business.salt_auth = data["salt_auth"]
        business.nonce_admin = data["nonce_admin"]
        business.wrapped_secret_key_admin = data["wrapped_secret_key_admin"]
        business.auth_verifier = data["auth_verifier"]
        business.save(
            update_fields=[
                "salt_wrap_admin",
                "salt_auth",
                "nonce_admin",
                "wrapped_secret_key_admin",
                "auth_verifier",
            ]
        )

        # Sever every existing session (the recovery one included), then issue a
        # fresh session so the dashboard can continue without re-login.
        DashboardSession.objects.filter(business=business).delete()
        new_session = DashboardSession.objects.create(business=business)
        return Response(
            {"token": new_session.token}, status=status.HTTP_200_OK
        )


class VisitorCreateView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = VisitorCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        visitor = serializer.save()
        return Response(
            {"id": str(visitor.id), "public_key": visitor.public_key},
            status=status.HTTP_201_CREATED,
        )


class ConversationView(APIView):
    """GET: staff lists their business's conversations (authenticated).
    POST: a visitor opens (get-or-creates) their single thread with a business.
    """

    authentication_classes = [DashboardTokenAuthentication]

    def get_permissions(self):
        if self.request.method == "POST":
            return [AllowAny()]
        return [IsAuthenticated()]

    def get(self, request):
        conversations = Conversation.objects.filter(
            business=request.user.business
        ).select_related("visitor")
        return Response(ConversationSerializer(conversations, many=True).data)

    def post(self, request):
        business_id = request.data.get("business_id")
        visitor_id = request.data.get("visitor_id")
        if not business_id or not visitor_id:
            return Response(
                {"detail": "business_id and visitor_id are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        business = get_object_or_404(Business, pk=business_id)
        visitor = get_object_or_404(Visitor, pk=visitor_id)
        conversation, _ = Conversation.objects.get_or_create(
            business=business, visitor=visitor
        )
        return Response(
            {
                "id": str(conversation.id),
                "business_id": str(business.id),
                "visitor_id": str(visitor.id),
            },
            status=status.HTTP_200_OK,
        )


class MessageCursorPagination(CursorPagination):
    page_size = 50
    ordering = ("created_at", "id")
    cursor_query_param = "cursor"


class MessageHistoryView(APIView):
    """Authenticated: paginated ciphertext history for one conversation."""

    authentication_classes = [DashboardTokenAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, conversation_id):
        conversation = get_object_or_404(Conversation, pk=conversation_id)
        if conversation.business_id != request.user.business.id:
            raise PermissionDenied("Session does not match this conversation.")
        queryset = conversation.messages.all()
        paginator = MessageCursorPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = MessageSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)
