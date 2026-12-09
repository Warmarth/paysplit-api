"""Send a signed fake charge.success event to the local API.

  python scripts/simulate_paystack_webhook.py --account 0123456789 --naira 600000
  (run it twice with the same --reference to test duplicate protection)
Reads PAYSTACK_SECRET_KEY from the environment / .env.
"""
import argparse, hashlib, hmac, json, os, uuid

import httpx
from dotenv import load_dotenv

load_dotenv()
ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:8000/webhooks/paystack")
ap.add_argument("--account", required=True, help="the user's virtual account number")
ap.add_argument("--naira", type=float, required=True)
ap.add_argument("--reference", default=f"sim-{uuid.uuid4().hex[:12]}")
a = ap.parse_args()

payload = {
    "event": "charge.success",
    "data": {
        "id": abs(hash(a.reference)) % 10**10,
        "reference": a.reference,
        "status": "success",
        "channel": "dedicated_nuban",
        "amount": round(a.naira * 100),
        "currency": "NGN",
        "authorization": {"channel": "dedicated_nuban", "receiver_bank_account_number": a.account},
    },
}
body = json.dumps(payload).encode()
sig = hmac.new(os.environ["PAYSTACK_SECRET_KEY"].encode(), body, hashlib.sha512).hexdigest()
r = httpx.post(a.url, content=body, headers={"x-paystack-signature": sig, "content-type": "application/json"})
print(r.status_code, r.text, "| reference:", a.reference)
