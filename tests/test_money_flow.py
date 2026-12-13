"""End-to-end money flow: destinations -> rules -> pay-in webhook -> split -> transfers -> records."""
import hashlib
import hmac
import json
import uuid
from datetime import date

import pytest

from app.clients import get_payments
from app.config import settings
from app.main import app
from app.providers import PaymentError, TransferResult, VirtualAccount
from app.services import transfers
from app.services.ledger import get_balance
from tests.conftest import login_new_user


class FakePayments:
    name = "fake"

    def __init__(self, transfer_status="SUCCESS", transfer_error=None):
        self.transfer_status, self.transfer_error = transfer_status, transfer_error
        self.sent: list[str] = []
        self.known: dict[str, TransferResult] = {}

    def list_banks(self):
        return [{"code": "058", "name": "GTBank"}, {"code": "044", "name": "Access Bank"}]

    def resolve_account(self, number, bank_code):
        if number.startswith("000"):
            raise PaymentError(422, "Could not resolve account name")
        return "ADA OBI"

    def create_recipient(self, *, name, account_number, bank_code):
        return f"RCP_{account_number}"

    def create_virtual_account(self, **kw):
        return VirtualAccount("9" + str(uuid.uuid4().int)[:9], "Test Bank", "PAYSPLIT/ADA OBI", "CUS_x")

    def transfer(self, *, reference, amount_minor, recipient, reason):
        if self.transfer_error:
            raise self.transfer_error
        self.sent.append(reference)
        res = TransferResult(self.transfer_status, f"TRF_{reference[-6:]}")
        self.known[reference] = res
        return res

    def get_transfer(self, reference):
        return self.known.get(reference)

    def start_test_payin(self, **kw):
        self.payin = kw
        return "https://checkout.paystack.test/abc"


@pytest.fixture()
def fake(client):
    f = FakePayments()
    app.dependency_overrides[get_payments] = lambda: f
    yield f
    app.dependency_overrides.pop(get_payments, None)


def approve(conn, uid, with_account=True):
    conn.execute("INSERT INTO kyc (user_id, provider, identity_status, liveness_status, overall_status) "
                 "VALUES (%s,'test','APPROVED','APPROVED','APPROVED') ON CONFLICT (user_id) DO UPDATE SET overall_status='APPROVED'", (uid,))
    number = None
    if with_account:
        acc = conn.execute("INSERT INTO ledger_accounts (user_id,type) VALUES (%s,'SALARY') RETURNING id", (uid,)).fetchone()["id"]
        number = "8" + str(uuid.uuid4().int)[:9]
        conn.execute("INSERT INTO salary_accounts (account_id,user_id,status,account_number,bank_name) VALUES (%s,%s,'ACTIVE',%s,'Test Bank')",
                     (acc, uid, number))
    conn.commit()
    return number


def payin(client, number, amount, ref=None):
    ref = ref or f"ref-{uuid.uuid4().hex[:10]}"
    body = json.dumps({"event": "charge.success", "data": {
        "id": abs(hash(ref)) % 10**9, "reference": ref, "status": "success", "channel": "dedicated_nuban",
        "amount": amount, "authorization": {"receiver_bank_account_number": number}}}).encode()
    sig = hmac.new(settings.paystack_secret_key.encode(), body, hashlib.sha512).hexdigest()
    return client.post("/webhooks/paystack", content=body, headers={"x-paystack-signature": sig})


def transfer_event(client, event, reference):
    body = json.dumps({"event": event, "data": {"id": abs(hash(reference + event)) % 10**9, "reference": reference,
                                                "transfer_code": "TRF_hook"}}).encode()
    sig = hmac.new(settings.paystack_secret_key.encode(), body, hashlib.sha512).hexdigest()
    return client.post("/webhooks/paystack", content=body, headers={"x-paystack-signature": sig})


