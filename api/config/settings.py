"""
Django settings for the SiteChat API.

The server is a dumb, untrusted relay. It stores and routes ciphertext only
and never has access to plaintext message content or unwrapped key material.
Keep that invariant in mind for anything added here.
"""
from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
)

DEBUG = env("DJANGO_DEBUG")

# Fail fast in non-dev environments rather than booting with known-public
# values. A convenience default is only ever used when DEBUG is on.
SECRET_KEY = env("DJANGO_SECRET_KEY", default=None)
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "insecure-dev-key-change-me"
    else:
        raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set when DEBUG is off")

# Permissive host matching is dev-only; production must set the host list.
# Loopback is always allowed so the container's own healthcheck (curl against
# localhost:8000, which sends `Host: localhost`) isn't rejected with a 400
# before reaching the view. Public traffic still arrives via Caddy with the
# real host, which must be in DJANGO_ALLOWED_HOSTS.
ALLOWED_HOSTS = (
    ["*"] if DEBUG else env.list("DJANGO_ALLOWED_HOSTS") + ["localhost", "127.0.0.1"]
)

INSTALLED_APPS = [
    "daphne",  # must precede django.contrib.staticfiles for ASGI runserver
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party
    "rest_framework",
    "corsheaders",
    "channels",
    # Local
    "health",
    "chat",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": env.db(
        "DATABASE_URL",
        default="postgres://sitechat:sitechat@postgres:5432/sitechat",
    ),
}

REDIS_URL = env("REDIS_URL", default="redis://redis:6379/0")

# Channels layer backplane (WebSocket relay fan-out lives here later).
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS_URL]},
    },
}

# Celery (off-channel notifications, retention/purge jobs — not content crypto).
CELERY_BROKER_URL = env("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default=REDIS_URL)
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_ACCEPT_CONTENT = ["json"]
# Don't persist results by default — opt in per-task. Avoids an unbounded
# Redis result backlog as real tasks (notifications, purge jobs) land.
CELERY_TASK_IGNORE_RESULT = True

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
]

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    # Throttling is applied selectively (e.g. the auth verifier endpoint) via
    # ScopedRateThrottle; rates are defined here.
    "DEFAULT_THROTTLE_CLASSES": [],
    "DEFAULT_THROTTLE_RATES": {
        "auth": env("SITECHAT_AUTH_THROTTLE_RATE", default="10/min"),
    },
}

# Redis-backed cache, used by DRF throttling so limits hold across processes.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
    },
}

# Per-route CORS split (see chat/cors.py): in production the dashboard origin(s)
# are allowlisted here for the authenticated routes, while the public widget
# routes accept any Origin via the check_request_enabled signal. In DEBUG we
# just allow everything for convenience.
# Independently controllable so a DEBUG=true staging boot doesn't silently
# disable the per-route split (django-cors-headers short-circuits to allow-all
# when this is on).
CORS_ALLOW_ALL_ORIGINS = env.bool("CORS_ALLOW_ALL_ORIGINS", default=DEBUG)
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])

# WebSocket Origin policy (see chat/ws_security.py). Staff (dashboard) WS
# connections are restricted to these origins; visitor connections from the
# embedded widget are accepted from any Origin. Defaults to the dashboard CORS
# allowlist (or any origin in DEBUG), overridable for split deployments.
WS_STAFF_ALLOWED_ORIGINS = env.list(
    "WS_STAFF_ALLOWED_ORIGINS",
    default=["*"] if DEBUG else CORS_ALLOWED_ORIGINS,
)

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- SiteChat relay config ---------------------------------------------------
# Redis-backed rate limit on visitor message sends (fixed window). Generous
# enough for normal chat, tight enough to blunt floods.
SITECHAT_SEND_RATE_MAX = env.int("SITECHAT_SEND_RATE_MAX", default=30)
SITECHAT_SEND_RATE_WINDOW_SECONDS = env.int(
    "SITECHAT_SEND_RATE_WINDOW_SECONDS", default=60
)
# Rate limit on WebSocket connection attempts per visitor.
SITECHAT_CONNECT_RATE_MAX = env.int("SITECHAT_CONNECT_RATE_MAX", default=20)
SITECHAT_CONNECT_RATE_WINDOW_SECONDS = env.int(
    "SITECHAT_CONNECT_RATE_WINDOW_SECONDS", default=60
)

# Dashboard session lifetime. A leaked token is usable only within this window.
SITECHAT_SESSION_TTL_HOURS = env.int("SITECHAT_SESSION_TTL_HOURS", default=12)

# Off-channel email notification (Celery → Resend) when no staff session is
# live. Left unset in dev: the task logs instead of calling Resend.
RESEND_API_KEY = env("RESEND_API_KEY", default="")
SITECHAT_NOTIFY_FROM = env(
    "SITECHAT_NOTIFY_FROM", default="SiteChat <notify@send.urbantrends.dev>"
)
SITECHAT_NOTIFY_TO = env("SITECHAT_NOTIFY_TO", default="")
