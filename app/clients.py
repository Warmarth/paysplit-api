from functools import lru_cache

from .providers.paystack import PaystackClient
from .services.dojah import DojahClient
from .services.monnify import MonnifyClient


@lru_cache
def get_dojah() -> DojahClient:
    return DojahClient()


@lru_cache
def get_monnify() -> MonnifyClient:
    return MonnifyClient()


@lru_cache
def get_payments() -> PaystackClient:
    """The payment adapter for Nigeria (see providers.PAYMENT_REGIONS). Tests override this."""
    return PaystackClient()
