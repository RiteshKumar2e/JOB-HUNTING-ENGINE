"""Account emails: verify an address, choose a new password. Nothing else is ever sent from here."""
from __future__ import annotations

import asyncio
import logging
import smtplib
from email.message import EmailMessage

from ..config import get_settings
from ..errors import AppError

log = logging.getLogger("jobhunt.mail")


def _deliver(msg: EmailMessage) -> None:
    s = get_settings()
    kind = smtplib.SMTP_SSL if s.smtp_port == 465 else smtplib.SMTP
    with kind(s.smtp_host, s.smtp_port, timeout=20) as server:
        if s.smtp_port != 465:
            server.starttls()
        if s.smtp_user:
            server.login(s.smtp_user, s.smtp_password)
        server.send_message(msg)


async def send(to: str, subject: str, body: str) -> None:
    s = get_settings()
    if not s.mail_configured:
        raise AppError("This installation can't send email yet. Its owner needs to set SMTP_HOST and MAIL_FROM.", "MAIL_NOT_CONFIGURED", 503)
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.mail_from, to, subject
    msg.set_content(body)
    try:
        await asyncio.to_thread(_deliver, msg)
    except (OSError, smtplib.SMTPException) as exc:
        log.error("email not sent: %s", type(exc).__name__)
        raise AppError("The email couldn't be sent. Try again in a few minutes.", "MAIL_FAILED", 502) from exc
