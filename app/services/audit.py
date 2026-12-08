import ipaddress

from fastapi import Request
from psycopg.types.json import Jsonb

from ..db import pool


def audit(action: str, request: Request | None = None, actor_id=None, entity_type=None, entity_id=None, conn=None, **meta) -> None:
    """By default writes on its own connection so the record survives even if the request rolls
    back (e.g. a failed login). Pass conn= when the actor row is created in the same, still
    uncommitted transaction. Never pass PII or secrets in meta."""
    ip = None
    if request and request.client:
        try:
            ip = str(ipaddress.ip_address(request.client.host))
        except ValueError:
            ip = None  # e.g. unix socket / test client
    sql = ("INSERT INTO audit_log (actor_id, action, entity_type, entity_id, metadata, ip) "
           "VALUES (%s,%s,%s,%s,%s,%s)")
    params = (actor_id, action, entity_type, str(entity_id) if entity_id else None, Jsonb(meta), ip)
    if conn is not None:
        conn.execute(sql, params)
    else:
        with pool.connection() as c:
            c.execute(sql, params)
