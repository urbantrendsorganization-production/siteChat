"""Per-route CORS policy.

The SiteChat API has two classes of endpoint with opposite cross-origin needs:

* **Public** routes are called by the widget, which is embedded on arbitrary
  customer domains — they must accept *any* Origin.
* **Authenticated** dashboard routes (key material, conversation list/history,
  signup, auth) must stay restricted to the configured dashboard origin(s) in
  ``CORS_ALLOWED_ORIGINS``.

``CORS_ALLOWED_ORIGINS`` alone can't express "allow all on these paths, allowlist
on the rest". We get the split by leaving the allowlist as the default and using
django-cors-headers' ``check_request_enabled`` signal to additionally enable any
Origin for the public routes only. The signal is matched by path *and* method so
``POST /api/conversations/`` (visitor opens a conversation) is public while
``GET /api/conversations/`` (staff lists conversations) stays authenticated.
"""
import re

from corsheaders.signals import check_request_enabled

# (path regex, allowed methods). The actual request method is matched; for a
# CORS preflight (OPTIONS) the browser's intended method is read from the
# Access-Control-Request-Method header instead.
_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
PUBLIC_ROUTES: list[tuple[re.Pattern[str], frozenset[str]]] = [
    # Visitor registers its public key.
    (re.compile(r"^/api/visitors/$"), frozenset({"POST"})),
    # Widget fetches the team public key to encrypt to.
    (re.compile(rf"^/api/businesses/{_UUID}/public-key/$"), frozenset({"GET"})),
    # Visitor opens a conversation (GET on this path is the staff list — not public).
    (re.compile(r"^/api/conversations/$"), frozenset({"POST"})),
]


def _effective_method(request) -> str:
    if request.method == "OPTIONS":
        # A real CORS preflight carries the intended method here. A bare OPTIONS
        # (no header) yields "", which matches no public route and so falls back
        # to the allowlist — the safe default.
        return request.META.get("HTTP_ACCESS_CONTROL_REQUEST_METHOD", "").upper()
    return (request.method or "").upper()


def is_public_route(path: str, method: str) -> bool:
    return any(
        pattern.match(path) and method in methods
        for pattern, methods in PUBLIC_ROUTES
    )


def cors_allow_public_routes(sender, request, **kwargs) -> bool:
    """Enable CORS for any Origin on the public routes; others fall back to the
    ``CORS_ALLOWED_ORIGINS`` allowlist."""
    return is_public_route(request.path, _effective_method(request))


def register() -> None:
    """Connect the signal. Called once from ``ChatConfig.ready``."""
    check_request_enabled.connect(cors_allow_public_routes)
