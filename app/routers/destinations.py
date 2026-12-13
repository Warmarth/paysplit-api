"""Wallets, beneficiaries and bank lookup. Every query is scoped to the signed-in user."""
import logging
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, StringConstraints

from ..clients import get_payments
from ..db import get_conn
from ..deps import require_kyc_approved, verified_user
from ..limits import limiter
from ..providers import PaymentError
from ..services.audit import audit
from ..services.ledger import Entry, InsufficientFunds, get_balance, post_transaction
from ..services.splits import salary_account_id

router = APIRouter(tags=["wallets & beneficiaries"])
log = logging.getLogger("beneficiaries")

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=280)]
WalletCategory = Literal["SAVINGS", "EMERGENCY", "RENT", "BILLS", "EDUCATION", "TRAVEL", "INVESTMENT", "OTHER"]
BeneficiaryCategory = Literal["FAMILY", "PERSONAL", "RENT", "UTILITIES", "EDUCATION", "BILLS", "OTHER"]
MAX_KOBO = 10**13  # ₦100bn: rejects absurd inputs well before BIGINT


def mask(number: str | None) -> str | None:
    return ("******" + number[-4:]) if number else None


def rule_for(conn, *, wallet_id=None, beneficiary_id=None) -> dict | None:
    col, val = ("wallet_id", wallet_id) if wallet_id else ("beneficiary_id", beneficiary_id)
    return conn.execute(
        f"SELECT id, name, method, value, priority, status FROM split_rules WHERE {col} = %s AND deleted_at IS NULL",
        (val,),
    ).fetchone()


@router.get("/banks")
def banks(user: dict = Depends(verified_user), payments=Depends(get_payments)):
    try:
        return {"banks": payments.list_banks()}
    except PaymentError:
        raise HTTPException(503, {"code": "PROVIDER_UNAVAILABLE", "message": "Bank list is temporarily unavailable."})


@router.get("/banks/resolve")
@limiter.limit("20/minute")
def resolve(request: Request, bank_code: str = Query(pattern=r"^\w{2,10}$"),
            account_number: str = Query(pattern=r"^\d{10}$"),
            user: dict = Depends(verified_user), payments=Depends(get_payments)):
    try:
        return {"account_name": payments.resolve_account(account_number, bank_code)}
    except PaymentError as e:
        if e.definitive:
            raise HTTPException(422, {"code": "ACCOUNT_NOT_FOUND", "message": "We couldn't find that account. Check the number and bank."})
        raise HTTPException(503, {"code": "PROVIDER_UNAVAILABLE", "message": "Account lookup is temporarily unavailable."})


class WalletIn(BaseModel):
    name: Text
    category: WalletCategory
    target_minor: int | None = Field(default=None, gt=0, le=MAX_KOBO)
    description: LongText | None = None


class WalletPatch(BaseModel):
    name: Text | None = None
    category: WalletCategory | None = None
    target_minor: int | None = Field(default=None, gt=0, le=MAX_KOBO)
    description: LongText | None = None


