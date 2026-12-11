"""Creates (or promotes) an admin account. Admins can't self-register.

    python -m scripts.create_admin admin@example.com "First" "Last"
The password is read from the ADMIN_PASSWORD env var or prompted (never passed on the command line).
"""
import getpass
import os
import sys

import psycopg

from app.config import settings
from app.schemas import check_password
from app.security import hash_password


def main() -> None:
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    email, first, last = sys.argv[1].lower(), sys.argv[2], sys.argv[3]
    pw = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Admin password: ")
    check_password(pw)
    with psycopg.connect(settings.database_url) as c:
        c.execute(
            "INSERT INTO users (email, password_hash, first_name, last_name, role, email_verified_at) "
            "VALUES (%s,%s,%s,%s,'ADMIN', now()) ON CONFLICT (email) DO UPDATE SET role='ADMIN', password_hash=EXCLUDED.password_hash",
            (email, hash_password(pw), first, last))
        c.execute("INSERT INTO audit_log (action, entity_type, metadata) VALUES ('admin_created_by_script','user', jsonb_build_object('email_domain', split_part(%s,'@',2)))", (email,))
    print(f"Admin ready: {email}")


if __name__ == "__main__":
    main()
