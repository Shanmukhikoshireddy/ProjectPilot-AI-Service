import logging
import os
import smtplib
from email.message import EmailMessage

log = logging.getLogger(__name__)


def notify_offer(recipient_email: str | None, developer_name: str, title: str, reference: str) -> None:
    """Best-effort notification for local offers; never writes to Azure or company data."""
    recipient = (recipient_email or "").strip()
    manager = os.getenv("MANAGER_EMAIL", "").strip().casefold()
    if os.getenv("EMAIL_ENABLED", "false").casefold() != "true" or not recipient:
        return
    if recipient.casefold() == manager:
        return
    try:
        message = EmailMessage()
        message["Subject"] = f"ProjectPilot work offer: {title}"
        message["From"] = os.getenv("SMTP_FROM_EMAIL", os.getenv("SMTP_USERNAME", ""))
        message["To"] = recipient
        message.set_content(
            f"Hello {developer_name},\n\n"
            f"A work item has been offered to you in ProjectPilot: {title}.\n"
            f"Offer reference: {reference}\n\n"
            "Sign in to ProjectPilot to review the story and its tasks."
        )
        with smtplib.SMTP(os.getenv("SMTP_HOST", "smtp.gmail.com"), int(os.getenv("SMTP_PORT", "587")), timeout=20) as smtp:
            smtp.starttls()
            smtp.login(os.getenv("SMTP_USERNAME", ""), os.getenv("SMTP_PASSWORD", ""))
            smtp.send_message(message)
    except Exception:
        log.exception("Unable to send work offer notification to %s", recipient)
