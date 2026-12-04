"""Person-name capitalization on registration and profile/admin edits."""

import pytest

from app import db, generate_token
from lib.validation import _normalize_person_name
from models import UserModel


@pytest.fixture(autouse=True)
def _stub_otp_email(monkeypatch):
    monkeypatch.setattr("services.auth_service.send_otp_email", lambda *args, **kwargs: True)


def _auth_headers(app_instance, user_id, email, role, token_version):
    with app_instance.app_context():
        token, _jti = generate_token({
            "id": user_id,
            "email": email,
            "role": role,
            "tokenVersion": token_version or 0,
        })
    return {"Authorization": f"Bearer {token}"}


def _user_credentials(app_instance, email):
    with app_instance.app_context():
        user = UserModel.query.filter_by(email=email).first()
        return user.user_id, user.email, user.role, user.token_version or 0


def test_normalize_person_name_strict_title_case():
    assert _normalize_person_name("  juan   dela cruz ") == "Juan Dela Cruz"
    assert _normalize_person_name("JUAN DELA CRUZ") == "Juan Dela Cruz"
    assert _normalize_person_name("o'neil mary-jane") == "O'Neil Mary-Jane"
    assert _normalize_person_name("") == ""
    assert _normalize_person_name(None) == ""
    assert _normalize_person_name(123) == ""


def test_registration_title_cases_name(app_instance):
    client = app_instance.test_client()
    resp = client.post(
        "/api/auth/register",
        json={
            "name": "  juan   dela cruz ",
            "email": "juan@example.com",
            "role": "student",
            "password": "Strong.Pass123",
        },
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    with app_instance.app_context():
        user = UserModel.query.filter_by(email="juan@example.com").first()
        assert user is not None
        assert user.first_name == "Juan"
        assert user.last_name == "Dela Cruz"
        assert user.to_dict()["name"] == "Juan Dela Cruz"


def test_admin_create_user_title_cases_name(app_instance, init_database):
    client = app_instance.test_client()
    admin_id, admin_email, admin_role, admin_version = _user_credentials(app_instance, "carol@test.com")
    headers = _auth_headers(app_instance, admin_id, admin_email, admin_role, admin_version)

    resp = client.post(
        "/api/users",
        json={
            "name": "  juan   dela cruz ",
            "email": "newjuan@example.com",
            "role": "student",
            "password": "Strong.Pass123",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    payload = resp.get_json()
    assert payload["name"] == "Juan Dela Cruz"
    assert payload["firstName"] == "Juan"
    assert payload["lastName"] == "Dela Cruz"


def test_profile_update_title_cases_name(app_instance, init_database):
    client = app_instance.test_client()
    student_id, student_email, student_role, student_version = _user_credentials(app_instance, "alice@test.com")
    headers = _auth_headers(app_instance, student_id, student_email, student_role, student_version)

    resp = client.put(
        f"/api/users/{student_id}",
        json={"name": "  juan   dela cruz "},
        headers=headers,
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    payload = resp.get_json()
    assert payload["name"] == "Juan Dela Cruz"
    assert payload["firstName"] == "Juan"
    assert payload["lastName"] == "Dela Cruz"

    with app_instance.app_context():
        user = db.session.get(UserModel, student_id)
        assert user.to_dict()["name"] == "Juan Dela Cruz"


def test_whitespace_only_name_update_is_ignored(app_instance, init_database):
    client = app_instance.test_client()
    student_id, student_email, student_role, student_version = _user_credentials(app_instance, "alice@test.com")
    headers = _auth_headers(app_instance, student_id, student_email, student_role, student_version)

    resp = client.put(
        f"/api/users/{student_id}",
        json={"name": "   "},
        headers=headers,
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    assert resp.get_json()["name"] == "Alice Smith"

    with app_instance.app_context():
        user = db.session.get(UserModel, student_id)
        assert user.to_dict()["name"] == "Alice Smith"
