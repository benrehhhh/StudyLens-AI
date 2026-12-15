"""Email delivery failures must be surfaced, not silently swallowed."""

import pytest

from app import db
from lib import rate_limit
from models import UserModel


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit._RATE_HITS.clear()
    yield
    rate_limit._RATE_HITS.clear()


@pytest.fixture
def reveal_disabled(monkeypatch):
    monkeypatch.setattr("controllers.auth_controller.otp_reveal_enabled", lambda: False)
    monkeypatch.setattr("services.auth_service.otp_reveal_enabled", lambda: False)


@pytest.fixture
def reveal_enabled(monkeypatch):
    monkeypatch.setattr("controllers.auth_controller.otp_reveal_enabled", lambda: True)
    monkeypatch.setattr("services.auth_service.otp_reveal_enabled", lambda: True)


def _delivery_fails(monkeypatch):
    monkeypatch.setattr("services.auth_service.send_otp_email", lambda *args, **kwargs: False)


def _register(client, email="new.student@example.com"):
    return client.post(
        "/api/auth/register",
        json={
            "name": "New Student",
            "email": email,
            "role": "student",
            "password": "Strong.Pass123",
        },
    )


def test_registration_returns_503_when_email_fails(client, monkeypatch, reveal_disabled):
    _delivery_fails(monkeypatch)

    resp = _register(client)

    assert resp.status_code == 503, resp.get_data(as_text=True)
    assert resp.get_json().get("code") == "EMAIL_DELIVERY_FAILED"


def test_registration_still_succeeds_with_devcode_when_reveal_enabled(
    client, monkeypatch, reveal_enabled
):
    _delivery_fails(monkeypatch)

    resp = _register(client, email="dev.student@example.com")

    assert resp.status_code == 201, resp.get_data(as_text=True)
    payload = resp.get_json()
    assert payload["requiresEmailVerification"] is True
    assert payload.get("devCode")


def test_resend_returns_503_when_email_fails(app_instance, monkeypatch, reveal_disabled):
    client = app_instance.test_client()
    with app_instance.app_context():
        user = UserModel(
            user_id="usr-unverified-1",
            role_id=1,
            role="student",
            first_name="Unverified",
            last_name="Student",
            email="unverified@example.com",
            password_hash="hash",
            status="active",
            token_version=0,
            email_verified=0,
            created_at="2026-01-01T00:00:00Z",
        )
        db.session.add(user)
        db.session.commit()

    _delivery_fails(monkeypatch)

    resp = client.post("/api/auth/resend-email-code", json={"userId": "usr-unverified-1"})

    assert resp.status_code == 503, resp.get_data(as_text=True)
    assert resp.get_json().get("code") == "EMAIL_DELIVERY_FAILED"


def test_unverified_login_returns_503_when_email_fails(app_instance, monkeypatch, reveal_disabled):
    from werkzeug.security import generate_password_hash

    client = app_instance.test_client()
    with app_instance.app_context():
        user = UserModel(
            user_id="usr-unverified-2",
            role_id=1,
            role="student",
            first_name="Unverified",
            last_name="Login",
            email="unverified.login@example.com",
            password_hash=generate_password_hash("Strong.Pass123"),
            status="active",
            token_version=0,
            email_verified=0,
            created_at="2026-01-01T00:00:00Z",
        )
        db.session.add(user)
        db.session.commit()

    _delivery_fails(monkeypatch)

    resp = client.post(
        "/api/auth/login",
        json={"email": "unverified.login@example.com", "password": "Strong.Pass123"},
    )

    assert resp.status_code == 503, resp.get_data(as_text=True)
    assert resp.get_json().get("code") == "EMAIL_DELIVERY_FAILED"


def test_send_is_synchronous_on_serverless(monkeypatch):
    import email_service

    monkeypatch.setattr(email_service, "IS_PRODUCTION", False)
    monkeypatch.setenv("VERCEL", "1")
    calls = []

    def fake_deliver(to_email, subject, html, text):
        calls.append(to_email)
        return True, "sent"

    monkeypatch.setattr(email_service, "_deliver", fake_deliver)

    ok, detail = email_service._send("recipient@example.com", "Subject", "<p>x</p>", "x")

    assert ok is True
    assert detail == "sent"
    assert calls == ["recipient@example.com"]
