"""Build fixed GitHub links without trusting PR text, URLs or recipient inputs."""
from email.message import EmailMessage
import json
import os
import re

KINDS = {
    "review": ("Dependency needs review", "pull"),
    "blocked": ("Dependency needs review", "actions/runs"),
    "quality": ("Code Quality failed", "actions/runs"),
    "merge": ("Automatic merge failed", "actions/runs"),
    "security": ("Security alert needs attention", "security/dependabot"),
    "update": ("Dependabot update failed", "actions/runs"),
    "repair": ("Security repair failed", "actions/runs"),
}


def build_alert(env):
    rows = json.loads(env["ALERT_ROWS"])
    if not isinstance(rows, list) or not 1 <= len(rows) <= 100:
        raise ValueError("Invalid batch size")
    lines = []
    for row in rows:
        if not isinstance(row, list) or len(row) != 3:
            raise ValueError("Invalid entry")
        repo, kind, number = row
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", repo) or repo in (".", ".."):
            raise ValueError("Invalid repository")
        if type(number) is not int or number <= 0:
            raise ValueError("Invalid reference")
        title, path = KINDS[kind]
        lines.append(f"{repo} - {title}\nhttps://github.com/chrismuha/{repo}/{path}/{number}")
    msg = EmailMessage()
    msg["From"] = env["MAIL_FROM"]
    msg["To"] = env["MAIL_TO"]
    msg["Subject"] = "[GitHub] " + (lines[0].splitlines()[0] if len(lines) == 1
                                  else f"{len(lines)} items need attention")
    msg.set_content("\n\n".join(lines))
    return msg


def deliver(env, send):
    if not all(env.get(k) for k in ("MAIL_FROM", "MAIL_TO", "MAIL_PASSWORD")):
        raise RuntimeError("Email settings unavailable")
    message = build_alert(env)
    if env["PREVIEW"] == "true":
        print("Settings present and message validated. No email sent.")
    elif env["PREVIEW"] == "false":
        send(message, env)
        print("Gmail accepted the notification.")
    else:
        raise ValueError("Invalid preview selection")
