import pytest
from fastapi import HTTPException
from app import security


def test_signed_admin_token_is_accepted():
    token = security.issue_token()
    security.require_admin(f"Bearer {token}")


def test_missing_token_is_rejected():
    with pytest.raises(HTTPException) as error:
        security.require_admin(None)
    assert error.value.status_code == 401


def test_signing_key_is_stable_after_loading():
    assert security.load_signing_key() == security._signing_key
