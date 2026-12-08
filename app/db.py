from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

pool = ConnectionPool(
    settings.database_url,
    min_size=1,
    max_size=5,
    kwargs={"row_factory": dict_row},
    open=False,
)


def get_conn():
    """One transaction per request: commits on success, rolls back on any exception."""
    with pool.connection() as conn:
        yield conn
