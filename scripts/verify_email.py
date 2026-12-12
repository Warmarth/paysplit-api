"""Marks a user's email as verified, or creates a ready-to-use test user. For testing when email delivery is down.

    python -m scripts.verify_email someone@example.com
    DEMO_PASSWORD='Str0ngPassw0rd' python -m scripts.verify_email someone@example.com --create First Last

Only reachable from a shell on the server (e.g. Render Shell), never over HTTP. Every use is audited.
"""
import os
import sys

import psycopg

from app.config import settings
from app.schemas import check_password
from app.security import hash_password


def main() -> None:
    args = sys.argv[1:]
    if not args or (len(args) not in (1, 4)) or (len(args) == 4 and args[1] != "--create"):
        sys.exit(__doc__)
    email = args[0].strip().lower()
    with psycopg.connect(settings.database_url) as c:
        if len(args) == 4:
            pw = os.environ.get("DEMO_PASSWORD")
            if not pw:
                sys.exit("Set DEMO_PASSWORD to the password for the new user.")
            check_password(pw)
            c.execute(
                "INSERT INTO users (email, password_hash, first_name, last_name, email_verified_at) "
                "VALUES (%s,%s,%s,%s, now()) ON CONFLICT (email) DO NOTHING",
                (email, hash_password(pw), args[2], args[3]),
            )
        row = c.execute("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) "
                        "WHERE email = %s RETURNING id, role", (email,)).fetchone()
        if not row:
            sys.exit(f"No user with email {email}. Register first, or use --create.")
        c.execute("INSERT INTO audit_log (actor_id, action, entity_type, entity_id) "
                  "VALUES (%s, 'email_verified_by_script', 'user', %s)", (row[0], str(row[0])))
    print(f"Email verified: {email}. They can sign in now.")


if __name__ == "__main__":
    main()
