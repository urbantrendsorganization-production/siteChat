"""Bearer-token auth for staff dashboard sessions.

Zero-knowledge: the token is minted only after the client proves knowledge of
the admin code via the Argon2id auth verifier (see views.BusinessAuthView). The
token itself carries no key material — unlocking the team key happens entirely
in the browser after login.
"""
from django.utils import timezone
from rest_framework import authentication, exceptions

from .models import DashboardSession


class StaffPrincipal:
    """Authenticated principal for a staff dashboard session.

    Not a Django user (businesses have no Django auth user under the
    zero-knowledge model). Exposes the attributes DRF permission checks need.
    """

    is_authenticated = True
    is_anonymous = False

    def __init__(self, session: DashboardSession):
        self.session = session
        self.business = session.business

    def __str__(self) -> str:
        return f"staff:{self.business.id}"


class DashboardTokenAuthentication(authentication.BaseAuthentication):
    keyword = "Bearer"

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).split()
        if not header or header[0].lower() != self.keyword.lower().encode():
            return None  # let other authenticators / AnonymousUser handle it
        if len(header) != 2:
            raise exceptions.AuthenticationFailed("Invalid Authorization header.")

        token = header[1].decode()
        try:
            session = DashboardSession.objects.select_related("business").get(
                token=token
            )
        except DashboardSession.DoesNotExist:
            raise exceptions.AuthenticationFailed("Invalid or expired session token.")

        if session.is_expired:
            session.delete()
            raise exceptions.AuthenticationFailed("Session expired; log in again.")

        # Record real last-seen (QuerySet.update bypasses auto_now, so set it).
        DashboardSession.objects.filter(pk=session.pk).update(
            last_seen=timezone.now()
        )
        return (StaffPrincipal(session), session)

    def authenticate_header(self, request):
        # Presence of this header makes DRF return 401 (not 403) when auth is
        # required but missing/invalid.
        return self.keyword
