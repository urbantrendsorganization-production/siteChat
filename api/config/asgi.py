"""
ASGI entrypoint for the SiteChat relay.

HTTP is served by Django; the WebSocket relay (Channels) routes opaque
ciphertext. The consumer authenticates the connection itself (staff token or
visitor id in the query string) and derives sender identity from that — never
from the encrypted envelope.
"""
import os

from channels.routing import ProtocolTypeRouter, URLRouter
from django.conf import settings
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

# Initialize Django ASGI application early to populate the app registry
# before importing anything that may touch ORM models.
django_asgi_app = get_asgi_application()

from chat.routing import websocket_urlpatterns  # noqa: E402  (after app registry)
from chat.ws_security import RoleAwareOriginValidator  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        # Visitor connections (the embedded widget) are accepted from any
        # Origin; staff connections are restricted to the dashboard origin(s).
        "websocket": RoleAwareOriginValidator(
            URLRouter(websocket_urlpatterns),
            settings.WS_STAFF_ALLOWED_ORIGINS,
        ),
    }
)
