"""Verified HTTPS that also works outside the Python build machine."""
from functools import lru_cache
import os
import ssl
from urllib.request import urlopen as _urlopen

import certifi


@lru_cache(maxsize=1)
def https_context():
    # Frozen macOS apps cannot rely on the build runner's OpenSSL CA paths.
    # Keep system trust (including company roots) and add the packaged public
    # roots. An explicitly configured CA store remains authoritative.
    context = ssl.create_default_context()
    if not (os.getenv("SSL_CERT_FILE") or os.getenv("SSL_CERT_DIR")):
        context.load_verify_locations(cafile=certifi.where())
    return context


def urlopen(request, *, timeout=8):
    return _urlopen(request, timeout=timeout, context=https_context())
