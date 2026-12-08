"""Tiny SQL migration runner: applies migrations/*.sql in order, once each."""
import pathlib
import sys

import psycopg

MIGRATIONS = pathlib.Path(__file__).resolve().parent.parent / "migrations"


def run(dsn: str) -> None:
    with psycopg.connect(dsn) as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
        )
        done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
        for f in sorted(MIGRATIONS.glob("*.sql")):
            if f.name in done:
                continue
            conn.execute(f.read_text())
            conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
            print("applied", f.name)
        conn.commit()


if __name__ == "__main__":
    from .config import settings

    run(settings.database_url)
    sys.exit(0)
