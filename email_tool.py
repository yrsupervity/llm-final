"""Email action: the assistant can email a student the answer it gave them.

Delivery (EMAIL_MODE)
  * smtp:   real email through an SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURITY,
            EMAIL_FROM), using Python's standard smtplib, so nothing extra has to be installed.
  * outbox: nothing leaves the machine; the email is saved as a standard .eml file in outbox/.
            This is the default when no SMTP server is set, e.g. on a machine with only the API key.
  * off:    the model is not offered the email tool at all.
  Every email, sent or not, is also saved in outbox/ with a line in outbox/outbox.jsonl (a sent-items log).

Safety rules, enforced in code by assistant.py with the helpers below:
  * only when the student explicitly asks for an email (an email word in their message);
  * only to an address the student typed in the conversation, never a guessed one (optionally limited to
    EMAIL_ALLOWED_DOMAINS);
  * the email carries the assistant's final answer and goes out only after that answer passes the fact-check;
    nothing is sent for a question back or "not available";
  * documents can forbid sharing something by email ("Results are not shared over phone or email."): those
    rules are read from the document text at run time, and matching records are never emailed;
  * at most EMAIL_LIMIT real emails per process (default 20).
Settings are read when an email is sent (environment first, then .env), so a running web app picks up new
email settings in .env without a restart.
"""
from __future__ import annotations

import json
import os
import re
import smtplib
import socket
import ssl
import threading
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path

HERE = Path(__file__).resolve().parent
ADDRESS_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
INTENT_RE = re.compile(r"\b(e-?mail\w*|mail\w*|send|sent|forward\w*|inbox)\b", re.I)
_LOCK = threading.Lock()
_RESERVED: set[str] = set()
_SENT = {"n": 0}

DECL = {
    "name": "send_email",
    "description": (
        "ACTION: emails your final answer for this question to the student, after it passes the fact-check. "
        "Call ONLY when the student explicitly asks you to email, mail or send the information, with an email "
        "address the student typed; never guess one (if none was given, ask for it). The email contains your "
        "final answer, so answer in full, and do not say in the answer that it was sent: the system adds the "
        "delivery result. Do not call it for information a document says is not shared by email."),
    "parameters": {"type": "object", "properties": {
        "to": {"type": "string", "description": "Email address exactly as the student typed it."},
        "subject": {"type": "string", "description": "Short subject line, e.g. 'Your library dues'."}},
        "required": ["to", "subject"]},
}
NAME = DECL["name"]
_GENERIC = {"check", "status", "get", "request", "raise"}   # tool-name words that say nothing about the data


# --------------------------------------------------------------------------- settings
def _dotenv() -> dict:
    try:
        from dotenv import dotenv_values
        return {k: v for k, v in dotenv_values(HERE / ".env").items() if v is not None}
    except Exception:  # noqa: BLE001
        return {}


def setting(key: str, default: str = "") -> str:
    """Environment first, then .env (re-read each time, so new settings apply without a restart)."""
    v = os.environ.get(key)
    if v is None:
        v = _dotenv().get(key)
    return (v or "").strip() or default


def mode() -> str:
    m = setting("EMAIL_MODE").lower()
    if m in ("off", "0", "false", "no", "none", "disabled"):
        return "off"
    if m in ("smtp", "live", "real", "on"):
        return "smtp"
    if m in ("outbox", "simulate", "simulated", "file", "local"):
        return "outbox"
    return "smtp" if setting("SMTP_HOST") else "outbox"


def outbox_dir() -> Path:
    return Path(setting("OUTBOX_DIR") or HERE / "outbox")


# --------------------------------------------------------------------------- checks
def addresses_in(text: str) -> set[str]:
    """Email addresses a text contains, lower-cased."""
    return {a.lower() for a in ADDRESS_RE.findall(text or "")}


def valid(address: str) -> bool:
    return bool(ADDRESS_RE.fullmatch(address or ""))


def asks_for_email(text: str) -> bool:
    return bool(INTENT_RE.search(text or ""))


def allowed_domains() -> list[str]:
    return [d.strip().lower().lstrip("@") for d in setting("EMAIL_ALLOWED_DOMAINS").split(",") if d.strip()]


def domain_allowed(address: str) -> bool:
    doms = allowed_domains()
    return not doms or address.lower().rsplit("@", 1)[-1] in doms


def restrictions(docs: dict[str, str]) -> list[dict]:
    """Document sentences that forbid sharing something by email, read from the text at run time."""
    out = []
    for name, text in (docs or {}).items():
        for sentence in re.split(r"(?<=[.!?])\s+", text or ""):
            if re.search(r"\b(not|never)\b[^.]*\b(shared|sent|given|disclosed|communicated|e-?mailed)\b[^.]*"
                         r"\be-?mail", sentence, re.I):
                out.append({"file": name, "rule": sentence.strip()})
    return out


_RULE_WORDS = {"not", "never", "shared", "sent", "given", "disclosed", "communicated", "emailed", "email", "mail",
               "over", "phone", "with", "from", "will", "they", "their", "your", "this", "that", "these", "those",
               "are", "were", "been", "through", "via", "any", "and", "the"}


def blocked(rules: list[dict], tools_called: list[str], texts: list[str] | tuple = ()) -> dict | None:
    """The first rule that covers this email: data this turn fetched (a word of a tool's name, 'result' in
    check_result_status, that the rule mentions: 'Results are not shared over phone or email.'), or what the
    student asked to have emailed (texts mention the rule's subject, e.g. 'email my results')."""
    asked = set(re.findall(r"[a-z]+", " ".join(texts).lower()))
    for r in rules:
        words = re.findall(r"[a-z]+", r["rule"].lower())
        for tool in dict.fromkeys(tools_called):
            for w in tool.lower().split("_"):
                if w not in _GENERIC and len(w) > 3 and any(x.startswith(w) for x in words):
                    return {**r, "tool": tool}
        subjects = {w[:-1] if w.endswith("s") else w for w in words if len(w) > 3 and w not in _RULE_WORDS}
        if any(a.startswith(s) for a in asked for s in subjects):
            return {**r, "asked": True}
    return None


