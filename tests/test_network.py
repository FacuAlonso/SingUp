"""No external requests: simulate a frozen app with no host CA store."""
import io
import ssl
from unittest.mock import Mock

import pytest

from app import network, youtube


@pytest.fixture(autouse=True)
def reset_context(monkeypatch):
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    monkeypatch.delenv("SSL_CERT_DIR", raising=False)
    network.https_context.cache_clear()
    yield
    network.https_context.cache_clear()


def test_metadata_uses_packaged_roots_when_host_ca_store_is_empty(monkeypatch):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    assert context.cert_store_stats()["x509_ca"] == 0
    monkeypatch.setattr(network.ssl, "create_default_context", lambda: context)
    transport = Mock(return_value=io.BytesIO(b'{"title":"Local fixture","author_name":"Test"}'))
    monkeypatch.setattr(network, "_urlopen", transport)

    assert youtube.lookup_video("testvideo00")["title"] == "Local fixture"
    assert transport.call_args.kwargs["context"] is context
    assert context.cert_store_stats()["x509_ca"] > 0
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname


def test_packaged_roots_augment_system_trust(monkeypatch):
    context = ssl.create_default_context()
    existing = set(context.get_ca_certs(binary_form=True))
    monkeypatch.setattr(network.ssl, "create_default_context", lambda: context)
    assert existing <= set(network.https_context().get_ca_certs(binary_form=True))


@pytest.mark.parametrize("name", ["SSL_CERT_FILE", "SSL_CERT_DIR"])
def test_explicit_trust_store_is_not_overridden(monkeypatch, name):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    monkeypatch.setenv(name, "configured-by-operator")
    monkeypatch.setattr(network.ssl, "create_default_context", lambda: context)
    assert network.https_context() is context
    assert context.cert_store_stats()["x509_ca"] == 0


def test_verification_failure_propagates_without_insecure_retry(monkeypatch):
    transport = Mock(side_effect=ssl.SSLCertVerificationError("untrusted certificate"))
    monkeypatch.setattr(network, "_urlopen", transport)
    with pytest.raises(ssl.SSLCertVerificationError):
        network.urlopen("https://fixture.invalid/")
    assert transport.call_count == 1
