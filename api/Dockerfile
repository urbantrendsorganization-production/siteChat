FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# System deps for psycopg + building wheels (PyNaCl needs libffi).
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential libpq-dev libffi-dev curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

# Default command runs the ASGI server; compose overrides for the worker.
CMD ["daphne", "-b", "0.0.0.0", "-p", "8000", "config.asgi:application"]
