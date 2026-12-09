"""Dev helper: give an existing, verified user a real Monnify sandbox virtual account.

  python scripts/dev_provision.py --email you@example.com --bvn 22222222222
Use a made-up BVN in the sandbox. The real flow calls provision_salary_account right after KYC approval.
"""
import argparse

import psycopg
from psycopg.rows import dict_row

from app.config import settings
from app.services.monnify import MonnifyClient
from app.services.provisioning import provision_salary_account

ap = argparse.ArgumentParser()
ap.add_argument("--email", required=True)
ap.add_argument("--bvn")
ap.add_argument("--nin")
a = ap.parse_args()

with psycopg.connect(settings.database_url, row_factory=dict_row) as conn:
    u = conn.execute("SELECT id, first_name, last_name, email, email_verified_at FROM users WHERE email = %s",
                     (a.email.lower(),)).fetchone()
    if not u:
        raise SystemExit("no such user")
    out = provision_salary_account(conn, MonnifyClient(), user_id=u["id"],
                                   name=f"{u['first_name']} {u['last_name']}", email=u["email"], bvn=a.bvn, nin=a.nin)
    conn.commit()
    print(out)