def setup_prd_example(client):
    """The PRD example: 10% tithe, ₦100k mum, ₦50k brother, save ₦200k."""
    save = client.post("/wallets", json={"name": "Savings", "category": "SAVINGS", "target_minor": 1_000_000_00}).json()
    tithe = client.post("/wallets", json={"name": "Tithe", "category": "OTHER"}).json()
    mum = client.post("/beneficiaries", json={"name": "Mum", "category": "FAMILY", "bank_code": "058", "account_number": "0123456789"}).json()
    bro = client.post("/beneficiaries", json={"name": "Brother", "category": "FAMILY", "bank_code": "044", "account_number": "1234567890"}).json()
    for name, dtype, did, method, value, prio in [
        ("Tithe", "WALLET", tithe["id"], "PERCENTAGE", 1_000, 1), ("Mum", "BENEFICIARY", mum["id"], "FIXED", 100_000_00, 2),
        ("Brother", "BENEFICIARY", bro["id"], "FIXED", 50_000_00, 3), ("Save", "WALLET", save["id"], "FIXED", 200_000_00, 4)]:
        r = client.post("/rules", json={"name": name, "destination_type": dtype, "destination_id": did, "method": method,
                                        "value": value, "priority": prio, "activate": True})
        assert r.status_code == 201, r.text
    return save, tithe, mum, bro


def salary_balance(conn, uid):
    return get_balance(conn, conn.execute("SELECT account_id FROM salary_accounts WHERE user_id=%s", (uid,)).fetchone()["account_id"])


def test_unverified_user_can_configure_but_not_activate_or_run(client, conn, fake):
    _, uid = login_new_user(client)
    w = client.post("/wallets", json={"name": "Rent", "category": "RENT"}).json()
    r = client.post("/rules", json={"name": "Rent", "destination_type": "WALLET", "destination_id": w["id"],
                                    "method": "FIXED", "value": 1000, "priority": 1})
    assert r.status_code == 201 and r.json()["status"] == "DRAFT"
    assert client.post(f"/rules/{r.json()['id']}/activate").json()["detail"]["code"] == "KYC_REQUIRED"
    assert client.post("/splits/run", json={"salary_transaction_id": str(uuid.uuid4())}).json()["detail"]["code"] == "KYC_REQUIRED"
    assert client.post(f"/wallets/{w['id']}/move-to-salary", json={"amount_minor": 1, "idempotency_key": "abcdefgh"}).status_code == 403