# --------------------------------------------------------------------------- delivery
def reserve_id() -> str:
    """Next free id (EML-9001, EML-9002, ...), unique across runs because the outbox is scanned."""
    with _LOCK:
        used = set(_RESERVED)
        d = outbox_dir()
        if d.is_dir():
            used |= {p.stem for p in d.glob("EML-*.eml")}
        n = 9001
        while f"EML-{n}" in used:
            n += 1
        _RESERVED.add(f"EML-{n}")
        return f"EML-{n}"


def _sender() -> str:
    user = setting("SMTP_USER")
    return setting("EMAIL_FROM") or (f"Atlas Student Support <{user}>" if "@" in user
                                     else "Atlas Student Support <no-reply@assistant.local>")


def compose(email_id: str, to: str, subject: str, answer: str, reason: str, source: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = _sender()
    msg["To"] = to
    msg["Subject"] = subject or "Your question to Atlas student support"
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(idstring=email_id)
    msg["X-Atlas-Email-Id"] = email_id
    msg.set_content(
        f"Hello,\n\n{answer}\n\nWhy: {reason}\nSource: {source}\n\n"
        "This answer was checked against the university's policy documents and your records before it was sent.\n"
        f"Reference: {email_id}. This is an automated message from the Atlas SkillTech University student "
        "support assistant.\n")
    return msg


def _smtp_send(msg: EmailMessage) -> None:
    host = setting("SMTP_HOST")
    if not host:
        raise RuntimeError("SMTP_HOST is not set")
    port = int(setting("SMTP_PORT", "587"))
    security = setting("SMTP_SECURITY").lower() or ("ssl" if port == 465 else "starttls")
    user, password = setting("SMTP_USER"), setting("SMTP_PASSWORD")
    timeout = float(setting("SMTP_TIMEOUT", "20"))
    ctx = ssl.create_default_context()
    server = (smtplib.SMTP_SSL(host, port, timeout=timeout, context=ctx) if security == "ssl"
              else smtplib.SMTP(host, port, timeout=timeout))
    with server as s:
        s.ehlo()
        if security == "starttls":
            s.starttls(context=ctx)
            s.ehlo()
        if user:
            s.login(user, password)
        s.send_message(msg)


def _explain(e: Exception) -> str:
    """A short, safe reason (never contains the password)."""
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return "the mail server rejected the login (check SMTP_USER and SMTP_PASSWORD; Gmail needs an app password)"
    if isinstance(e, smtplib.SMTPRecipientsRefused):
        return "the mail server refused the recipient address"
    if isinstance(e, (socket.gaierror, ConnectionError, TimeoutError, socket.timeout, smtplib.SMTPConnectError,
                      smtplib.SMTPServerDisconnected)):
        return "the mail server could not be reached (check SMTP_HOST and SMTP_PORT)"
    if isinstance(e, ssl.SSLError):
        return "the secure connection to the mail server failed (check SMTP_PORT and SMTP_SECURITY)"
    return f"{type(e).__name__}: {str(e)[:160]}"


def deliver(email_id: str, to: str, subject: str, answer: str, reason: str, source: str) -> dict:
    """Send (EMAIL_MODE=smtp) or save to the outbox. Always keeps a copy in outbox/. Never raises.
    status: sent (real email), saved (outbox only) or failed (with error)."""
    m = mode()
    msg = compose(email_id, to, subject, answer, reason, source)
    status, error = "saved", None
    if m == "off":
        status, error = "failed", "email is switched off (EMAIL_MODE=off)"
    elif m == "smtp":
        limit = int(setting("EMAIL_LIMIT", "20") or 20)
        if _SENT["n"] >= limit:
            status, error = "failed", f"the limit of {limit} emails per run was reached (EMAIL_LIMIT)"
        else:
            try:
                _smtp_send(msg)
                status = "sent"
                _SENT["n"] += 1
            except Exception as e:  # noqa: BLE001
                status, error = "failed", _explain(e)
    d = outbox_dir()
    path = d / f"{email_id}.eml"
    try:
        with _LOCK:
            d.mkdir(parents=True, exist_ok=True)
            path.write_bytes(bytes(msg))
            with open(d / "outbox.jsonl", "a", encoding="utf-8") as fh:
                fh.write(json.dumps({"email_id": email_id, "to": to, "subject": msg["Subject"], "mode": m,
                                     "status": status, "error": error, "file": str(path), "source": source,
                                     "at": time.strftime("%Y-%m-%d %H:%M:%S")}, ensure_ascii=False) + "\n")
    except Exception as e:  # noqa: BLE001
        if status == "saved":
            status, error = "failed", f"the outbox could not be written ({type(e).__name__})"
    return {"email_id": email_id, "to": to, "subject": msg["Subject"], "mode": m, "status": status,
            "error": error, "file": str(path)}


def list_outbox(limit: int = 20) -> list[dict]:
    """The latest emails in the outbox log, newest first."""
    f = outbox_dir() / "outbox.jsonl"
    if not f.exists():
        return []
    rows = [json.loads(line) for line in f.read_text(encoding="utf-8").splitlines() if line.strip()]
    return list(reversed(rows[-limit:]))
