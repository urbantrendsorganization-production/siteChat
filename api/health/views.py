from django.db import connection
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    """Liveness/readiness probe.

    Returns 200 with a small JSON body. Checks the database connection so the
    probe reflects whether the API can actually serve requests, not just that
    the process is up. Redis/Channels are intentionally not probed here to keep
    the endpoint cheap and dependency-light for load balancers.
    """

    authentication_classes: list = []
    permission_classes: list = []

    def get(self, request):
        db_ok = True
        try:
            connection.ensure_connection()
        except Exception:
            db_ok = False

        status_code = 200 if db_ok else 503
        return Response(
            {
                "status": "ok" if db_ok else "degraded",
                "service": "sitechat-api",
                "checks": {"database": "ok" if db_ok else "error"},
            },
            status=status_code,
        )
