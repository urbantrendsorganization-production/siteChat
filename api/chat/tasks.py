"""Off-channel notification tasks.

Fired when a visitor message arrives and no staff session is live. The task
only ever sees routing metadata (which business, which conversation) — never
message content, which it couldn't decrypt anyway.
"""
import json
import logging
import urllib.error
import urllib.request

from celery import shared_task
from django.conf import settings

logger = logging.getLogger(__name__)

_RESEND_ENDPOINT = "https://api.resend.com/emails"


@shared_task(
    ignore_result=True,
    autoretry_for=(urllib.error.URLError,),
    retry_backoff=True,
    max_retries=3,
)
def notify_new_message(business_id: str, conversation_id: str) -> None:
    subject = "New SiteChat message"
    body = (
        f"A visitor sent a new message to business {business_id} "
        f"(conversation {conversation_id}). Open the dashboard to reply."
    )

    # Dev default: no Resend key / recipient configured, so just log.
    if not settings.RESEND_API_KEY or not settings.SITECHAT_NOTIFY_TO:
        logger.info("notify_new_message (no email configured): %s", body)
        return

    payload = json.dumps(
        {
            "from": settings.SITECHAT_NOTIFY_FROM,
            "to": [settings.SITECHAT_NOTIFY_TO],
            "subject": subject,
            "text": body,
        }
    ).encode()
    request = urllib.request.Request(
        _RESEND_ENDPOINT,
        data=payload,
        headers={
            "Authorization": f"Bearer {settings.RESEND_API_KEY}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as resp:
            resp.read()
    except urllib.error.URLError as exc:
        # Re-raise so Celery's autoretry_for retries transient failures.
        logger.warning("Resend notification failed, will retry: %s", exc)
        raise
