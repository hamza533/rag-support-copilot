"""Admin authentication: Argon2 passwords, server-side sessions, CSRF, roles.

- The session cookie is httpOnly + Secure + SameSite=Lax and holds a random token; the
  database stores only an HMAC of it, so a database leak doesn't leak live sessions.
- State-changing requests need the `X-CSRF-Token` header to match the session's CSRF token.
- Roles: `admin` (everything) and `editor` (manage sources, view conversations and leads).
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.models import Session as DbSession
from app.models import User

COOKIE = "rsc_session"
ROLES = ("admin", "editor")
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

_hasher = PasswordHasher()
# Verified against when the email doesn't exist, so response time doesn't reveal accounts.
_DUMMY_HASH = _hasher.hash("not-a-real-password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def _token_hash(token: str) -> str:
    key = get_settings().session_secret.encode()
    return hmac.new(key, token.encode(), hashlib.sha256).hexdigest()


async def authenticate(session: AsyncSession, email: str, password: str) -> User | None:
    user = await session.scalar(select(User).where(User.email == email.strip().lower()))
    if user is None or not user.is_active:
        verify_password(_DUMMY_HASH, password)
        return None
    if not verify_password(user.password_hash, password):
        return None
    if _hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.last_login_at = datetime.now(UTC)
    return user


async def start_session(session: AsyncSession, user: User, response: Response) -> str:
    s = get_settings()
    token = secrets.token_urlsafe(32)
    csrf = secrets.token_urlsafe(24)
    session.add(
        DbSession(
            token_hash=_token_hash(token),
            user_id=user.id,
            csrf_token=csrf,
            expires_at=datetime.now(UTC) + timedelta(hours=s.session_ttl_hours),
        )
    )
    response.set_cookie(
        COOKIE,
        token,
        max_age=s.session_ttl_hours * 3600,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )
    return csrf


async def end_session(session: AsyncSession, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        await session.execute(delete(DbSession).where(DbSession.token_hash == _token_hash(token)))
    response.delete_cookie(COOKIE, path="/")


class AuthContext:
    def __init__(self, user: User, db_session: DbSession) -> None:
        self.user = user
        self.session = db_session

    @property
    def is_admin(self) -> bool:
        return self.user.role == "admin"


async def current_auth(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> AuthContext:
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "not signed in")
    row = await session.get(DbSession, _token_hash(token))
    if row is None or row.expires_at <= datetime.now(UTC):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "session expired")
    user = await session.get(User, row.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "account disabled")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get("x-csrf-token", "")
        if not sent or not hmac.compare_digest(sent, row.csrf_token):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "missing or invalid CSRF token")
    return AuthContext(user, row)


def require_role(*roles: str) -> Callable[[AuthContext], Awaitable[AuthContext]]:
    async def dep(auth: Annotated[AuthContext, Depends(current_auth)]) -> AuthContext:
        if auth.user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "your role can't do this")
        return auth

    return dep


Editor = Annotated[AuthContext, Depends(require_role("admin", "editor"))]
Admin = Annotated[AuthContext, Depends(require_role("admin"))]


def block_in_demo() -> None:
    """Dependency for admin mutations: the public demo is read-only."""
    if get_settings().demo_mode:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Changes are disabled in the public demo (DEMO_MODE=true)."
        )
