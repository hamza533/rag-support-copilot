#!/bin/sh
# Runs migrations (under an advisory lock, safe with several replicas), then the API or worker.
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  alembic upgrade head
fi

case "${1:-api}" in
  api)
    # Graceful shutdown: uvicorn stops accepting requests, then the embedded worker
    # finishes or releases its job within SHUTDOWN_GRACE_S.
    exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" \
      --proxy-headers --forwarded-allow-ips="${FORWARDED_ALLOW_IPS:-127.0.0.1}" \
      --timeout-graceful-shutdown "${SHUTDOWN_GRACE_S:-20}"
    ;;
  worker)
    exec python -m app.cli worker
    ;;
  *)
    exec "$@"
    ;;
esac
