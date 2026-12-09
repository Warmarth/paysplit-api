"""Send a signed fake Monnify SUCCESSFUL_TRANSACTION to the local API.

  python scripts/simulate_monnify_webhook.py --account 4116842646 --naira 600000
  (repeat with the same --reference to test duplicate protection)
"""
import argparse, hashlib, hmac, json, os, uuid

import httpx
from dotenv import load_dotenv

load_dotenv()
ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:8000/webhooks/monnify")
ap.add_argument("--account", required=True)
ap.add_argument("--naira", type=float, required=True)
ap.add_argument("--reference", default=f"MNFY|SIM|{uuid.uuid4().hex[:12]}")
a = ap.parse_args()

payload = {"eventType": "SUCCESSFUL_TRANSACTION", "eventData": {
    "product": {"type": "RESERVED_ACCOUNT", "reference": "sim"},
    "transactionReference": a.reference, "paymentReference": a.reference,
    "amountPaid": a.naira, "totalPayable": a.naira, "currency": "NGN", "paymentStatus": "PAID",
    "paymentMethod": "ACCOUNT_TRANSFER",
    "destinationAccountInformation": {"bankCode": "035", "bankName": "Wema bank", "accountNumber": a.account},
    "customer": {"name": "Simulated", "email": "sim@example.com"}}}
body = json.dumps(payload).encode()
sig = hmac.new(os.environ["MONNIFY_SECRET_KEY"].encode(), body, hashlib.sha512).hexdigest()
r = httpx.post(a.url, content=body, headers={"monnify-signature": sig, "content-type": "application/json"})
print(r.status_code, r.text, "| reference:", a.reference)