def wallet_view(conn, wallet: dict) -> dict:
    bal = get_balance(conn, wallet["account_id"])
    totals = conn.execute(
        "SELECT COALESCE(SUM(amount_minor) FILTER (WHERE type='WALLET_ALLOCATION' AND status='SUCCESS'),0)::bigint AS allocated, "
        "COALESCE(SUM(amount_minor) FILTER (WHERE type='WALLET_TO_SALARY' AND status='SUCCESS'),0)::bigint AS moved_out, "
        "COALESCE(SUM(amount_minor) FILTER (WHERE status='PENDING'),0)::bigint AS pending "
        "FROM transactions WHERE wallet_id = %s", (wallet["id"],)).fetchone()
    target = wallet["target_minor"]
    return {
        "id": wallet["id"], "name": wallet["name"], "category": wallet["category"], "description": wallet["description"],
        "target_minor": target, "balance_minor": bal,
        "progress_bp": min(bal * 10_000 // target, 10_000) if target else None,  # basis points, capped at 100%
        "total_allocated_minor": totals["allocated"], "total_moved_to_salary_minor": totals["moved_out"],
        "pending_minor": totals["pending"], "created_at": wallet["created_at"],
        "rule": rule_for(conn, wallet_id=wallet["id"]),
    }


def get_wallet(conn, user_id, wallet_id) -> dict:
    wallet = conn.execute("SELECT * FROM wallets WHERE id=%s AND user_id=%s AND deleted_at IS NULL", (wallet_id, user_id)).fetchone()
    if not wallet:
        raise HTTPException(404, "Wallet not found")
    return wallet


@router.get("/wallets")
def list_wallets(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    rows = conn.execute("SELECT * FROM wallets WHERE user_id=%s AND deleted_at IS NULL ORDER BY created_at", (user["id"],)).fetchall()
    items = [wallet_view(conn, wallet) for wallet in rows]
    return {"items": items, "total_balance_minor": sum(item["balance_minor"] for item in items)}


@router.post("/wallets", status_code=201)
def create_wallet(body: WalletIn, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    if conn.execute("SELECT count(*) AS n FROM wallets WHERE user_id=%s AND deleted_at IS NULL", (user["id"],)).fetchone()["n"] >= 20:
        raise HTTPException(422, "You can have up to 20 wallets")
    ledger_account = conn.execute("INSERT INTO ledger_accounts (user_id, type) VALUES (%s,'WALLET') RETURNING id", (user["id"],)).fetchone()
    wallet = conn.execute(
        "INSERT INTO wallets (user_id, account_id, name, category, target_minor, description) VALUES (%s,%s,%s,%s,%s,%s) RETURNING *",
        (user["id"], ledger_account["id"], body.name, body.category, body.target_minor, body.description)).fetchone()
    audit("wallet_created", request, actor_id=user["id"], entity_type="wallet", entity_id=wallet["id"], conn=conn)
    return wallet_view(conn, wallet)


@router.get("/wallets/{wallet_id}")
def wallet_detail(wallet_id: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    wallet = get_wallet(conn, user["id"], wallet_id)
    out = wallet_view(conn, wallet)
    out["activity"] = conn.execute(
        "SELECT id, reference, type, status, amount_minor, description, created_at FROM transactions "
        "WHERE wallet_id=%s ORDER BY created_at DESC LIMIT 20", (wallet_id,)).fetchall()
    return out


@router.patch("/wallets/{wallet_id}")
def update_wallet(wallet_id: UUID, body: WalletPatch, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    wallet = get_wallet(conn, user["id"], wallet_id)
    fields_set = body.model_fields_set
    if "name" in fields_set and body.name is None or "category" in fields_set and body.category is None:
        raise HTTPException(422, "Name and category can't be empty")
    wallet = conn.execute(
        "UPDATE wallets SET name=%s, category=%s, target_minor=%s, description=%s WHERE id=%s RETURNING *",
        (body.name if "name" in fields_set else wallet["name"], body.category if "category" in fields_set else wallet["category"],
         body.target_minor if "target_minor" in fields_set else wallet["target_minor"],
         body.description if "description" in fields_set else wallet["description"], wallet_id)).fetchone()
    return wallet_view(conn, wallet)


@router.delete("/wallets/{wallet_id}")
def delete_wallet(wallet_id: UUID, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    wallet = get_wallet(conn, user["id"], wallet_id)
    conn.execute("SELECT id FROM ledger_accounts WHERE id=%s FOR UPDATE", (wallet["account_id"],))
    if get_balance(conn, wallet["account_id"]) != 0:
        raise HTTPException(409, {"code": "WALLET_NOT_EMPTY", "message": "Move this wallet's balance to your salary account before deleting it."})
    if conn.execute("SELECT 1 FROM transactions WHERE wallet_id=%s AND status='PENDING'", (wallet_id,)).fetchone():
        raise HTTPException(409, {"code": "PENDING_TRANSACTIONS", "message": "This wallet has pending transactions."})
    conn.execute("UPDATE wallets SET deleted_at=now() WHERE id=%s", (wallet_id,))
    conn.execute("UPDATE split_rules SET deleted_at=now() WHERE wallet_id=%s AND deleted_at IS NULL", (wallet_id,))
    audit("wallet_deleted", request, actor_id=user["id"], entity_type="wallet", entity_id=wallet_id, conn=conn)
    return {"message": "Wallet deleted. Its split rule was removed too; history is kept."}


class MoveIn(BaseModel):
    amount_minor: int = Field(gt=0, le=MAX_KOBO)
    idempotency_key: Annotated[str, StringConstraints(min_length=8, max_length=64, pattern=r"^[\w-]+$")]


@router.post("/wallets/{wallet_id}/move-to-salary")
def move_to_salary(wallet_id: UUID, body: MoveIn, request: Request, user: dict = Depends(require_kyc_approved),
                   conn=Depends(get_conn)):
    """Internal movement (FR-11). The client sends one idempotency key per confirmation screen,
    so a double-click or retry moves the money once."""
    wallet = get_wallet(conn, user["id"], wallet_id)
    salary_ledger_id = salary_account_id(conn, user["id"])
    if not salary_ledger_id:
        raise HTTPException(409, "Your salary account isn't set up yet")
    try:
        posted = post_transaction(conn, user_id=user["id"], type="WALLET_TO_SALARY", status="SUCCESS",
                               amount_minor=body.amount_minor, idempotency_key=f"w2s:{user['id']}:{body.idempotency_key}",
                               entries=[Entry(wallet["account_id"], -body.amount_minor), Entry(salary_ledger_id, body.amount_minor)],
                               source_account_id=wallet["account_id"], dest_account_id=salary_ledger_id, wallet_id=wallet_id,
                               description=f"Moved from {wallet['name']} wallet to salary account")
    except InsufficientFunds:
        raise HTTPException(422, {"code": "INSUFFICIENT_FUNDS", "message": "That's more than this wallet's available balance."})
    if posted.created:
        audit("wallet_to_salary", request, actor_id=user["id"], entity_type="transaction", entity_id=posted.transaction_id, conn=conn)
    return {"transaction_id": posted.transaction_id, "duplicate": not posted.created,
            "wallet_balance_minor": get_balance(conn, wallet["account_id"]), "salary_balance_minor": get_balance(conn, salary_ledger_id)}


class BeneficiaryIn(BaseModel):
    name: Text
    category: BeneficiaryCategory
    bank_code: Annotated[str, StringConstraints(pattern=r"^\w{2,10}$")]
    account_number: Annotated[str, StringConstraints(pattern=r"^\d{10}$")]
    narration: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    # Only used when the provider's lookup is unavailable in TEST mode; stored as unverified.
    account_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)] | None = None


class BeneficiaryPatch(BaseModel):
    name: Text | None = None
    category: BeneficiaryCategory | None = None
    narration: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    bank_code: Annotated[str, StringConstraints(pattern=r"^\w{2,10}$")] | None = None
    account_number: Annotated[str, StringConstraints(pattern=r"^\d{10}$")] | None = None


def beneficiary_view(conn, beneficiary: dict) -> dict:
    return {"id": beneficiary["id"], "name": beneficiary["name"], "category": beneficiary["category"], "bank_code": beneficiary["bank_code"],
            "bank_name": beneficiary["bank_name"], "account_number_masked": mask(beneficiary["account_number"]),
            "account_name": beneficiary["account_name"], "account_name_verified": beneficiary["account_name_verified"],
            "narration": beneficiary["narration"], "payout_ready": bool(beneficiary["provider_recipient"]), "created_at": beneficiary["created_at"],
            "rule": rule_for(conn, beneficiary_id=beneficiary["id"])}


def get_beneficiary(conn, user_id, bid) -> dict:
    beneficiary = conn.execute("SELECT * FROM beneficiaries WHERE id=%s AND user_id=%s AND deleted_at IS NULL", (bid, user_id)).fetchone()
    if not beneficiary:
        raise HTTPException(404, "Beneficiary not found")
    return beneficiary


def _validate_account(payments, bank_code: str, account_number: str, typed_name: str | None = None) -> tuple[str, str, str | None, bool]:
    """Returns (bank_name, account_name, recipient_code, verified) or raises a user-facing error."""
    from ..services.provisioning import sandbox_fallback_allowed
    try:
        banks = {bank["code"]: bank["name"] for bank in payments.list_banks()}
        if bank_code not in banks:
            raise HTTPException(422, {"code": "UNSUPPORTED_BANK", "message": "Choose a supported bank."})
        try:
            account_name, verified = payments.resolve_account(account_number, bank_code), True
        except PaymentError as e:
            # Paystack test mode rate-limits lookups. In TEST mode only, accept the name the user typed, flagged unverified.
            if e.definitive or not typed_name or not sandbox_fallback_allowed():
                raise
            account_name, verified = typed_name, False
        try:
            recipient = payments.create_recipient(name=account_name, account_number=account_number, bank_code=bank_code)
        except PaymentError as e:
            # Test mode sometimes refuses to register real accounts as payout recipients. In TEST mode only,
            # still save the beneficiary; its rule is skipped with a clear reason until payout is set up.
            if not sandbox_fallback_allowed():
                raise
            log.warning("transfer recipient not created (HTTP %s): saving beneficiary without payout details", e.status)
            recipient = None
        return banks[bank_code], account_name, recipient, verified
    except PaymentError as e:
        log.warning("beneficiary validation failed (HTTP %s): %s", e.status, e)
        if e.definitive:
            raise HTTPException(422, {"code": "ACCOUNT_NOT_FOUND", "message": f"We couldn't verify that account ({e}). Check the number and bank."})
        raise HTTPException(503, {"code": "PROVIDER_UNAVAILABLE", "message": "Account verification is temporarily unavailable. Try again shortly."})


@router.get("/beneficiaries")
def list_beneficiaries(user: dict = Depends(verified_user), conn=Depends(get_conn)):
    rows = conn.execute("SELECT * FROM beneficiaries WHERE user_id=%s AND deleted_at IS NULL ORDER BY created_at", (user["id"],)).fetchall()
    return {"items": [beneficiary_view(conn, beneficiary) for beneficiary in rows]}


@router.post("/beneficiaries", status_code=201)
@limiter.limit("20/minute")
def create_beneficiary(request: Request, body: BeneficiaryIn, user: dict = Depends(verified_user), conn=Depends(get_conn),
                       payments=Depends(get_payments)):
    if conn.execute("SELECT count(*) AS n FROM beneficiaries WHERE user_id=%s AND deleted_at IS NULL", (user["id"],)).fetchone()["n"] >= 50:
        raise HTTPException(422, "You can have up to 50 beneficiaries")
    bank_name, account_name, recipient, verified = _validate_account(payments, body.bank_code, body.account_number, body.account_name)
    beneficiary = conn.execute(
        "INSERT INTO beneficiaries (user_id, name, category, bank_code, bank_name, account_number, account_name, "
        "account_name_verified, narration, provider_recipient) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *",
        (user["id"], body.name, body.category, body.bank_code, bank_name, body.account_number, account_name,
         verified, body.narration, recipient)).fetchone()
    audit("beneficiary_created", request, actor_id=user["id"], entity_type="beneficiary", entity_id=beneficiary["id"], conn=conn)
    return beneficiary_view(conn, beneficiary)


@router.get("/beneficiaries/{bid}")
def beneficiary_detail(bid: UUID, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    out = beneficiary_view(conn, get_beneficiary(conn, user["id"], bid))
    out["transfers"] = conn.execute(
        "SELECT id, reference, type, status, amount_minor, description, failure_reason, created_at FROM transactions "
        "WHERE beneficiary_id=%s AND type='BENEFICIARY_TRANSFER' ORDER BY created_at DESC LIMIT 20", (bid,)).fetchall()
    return out


@router.patch("/beneficiaries/{bid}")
def update_beneficiary(bid: UUID, body: BeneficiaryPatch, request: Request, user: dict = Depends(verified_user),
                       conn=Depends(get_conn), payments=Depends(get_payments)):
    beneficiary = get_beneficiary(conn, user["id"], bid)
    fields_set = body.model_fields_set
    bank_code = body.bank_code if "bank_code" in fields_set and body.bank_code else beneficiary["bank_code"]
    number = body.account_number if "account_number" in fields_set and body.account_number else beneficiary["account_number"]
    bank_name, account_name, recipient = beneficiary["bank_name"], beneficiary["account_name"], beneficiary["provider_recipient"]
    if (bank_code, number) != (beneficiary["bank_code"], beneficiary["account_number"]):  # critical change: re-validate (FR-12)
        if conn.execute("SELECT 1 FROM transactions WHERE beneficiary_id=%s AND status='PENDING'", (bid,)).fetchone():
            raise HTTPException(409, "Wait for pending transfers to finish before changing bank details")
        bank_name, account_name, recipient, _ = _validate_account(payments, bank_code, number)
        audit("beneficiary_bank_changed", request, actor_id=user["id"], entity_type="beneficiary", entity_id=bid, conn=conn)
    beneficiary = conn.execute(
        "UPDATE beneficiaries SET name=%s, category=%s, narration=%s, bank_code=%s, bank_name=%s, account_number=%s, "
        "account_name=%s, provider_recipient=%s WHERE id=%s RETURNING *",
        (body.name if "name" in fields_set and body.name else beneficiary["name"], body.category if "category" in fields_set and body.category else beneficiary["category"],
         body.narration if "narration" in fields_set else beneficiary["narration"], bank_code, bank_name, number, account_name, recipient, bid)).fetchone()
    return beneficiary_view(conn, beneficiary)


@router.delete("/beneficiaries/{bid}")
def delete_beneficiary(bid: UUID, request: Request, user: dict = Depends(verified_user), conn=Depends(get_conn)):
    get_beneficiary(conn, user["id"], bid)
    if conn.execute("SELECT 1 FROM transactions WHERE beneficiary_id=%s AND status='PENDING'", (bid,)).fetchone():
        raise HTTPException(409, {"code": "PENDING_TRANSACTIONS", "message": "This beneficiary has a transfer in progress."})
    conn.execute("UPDATE beneficiaries SET deleted_at=now() WHERE id=%s", (bid,))
    conn.execute("UPDATE split_rules SET deleted_at=now() WHERE beneficiary_id=%s AND deleted_at IS NULL", (bid,))
    audit("beneficiary_deleted", request, actor_id=user["id"], entity_type="beneficiary", entity_id=bid, conn=conn)
    return {"message": "Beneficiary removed. Its split rule was removed too; transfer history is kept."}
