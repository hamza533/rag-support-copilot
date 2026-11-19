"""Structured JSON logs with a request ID (or job ID) on every line.

Only IDs and metadata are logged: never secrets, document text, questions or personal data.
"""

import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
job_id_var: ContextVar[str | None] = ContextVar("job_id", default=None)

_STANDARD = set(logging.LogRecord("", 0, "", 0, "", None, None).__dict__) | {"message", "asctime"}
# Extra fields that must never reach logs even if a caller passes them by mistake.
_BLOCKED = {"password", "token", "email", "question", "text", "api_key", "cookie", "name"}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if rid := request_id_var.get():
            out["request_id"] = rid
        if jid := job_id_var.get():
            out["job_id"] = jid
        for k, v in record.__dict__.items():
            if k not in _STANDARD and not k.startswith("_"):
                out[k] = "[redacted]" if k in _BLOCKED else v
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level.upper())
    for noisy in ("httpx", "httpcore", "trafilatura", "sentence_transformers"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    # uvicorn's access log prints full query strings; our middleware logs requests instead.
    logging.getLogger("uvicorn.access").disabled = True
