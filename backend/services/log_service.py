"""Activity/audit log persistence."""

import datetime

from flask import g, request

from extensions import db
from lib.id import generate_id
from models import ActivityLogModel


def _parse_user_agent_fallback(ua_string):
    """Best-effort platform/browser detection when Werkzeug cannot parse the UA.

    Werkzeug's ``request.user_agent`` returns ``None`` unless the optional
    ``ua-parser`` dependency is installed, which previously caused every web
    request to be recorded as "Web Browser". This lightweight fallback keeps the
    audit trail accurate without adding a dependency.
    """
    ua = (ua_string or "").lower()
    if not ua:
        return None, None

    if "android" in ua:
        platform = "Android"
    elif "iphone" in ua or "ipad" in ua or "ipod" in ua:
        platform = "iOS"
    elif "windows" in ua:
        platform = "Windows"
    elif "mac os" in ua or "macintosh" in ua:
        platform = "macOS"
    elif "cros" in ua:
        platform = "Chrome OS"
    elif "linux" in ua:
        platform = "Linux"
    else:
        platform = None

    if "edg/" in ua or "edge/" in ua:
        browser = "Edge"
    elif "opr/" in ua or "opera" in ua:
        browser = "Opera"
    elif "chrome/" in ua or "crios" in ua:
        browser = "Chrome"
    elif "firefox/" in ua or "fxios" in ua:
        browser = "Firefox"
    elif "safari/" in ua:
        browser = "Safari"
    else:
        browser = None

    return platform, browser


def _client_context():
    """Return (device, browser) for the current request.

    Mobile app requests are tagged with ``X-Client-Type: mobile`` (and the OS via
    ``X-Client-Platform``) because React Native's fetch user-agent usually parses
    as an unknown platform, which would otherwise be recorded as "Web Browser".
    """
    client_type = (request.headers.get("X-Client-Type") or "").strip().lower()
    if client_type == "mobile":
        platform = (request.headers.get("X-Client-Platform") or "").strip().lower()
        labels = {"android": "Android", "ios": "iOS", "web": "Web"}
        device = f"Mobile App ({labels.get(platform, platform.title() or 'Mobile')})"
        return device, "StudyLens Mobile App"

    ua = request.user_agent
    platform, browser = ua.platform, ua.browser
    if not platform or not browser:
        fallback_platform, fallback_browser = _parse_user_agent_fallback(
            request.headers.get("User-Agent")
        )
        platform = platform or fallback_platform
        browser = browser or fallback_browser
    return platform or "Web Browser", browser or "Chrome/Edge"


def log_action(user_id, user_name, user_role, action, details):
    """Stage an audit log entry within the current request transaction.

    ``log_action`` no longer commits the session itself: it only stages the
    row (flush) so the audit entry commits or rolls back atomically with the
    caller's own database work. A failed log write never fails the request.
    """
    try:
        device, browser = _client_context()
        log_item = ActivityLogModel(
            log_id=generate_id("log"),
            user_id=user_id,
            user_name=user_name,
            user_role=user_role,
            activity=action,
            details=details,
            ip_address=request.remote_addr or "127.0.0.1",
            device=device,
            browser=browser,
            created_at=datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
        )
        db.session.add(log_item)
        db.session.flush()
        # Flag the request so app-level after_request can persist entries that
        # are staged *after* an endpoint's last explicit commit.
        g.audit_log_pending = True
    except Exception as e:
        print("Failed to record audit log:", e)
        try:
            db.session.rollback()
        except Exception:
            pass
