"""Saved baskets. Uses Postgres when DATABASE_URL is set, otherwise an in-memory dict (fine for local dev)."""
import json
import os
import time

from sqlalchemy import create_engine, text

_engine = None
_mem: dict[str, tuple[float, dict]] = {}


def _db():
    global _engine
    if _engine is not None:
        return _engine
    url = os.getenv("DATABASE_URL")
    if not url:
        return None
    if url.startswith("postgres://"):  # Render sometimes gives this legacy scheme
        url = "postgresql://" + url[len("postgres://"):]
    _engine = create_engine(url, pool_pre_ping=True)
    with _engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE IF NOT EXISTS baskets ("
            " id varchar PRIMARY KEY,"
            " created_at timestamptz NOT NULL DEFAULT now(),"
            " payload jsonb NOT NULL)"
        ))
    return _engine


def save_basket(basket_id: str, payload: dict) -> None:
    engine = _db()
    if engine is None:
        _mem[basket_id] = (time.time(), payload)
        return
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO baskets (id, payload) VALUES (:id, CAST(:p AS jsonb))"),
            {"id": basket_id, "p": json.dumps(payload)},
        )


def load_basket(basket_id: str) -> dict | None:
    engine = _db()
    if engine is None:
        item = _mem.get(basket_id)
        return item[1] if item else None
    with engine.begin() as conn:
        row = conn.execute(text("SELECT payload FROM baskets WHERE id = :id"), {"id": basket_id}).first()
    return row[0] if row else None


def recent_baskets(days: int = 7) -> list[dict]:
    engine = _db()
    if engine is None:
        cutoff = time.time() - days * 86400
        return [p for ts, p in _mem.values() if ts >= cutoff]
    with engine.begin() as conn:
        rows = conn.execute(
            text("SELECT payload FROM baskets WHERE created_at >= now() - make_interval(days => :d)"),
            {"d": days},
        ).all()
    return [r[0] for r in rows]
