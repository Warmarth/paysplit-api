import os

import pytest

TEST_DSN = os.environ.get("TEST_DATABASE_URL")
os.environ["DATABASE_URL"] = TEST_DSN or "postgresql://unused/unused"  # lets modules import when skipping
os.environ.setdefault("JWT_SECRET", "test-secret-test-secret-test-secret")
os.environ["APP_ENV"] = "test"


def pytest_collection_modifyitems(config, items):
    if not TEST_DSN:
        skip = pytest.mark.skip(reason="set TEST_DATABASE_URL to run DB tests")
        for item in items:
            item.add_marker(skip)


@pytest.fixture(scope="session", autouse=True)
def fresh_schema():
    if not TEST_DSN:
        yield
        return
    import psycopg

    from app import migrate

    with psycopg.connect(TEST_DSN, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE")
        c.execute("CREATE SCHEMA public")
    migrate.run(TEST_DSN)
    yield


@pytest.fixture()
def conn():
    import psycopg
    from psycopg.rows import dict_row

    with psycopg.connect(TEST_DSN, row_factory=dict_row) as c:
        yield c
