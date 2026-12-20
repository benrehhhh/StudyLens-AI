"""Startup schema/data repairs (P2-03) using Alembic."""

from types import SimpleNamespace

from sqlalchemy import Column, DateTime, String, Text, inspect

import db.migrations as migrations
from app import app, db
from db.migrations import run_startup_repairs


def test_all_mapped_tables_are_checked_for_missing_columns():
    """Every mapped table must be covered by startup schema repairs."""
    mapped_tables = {model.__tablename__ for model in migrations.ALL_MODELS}
    expected_tables = {table.name for table in db.metadata.sorted_tables}
    assert expected_tables - mapped_tables == set()


def test_run_startup_repairs_is_idempotent(app_instance):
    """Running the repairs twice must not error or duplicate work."""
    with app_instance.app_context():
        run_startup_repairs(app_instance)
        run_startup_repairs(app_instance)


def test_run_startup_repairs_creates_tables(app_instance):
    """create_all within repairs produces the users table."""
    with app_instance.app_context():
        migrations._STARTUP_REPAIRS_RAN = False
        db.drop_all()
        run_startup_repairs(app_instance)
        inspector = inspect(db.engine)
        assert "users" in inspector.get_table_names()
        assert "auth_sessions" in inspector.get_table_names()
        assert "refresh_tokens" in inspector.get_table_names()


def test_run_startup_repairs_runs_alembic(app_instance):
    """Alembic upgrade head runs without error at startup."""
    with app_instance.app_context():
        migrations._STARTUP_REPAIRS_RAN = False
        db.drop_all()
        run_startup_repairs(app_instance)
        inspector = inspect(db.engine)
        assert "alembic_version" in inspector.get_table_names()


def test_data_repairs_run(app_instance):
    """Data-only repairs (avatar normalization, demo backfills) run at startup."""
    with app_instance.app_context():
        migrations._STARTUP_REPAIRS_RAN = False
        db.drop_all()
        run_startup_repairs(app_instance)


def test_mysql_ddl_type_maps_text_before_string():
    assert migrations._mysql_ddl_type(Column("summary", Text())) == "TEXT"
    assert migrations._mysql_ddl_type(Column("title", String(120))) == "VARCHAR(120)"
    assert (
        migrations._mysql_ddl_type(Column("created_at", DateTime(timezone=True)))
        == "DATETIME(6)"
    )


def test_widen_mismatched_text_columns_repairs_mysql_varchar(monkeypatch):
    class FakeConnection:
        def __init__(self):
            self.statements = []
            self.committed = False

        def execute(self, statement):
            self.statements.append(str(statement))

        def commit(self):
            self.committed = True

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class FakeEngine:
        dialect = SimpleNamespace(name="mysql")

        def __init__(self):
            self.connection = FakeConnection()

        def connect(self):
            return self.connection

    class FakeInspector:
        def has_table(self, table):
            return table == "quizzes"

        def get_columns(self, table):
            return [{"name": "review_notes", "type": String(255)}]

    fake_engine = FakeEngine()
    monkeypatch.setattr(migrations, "db", SimpleNamespace(engine=fake_engine))
    monkeypatch.setattr("sqlalchemy.inspect", lambda engine: FakeInspector())

    migrations._widen_mismatched_text_columns()

    assert any(
        "ALTER TABLE quizzes MODIFY COLUMN review_notes TEXT" in stmt
        for stmt in fake_engine.connection.statements
    )
    assert fake_engine.connection.committed is True


def test_widen_mismatched_text_columns_skips_non_mysql(monkeypatch):
    fake_engine = SimpleNamespace(dialect=SimpleNamespace(name="sqlite"))
    monkeypatch.setattr(migrations, "db", SimpleNamespace(engine=fake_engine))

    migrations._widen_mismatched_text_columns()


def test_no_unused_datetime_columns_are_mapped():
    """Native ``*_dt`` datetime columns were never populated and are removed."""
    for model in migrations.ALL_MODELS:
        dt_columns = {c.name for c in model.__table__.columns if c.name.endswith("_dt")}
        assert dt_columns == set(), f"{model.__tablename__} still maps {dt_columns}"


def test_dead_columns_are_not_mapped():
    """Orphan/dead columns must not be part of the ORM schema."""
    from models import QuizModel, UserModel

    quiz_columns = {c.name for c in QuizModel.__table__.columns}
    user_columns = {c.name for c in UserModel.__table__.columns}
    assert "instructions" not in quiz_columns
    assert "middle_name" not in user_columns
    assert "updated_at" not in user_columns
    assert "updated_at_dt" not in user_columns
    