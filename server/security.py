"""URL validation.

The server fetches whatever URL a visitor submits, so it must never be
pointed at the server's own network (SSRF): localhost, private ranges, cloud
metadata endpoints, etc.
"""

import ipaddress
import re
import socket
from typing import Optional
from urllib.parse import urlparse

MAX_URL_LENGTH = 2048
MAX_STEM_LENGTH = 120
_WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(10)), *(f"LPT{i}" for i in range(10))}


def split_upload_name(name: str) -> tuple[str, str]:
    """Turn a visitor's file name into a safe (stem, extension) pair.

    The name is only used to label the result: the upload itself is stored under
    a fixed name. Directories, control characters and reserved names are removed.
    """
    base = re.split(r"[\\/]", name or "")[-1]
    stem, dot, ext = base.rpartition(".")
    if not dot or not re.fullmatch(r"[A-Za-z0-9]{1,5}", ext):
        return "", ""
    stem = re.sub(r'[\x00-\x1f\x7f<>:"|?*]', "_", stem).strip(" .-")[:MAX_STEM_LENGTH].rstrip(" .")
    if not stem:
        stem = "fichier"
    if stem.split(".")[0].upper() in _WINDOWS_RESERVED:
        stem = f"_{stem}"
    return stem, ext.lower()


def check_url(url: str) -> Optional[str]:
    """Return None if the URL is acceptable, otherwise an error code."""
    url = (url or "").strip()
    if not url or len(url) > MAX_URL_LENGTH:
        return "invalid_url"

    try:
        parsed = urlparse(url)
    except ValueError:
        return "invalid_url"

    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return "invalid_url"

    try:
        addresses = {
            info[4][0] for info in socket.getaddrinfo(parsed.hostname, parsed.port or 443)
        }
    except (socket.gaierror, UnicodeError):
        return "unresolvable_host"

    for addr in addresses:
        try:
            ip = ipaddress.ip_address(addr.split("%")[0])  # strip IPv6 zone id
        except ValueError:
            return "invalid_url"
        if not ip.is_global:
            return "forbidden_host"

    return None
