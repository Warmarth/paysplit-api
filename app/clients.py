from functools import lru_cache

from .services.dojah import DojahClient
from .services.monnify import MonnifyClient


@lru_cache
def get_dojah() -> DojahClient:
    return DojahClient()


@lru_cache
def get_monnify() -> MonnifyClient:
    return MonnifyClient()