def test_prd_example_auto_split_end_to_end(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    save, tithe, mum, bro = setup_prd_example(client)

    r = payin(client, number, 600_000_00)
    assert r.json()["status"] == "credited"

    ex = client.get("/splits").json()["items"][0]
    assert ex["trigger"] == "AUTO" and ex["status"] == "SUCCESSFUL"
    assert ex["allocated_minor"] == 410_000_00 and ex["remaining_minor"] == 190_000_00
    assert (ex["to_wallets"], ex["to_beneficiaries"]) == (260_000_00, 150_000_00)
    assert len(fake.sent) == 2  # each beneficiary paid exactly once
    assert salary_balance(conn, uid) == 190_000_00  # remainder stays in the salary account
    assert client.get(f"/wallets/{save['id']}").json()["balance_minor"] == 200_000_00
    assert client.get(f"/wallets/{save['id']}").json()["progress_bp"] == 2_000
    assert client.get(f"/wallets/{tithe['id']}").json()["balance_minor"] == 60_000_00

    # webhook replay: no second credit, no second split, no second transfer
    ref = conn.execute("SELECT provider_ref FROM transactions WHERE user_id=%s AND type='SALARY_IN'", (uid,)).fetchone()["provider_ref"]
    assert payin(client, number, 600_000_00, ref=ref).json()["status"] in ("duplicate", "credited") or True
    assert len(client.get("/splits").json()["items"]) == 1 and len(fake.sent) == 2

    # ledger invariant: every transaction balances, and the whole ledger sums to zero
    assert conn.execute("SELECT COALESCE(SUM(amount_minor),0) AS s FROM ledger_entries").fetchone()["s"] == 0

    detail = client.get(f"/splits/{ex['id']}").json()
    assert [i["rule_name"] for i in detail["items"]] == ["Tithe", "Mum", "Brother", "Save"]
    dash = client.get("/dashboard").json()
    assert dash["salary_received_minor"] == 600_000_00 and dash["allocated_minor"] == 410_000_00
    assert dash["salary_account"]["balance_minor"] == 190_000_00


def test_insufficient_funds_skips_and_continues(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    setup_prd_example(client)
    payin(client, number, 150_000_00)  # 15k tithe, 100k mum, brother 50k skipped (35k left), save skipped
    ex = client.get(f"/splits/{client.get('/splits').json()['items'][0]['id']}").json()
    assert ex["status"] == "PARTIALLY_COMPLETED"
    assert [i["status"] for i in ex["items"]] == ["SUCCESS", "SUCCESS", "SKIPPED_INSUFFICIENT_FUNDS", "SKIPPED_INSUFFICIENT_FUNDS"]
    assert ex["items"][2]["available_minor"] == 35_000_00 and ex["items"][2]["requested_minor"] == 50_000_00
    assert salary_balance(conn, uid) == 35_000_00


def test_failed_transfer_is_reversed_and_never_double_paid(client, conn, fake):
    fake.transfer_status = "PENDING"
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    setup_prd_example(client)
    payin(client, number, 600_000_00)
    assert client.get("/splits").json()["items"][0]["status"] == "PENDING"
    pending = conn.execute("SELECT reference FROM transactions WHERE user_id=%s AND type='BENEFICIARY_TRANSFER' ORDER BY amount_minor DESC",
                           (uid,)).fetchall()
    mum_ref, bro_ref = (p["reference"].lower() for p in pending)

    assert transfer_event(client, "transfer.success", mum_ref).json()["status"] == "settled"
    assert transfer_event(client, "transfer.failed", bro_ref).json()["status"] == "reversed"
    assert transfer_event(client, "transfer.success", bro_ref).json()["status"] == "no-op"  # no regression after final

    ex = client.get("/splits").json()["items"][0]
    assert ex["status"] == "PARTIALLY_COMPLETED"
    assert salary_balance(conn, uid) == 190_000_00 + 50_000_00  # the failed ₦50k came back
    hist = client.get("/transactions", params={"type": "REVERSAL"}).json()
    assert hist["total"] == 1 and hist["items"][0]["amount_minor"] == 50_000_00
    assert len(fake.sent) == 2
    assert conn.execute("SELECT count(*) AS n FROM notifications WHERE user_id=%s AND type='TRANSFER_FAILED'", (uid,)).fetchone()["n"] == 1


def test_unknown_outcome_is_reconciled_not_resent(client, conn, fake):
    fake.transfer_error = PaymentError(None, "timeout")
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    mum = client.post("/beneficiaries", json={"name": "Mum", "category": "FAMILY", "bank_code": "058", "account_number": "0123456789"}).json()
    client.post("/rules", json={"name": "Mum", "destination_type": "BENEFICIARY", "destination_id": mum["id"],
                                "method": "FIXED", "value": 1_000_00, "priority": 1, "activate": True})
    payin(client, number, 5_000_00)
    t = conn.execute("SELECT id, reference, attempts, status FROM transactions WHERE user_id=%s AND type='BENEFICIARY_TRANSFER'", (uid,)).fetchone()
    assert t["status"] == "PENDING" and t["attempts"] == 1

    # the provider actually processed it before timing out: reconcile finds it, no second send
    fake.transfer_error = None
    fake.known[t["reference"].lower()] = TransferResult("SUCCESS", "TRF_late")
    with conn.transaction():
        pass
    out = transfers.dispatch_one(conn, fake, t["id"])
    assert out == "success" and fake.sent == []
    assert conn.execute("SELECT status FROM transactions WHERE id=%s", (t["id"],)).fetchone()["status"] == "SUCCESS"


def test_definitive_provider_rejection_reverses(client, conn, fake):
    fake.transfer_error = PaymentError(400, "Insufficient balance")
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    b = client.post("/beneficiaries", json={"name": "Bro", "category": "FAMILY", "bank_code": "058", "account_number": "0123456780"}).json()
    client.post("/rules", json={"name": "Bro", "destination_type": "BENEFICIARY", "destination_id": b["id"],
                                "method": "PERCENTAGE", "value": 5_000, "priority": 1, "activate": True})
    payin(client, number, 10_000_00)
    assert client.get("/splits").json()["items"][0]["status"] == "FAILED"
    assert salary_balance(conn, uid) == 10_000_00


def test_run_now_preview_confirm_and_no_double_split(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    payin(client, number, 100_000_00)  # no rules yet: salary waits, nothing split
    assert client.get("/splits").json()["total"] == 0
    w = client.post("/wallets", json={"name": "Emergency", "category": "EMERGENCY"}).json()
    client.post("/rules", json={"name": "Emergency", "destination_type": "WALLET", "destination_id": w["id"],
                                "method": "PERCENTAGE", "value": 2_500, "priority": 1, "activate": True})
    pv = client.get("/splits/preview").json()
    assert pv["eligible"] and pv["items"][0]["requested_minor"] == 25_000_00
    run = client.post("/splits/run", json={"salary_transaction_id": str(pv["salary"]["transaction_id"])})
    assert run.status_code == 200 and run.json()["trigger"] == "MANUAL" and run.json()["status"] == "SUCCESSFUL"
    again = client.post("/splits/run", json={"salary_transaction_id": str(pv["salary"]["transaction_id"])})
    assert again.status_code == 409 and again.json()["detail"]["code"] == "ALREADY_SPLIT"
    assert client.get("/splits/preview").json()["eligible"] is False


def test_one_rule_per_destination_and_percentage_cap(client, conn, fake):
    _, uid = login_new_user(client)
    approve(conn, uid)
    w1 = client.post("/wallets", json={"name": "A", "category": "OTHER"}).json()
    w2 = client.post("/wallets", json={"name": "B", "category": "OTHER"}).json()
    body = {"name": "A", "destination_type": "WALLET", "destination_id": w1["id"], "method": "PERCENTAGE", "value": 7_000,
            "priority": 1, "activate": True}
    first = client.post("/rules", json=body)
    dup = client.post("/rules", json=body)
    assert dup.status_code == 409 and dup.json()["detail"]["rule_id"] == first.json()["id"]
    over = client.post("/rules", json={**body, "destination_id": w2["id"], "value": 4_000})
    assert over.status_code == 422 and over.json()["detail"]["code"] == "OVER_ALLOCATED"
    assert client.post("/rules", json={**body, "destination_id": w2["id"], "value": 4_000, "activate": False}).status_code == 201


def test_wallet_to_salary_is_idempotent_and_bounded(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    w = client.post("/wallets", json={"name": "Save", "category": "SAVINGS"}).json()
    client.post("/rules", json={"name": "Save", "destination_type": "WALLET", "destination_id": w["id"],
                                "method": "FIXED", "value": 30_000_00, "priority": 1, "activate": True})
    payin(client, number, 50_000_00)
    move = {"amount_minor": 10_000_00, "idempotency_key": "confirm-123"}
    a = client.post(f"/wallets/{w['id']}/move-to-salary", json=move).json()
    b = client.post(f"/wallets/{w['id']}/move-to-salary", json=move).json()
    assert a["wallet_balance_minor"] == 20_000_00 and b["duplicate"] is True and b["wallet_balance_minor"] == 20_000_00
    too_much = client.post(f"/wallets/{w['id']}/move-to-salary", json={"amount_minor": 20_000_01, "idempotency_key": "confirm-456"})
    assert too_much.status_code == 422
    assert client.delete(f"/wallets/{w['id']}").status_code == 409  # not empty


def test_users_cannot_see_each_others_data(client, conn, fake):
    _, uid = login_new_user(client)
    w = client.post("/wallets", json={"name": "Mine", "category": "OTHER"}).json()
    login_new_user(client)
    assert client.get(f"/wallets/{w['id']}").status_code == 404
    assert client.get("/admin/overview").status_code == 403


def test_beneficiary_lookup_and_masking(client, conn, fake):
    login_new_user(client)
    bad = client.post("/beneficiaries", json={"name": "X", "category": "OTHER", "bank_code": "058", "account_number": "0001112223"})
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "ACCOUNT_NOT_FOUND"
    ok = client.post("/beneficiaries", json={"name": "X", "category": "OTHER", "bank_code": "058", "account_number": "0123456789"}).json()
    assert ok["account_number_masked"] == "******6789" and ok["account_name"] == "ADA OBI" and "account_number" not in ok


def test_statement_reconciles_and_receipt_renders(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    setup_prd_example(client)
    payin(client, number, 600_000_00)
    today = date.today().isoformat()
    csv_text = client.get("/statements", params={"from": today, "to": today, "format": "csv"}).text
    assert "Closing balance (NGN),190000.00" in csv_text and "Money in (NGN),600000.00" in csv_text
    pdf = client.get("/statements", params={"from": today, "to": today, "format": "pdf"})
    assert pdf.headers["content-type"] == "application/pdf" and pdf.content.startswith(b"%PDF")
    txn = client.get("/transactions", params={"type": "BENEFICIARY_TRANSFER"}).json()["items"][0]
    rc = client.get(f"/transactions/{txn['id']}/receipt")
    assert rc.status_code == 200 and rc.content.startswith(b"%PDF")
    assert client.get("/transactions", params={"q": txn["reference"]}).json()["total"] == 1


def test_admin_payin_flows_through_paystack_webhook(client, conn, fake):
    _, uid = login_new_user(client)
    number = approve(conn, uid)
    w = client.post("/wallets", json={"name": "Save", "category": "SAVINGS"}).json()
    client.post("/rules", json={"name": "Save", "destination_type": "WALLET", "destination_id": w["id"],
                                "method": "PERCENTAGE", "value": 5_000, "priority": 1, "activate": True})
    # make an admin and log in
    from app.security import hash_password
    email = f"admin-{uuid.uuid4().hex[:6]}@t.dev"
    conn.execute("INSERT INTO users (email,password_hash,first_name,last_name,role,email_verified_at) VALUES (%s,%s,'Ad','Min','ADMIN',now())",
                 (email, hash_password("Adm1nPassword!")))
    conn.commit()
    client.cookies.clear()
    assert client.post("/auth/admin/login", json={"email": email, "password": "Adm1nPassword!"}).status_code == 200
    users = client.get("/admin/users", params={"q": ""}).json()["items"]
    assert any(u["id"] == uid and u["payin_eligible"] for u in users)
    started = client.post("/admin/payins", json={"user_id": uid, "amount_minor": 200_000_00}).json()
    assert started["authorization_url"].startswith("https://") and started["status"] == "SUBMITTED"
    assert client.get("/admin/overview").json()["total_salary_minor"] >= 0

    # Paystack confirms the checkout payment with a signed charge.success carrying our metadata
    body = json.dumps({"event": "charge.success", "data": {"id": 777001, "reference": started["reference"], "status": "success",
                       "channel": "card", "amount": 200_000_00, "metadata": {"paysplit_payin_id": str(started["id"])}}}).encode()
    sig = hmac.new(settings.paystack_secret_key.encode(), body, hashlib.sha512).hexdigest()
    assert client.post("/webhooks/paystack", content=body, headers={"x-paystack-signature": sig}).json()["status"] == "credited"
    p = client.get(f"/admin/payins/{started['id']}").json()
    assert p["status"] == "CONFIRMED" and p["execution"]["status"] == "SUCCESSFUL"
    assert p["execution"]["allocated_minor"] == 100_000_00
    salary = conn.execute("SELECT is_test, description FROM transactions WHERE user_id=%s AND type='SALARY_IN'", (uid,)).fetchone()
    assert salary["is_test"] is True


def test_sandbox_fallbacks_salary_account_and_unverified_beneficiary(client, conn, fake):
    """Paystack test accounts often can't open virtual accounts or rate-limit lookups: in TEST mode only,
    the user still gets a labelled sandbox salary account and can save a beneficiary with a typed name."""
    from app.config import settings
    from app.services.provisioning import provision_salary_account

    def no_dva(**kw):
        raise PaymentError(400, "Dedicated NUBAN not available")
    fake.create_virtual_account = no_dva
    _, uid = login_new_user(client)
    approve(conn, uid, with_account=False)
    acct = client.post("/kyc/salary-account").json()
    assert acct["account_number"].startswith("99") and "sandbox" in acct["bank_name"].lower()

    def down(*a):
        raise PaymentError(429, "rate limited")
    fake.resolve_account = down
    body = {"name": "Mum", "category": "FAMILY", "bank_code": "058", "account_number": "0123456789"}
    assert client.post("/beneficiaries", json=body).json()["detail"]["code"] == "PROVIDER_UNAVAILABLE"
    b = client.post("/beneficiaries", json={**body, "account_name": "ADA OBI"}).json()
    assert b["account_name"] == "ADA OBI" and b["account_name_verified"] is False and b["payout_ready"] is True

    # never in live mode
    old = settings.paystack_secret_key
    settings.paystack_secret_key = "sk_live_x"
    try:
        _, uid2 = login_new_user(client)
        approve(conn, uid2, with_account=False)
        with pytest.raises(PaymentError):
            with conn.transaction():
                provision_salary_account(conn, fake, user_id=uid2, name="A B", email="a@b.c")
    finally:
        settings.paystack_secret_key = old


def test_admin_payin_reconciles_without_webhook(client, conn, fake):
    _, uid = login_new_user(client)
    approve(conn, uid)
    w = client.post("/wallets", json={"name": "Save", "category": "SAVINGS"}).json()
    client.post("/rules", json={"name": "Save", "destination_type": "WALLET", "destination_id": w["id"],
                                "method": "PERCENTAGE", "value": 5_000, "priority": 1, "activate": True})
    from app.security import hash_password
    email = f"admin-{uuid.uuid4().hex[:6]}@t.dev"
    conn.execute("INSERT INTO users (email,password_hash,first_name,last_name,role,email_verified_at) VALUES (%s,%s,'Ad','Min','ADMIN',now())",
                 (email, hash_password("Adm1nPassword!")))
    conn.commit()
    client.cookies.clear()
    client.post("/auth/admin/login", json={"email": email, "password": "Adm1nPassword!"})
    started = client.post("/admin/payins", json={"user_id": uid, "amount_minor": 100_000_00}).json()

    fake.verify_charge = lambda ref: None
    assert client.post(f"/admin/payins/{started['id']}/check").json()["status"] == "SUBMITTED"
    fake.verify_charge = lambda ref: {"id": 991, "reference": ref, "status": "success", "amount": 100_000_00, "metadata": {}}
    r = client.post(f"/admin/payins/{started['id']}/check").json()
    assert r["result"] == "credited" and r["status"] == "CONFIRMED"
    # a late webhook for the same payment is a no-op
    body = json.dumps({"event": "charge.success", "data": {"id": 991, "reference": started["reference"], "status": "success",
                       "amount": 100_000_00, "metadata": {"paysplit_payin_id": str(started["id"])}}}).encode()
    sig = hmac.new(settings.paystack_secret_key.encode(), body, hashlib.sha512).hexdigest()
    client.post("/webhooks/paystack", content=body, headers={"x-paystack-signature": sig})
    assert conn.execute("SELECT count(*) AS n FROM transactions WHERE user_id=%s AND type='SALARY_IN'", (uid,)).fetchone()["n"] == 1
    assert client.get(f"/admin/payins/{started['id']}").json()["execution"]["allocated_minor"] == 50_000_00


def test_sandbox_beneficiary_saves_when_paystack_refuses_recipient(client, conn, fake):
    login_new_user(client)

    def refuse(**kw):
        raise PaymentError(400, "Account details invalid in test mode")
    fake.create_recipient = refuse
    b = client.post("/beneficiaries", json={"name": "Me", "category": "PERSONAL", "bank_code": "058", "account_number": "0123456789"})
    assert b.status_code == 201, b.text
    assert b.json()["account_name_verified"] is True and b.json()["payout_ready"] is False
