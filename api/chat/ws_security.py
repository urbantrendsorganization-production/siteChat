"""Origin policy for the relay WebSocket.

The HTTP API splits CORS per route (see ``chat.cors``); the WebSocket needs the
same split. Channels' ``AllowedHostsOriginValidator`` checks the Origin against
``ALLOWED_HOSTS`` (the API host) and would reject the widget, which connects
from arbitrary customer domains.

``RoleAwareOriginValidator`` distinguishes the two by the **session token**, not
the ``role`` query param:

* A connection carrying a ``token`` is a staff/dashboard connection (only staff
  authenticate with a token). Its Origin is validated against the configured
  dashboard origins — defense in depth on top of token auth.
* All other (visitor) connections come from the embedded widget on any site, so
  any Origin is accepted. The consumer still authenticates the visitor by id and
  the relay only ever moves ciphertext.

Keying on the token (rather than ``role``) is deliberate: ``role`` is
attacker-controlled, so trusting it would let a staff client skip the origin
check simply by omitting or changing ``role``. A staff connection cannot avoid
the check, because it must present a token to authenticate at all.
"""
from urllib.parse import parse_qs

from channels.security.websocket import OriginValidator


class RoleAwareOriginValidator:
    def __init__(self, application, staff_allowed_origins):
        self.application = application
        # Reuse Channels' validator for the staff branch so the Origin matching
        # (scheme/host/port, wildcards) stays consistent with the framework.
        self._staff = OriginValidator(application, staff_allowed_origins)

    async def __call__(self, scope, receive, send):
        query = parse_qs(scope.get("query_string", b"").decode())
        # A token (or an explicit role=staff) means the origin must be checked;
        # everything else is a visitor and may connect from any origin.
        is_staff = bool(query.get("token")) or (query.get("role") or [""])[0] == "staff"
        if is_staff:
            return await self._staff(scope, receive, send)
        return await self.application(scope, receive, send)
