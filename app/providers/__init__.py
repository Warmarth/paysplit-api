"""Provider ports (scope Appendix B).

The split engine, ledger and scheduler never import a vendor SDK; they talk to these
interfaces. A region router picks the adapter from the user's country.
"""
from dataclasses import dataclass
from typing import Protocol


class PaymentError(Exception):
    """status = HTTP status from the provider (None = network/timeout: outcome unknown).
    message is safe to show: it never contains account numbers or secrets."""

    def __init__(self, status: int | None, message: str):
        super().__init__(message)
        self.status = status

    @property
    def definitive(self) -> bool:
        """True when the provider clearly refused the request (4xx), so it did NOT happen."""
        return self.status is not None and 400 <= self.status < 500 and self.status != 429


@dataclass(frozen=True)
class VirtualAccount:
    account_number: str
    bank_name: str
    account_name: str | None
    provider_ref: str


@dataclass(frozen=True)
class TransferResult:
    status: str               # normalized: PENDING | SUCCESS | FAILED
    provider_ref: str | None  # provider's transfer id/code
    reason: str | None = None


class PaymentProvider(Protocol):
    name: str

    def list_banks(self) -> list[dict]: ...
    def resolve_account(self, account_number: str, bank_code: str) -> str: ...
    def create_virtual_account(self, *, reference: str, first_name: str, last_name: str, email: str,
                               phone: str | None = None, bvn: str | None = None) -> VirtualAccount: ...
    def create_recipient(self, *, name: str, account_number: str, bank_code: str) -> str: ...
    def transfer(self, *, reference: str, amount_minor: int, recipient: str, reason: str) -> TransferResult: ...
    def get_transfer(self, reference: str) -> TransferResult | None: ...
    def start_test_payin(self, *, reference: str, email: str, amount_minor: int, metadata: dict,
                         callback_url: str | None) -> str: ...


class VerificationProvider(Protocol):
    def verify_selfie(self, id_type: str, id_number: str, selfie_b64: str, threshold: int): ...
    def liveness(self, selfie_b64: str): ...


VERIFICATION_REGIONS = {"NG": "dojah"}   # international adapters plug in here
PAYMENT_REGIONS = {"NG": "paystack"}


def verification_provider_for(country: str | None) -> str | None:
    return VERIFICATION_REGIONS.get(country or "")


def payment_provider_for(country: str | None) -> str:
    return PAYMENT_REGIONS.get(country or "", "paystack")
