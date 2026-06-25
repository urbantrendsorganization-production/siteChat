"""Redis-backed transient relay state: rate limiting and staff presence.

Uses redis.asyncio so it can be awaited directly from the Channels consumer.
None of this touches message content — it's routing/abuse metadata only.
"""
from __future__ import annotations

import redis.asyncio as aioredis
from django.conf import settings

_client: aioredis.Redis | None = None


def get_redis() -> aioredis.Redis:
    global _client
    if _client is None:
        _client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
    return _client


async def _fixed_window_allow(key: str, limit: int, window: int) -> bool:
    """Fixed-window counter. Returns True if the action is within the limit.

    INCR then EXPIRE ... NX in one pipeline so a crash between the two can't
    leave a TTL-less (immortal) key whose counter never resets. EXPIRE NX
    (Redis 7+) only sets the TTL when one isn't already present.
    """
    redis = get_redis()
    pipe = redis.pipeline()
    pipe.incr(key)
    pipe.expire(key, window, nx=True)
    count, _ = await pipe.execute()
    return count <= limit


async def allow_send(visitor_id: str) -> bool:
    return await _fixed_window_allow(
        f"sitechat:rl:send:{visitor_id}",
        settings.SITECHAT_SEND_RATE_MAX,
        settings.SITECHAT_SEND_RATE_WINDOW_SECONDS,
    )


async def allow_connect(visitor_id: str) -> bool:
    return await _fixed_window_allow(
        f"sitechat:rl:connect:{visitor_id}",
        settings.SITECHAT_CONNECT_RATE_MAX,
        settings.SITECHAT_CONNECT_RATE_WINDOW_SECONDS,
    )


def _staff_key(business_id: str) -> str:
    return f"sitechat:staff_online:{business_id}"


async def staff_connected(business_id: str) -> None:
    await get_redis().incr(_staff_key(business_id))


async def staff_disconnected(business_id: str) -> None:
    redis = get_redis()
    # Never let the counter drift negative if a decrement outlives its increment.
    new = await redis.decr(_staff_key(business_id))
    if new < 0:
        await redis.set(_staff_key(business_id), 0)


async def staff_online_count(business_id: str) -> int:
    value = await get_redis().get(_staff_key(business_id))
    return int(value) if value else 0
