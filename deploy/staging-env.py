#!/usr/bin/env python3
import base64
import json
import os
from pathlib import Path
import re
import secrets
import sys

mode, env_path, root, email, fingerprint = sys.argv[1:]
path = Path(env_path)
smtp = {"SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"}
hex_secret = re.compile(r"[a-f0-9]{64}")
origin = "https://roznama.bandai.sa"
fixed = {
    "APP_ORIGIN": origin,
    "BETTER_AUTH_URL": origin,
    "ROZNAMA_DOMAIN": "roznama.bandai.sa",
    "ROZNAMA_BIND_PORT": "13210",
    "TZ": "Asia/Riyadh",
    "POSTGRES_DB": "roznama_staging",
    "POSTGRES_USER": "roznama_staging",
    "ADMIN_EMAIL_ALLOWLIST": email,
    "VAPID_SUBJECT": "mailto:" + email,
    "ROZNAMA_STATUS_DIR": root + "/status",
    "BACKUP_STATUS_PATH": "/run/roznama/backup/status.json",
    "ROZNAMA_BACKUP_DIR": root + "/backups",
    "BACKUP_GPG_HOME": root + "/backup-keyring",
    "BACKUP_GPG_RECIPIENT": fingerprint,
    "BACKUP_GPG_SIGNER": fingerprint,
}
secret_keys = ["POSTGRES_PASSWORD", "BETTER_AUTH_SECRET", "CALENDAR_FEED_SECRET"]
pair = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]
google_pair = ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
mutable = {
    "ROZNAMA_BACKUP_MODE",
    "BACKUP_DESTINATION",
    "BACKUP_RCLONE_CONFIG",
    "DATABASE_URL",
    "ROZNAMA_IMAGE",
    "SOURCE_USER_AGENT",
}
managed = smtp | fixed.keys() | set(secret_keys) | set(pair) | set(google_pair) | mutable


def require(condition):
    if not condition:
        raise ValueError("invalid configuration")


def decode(value, size):
    require(re.fullmatch(r"[A-Za-z0-9_-]+", value))
    raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    require(len(raw) == size)
    return raw


def run():
    require(mode in {"inspect", "write"})
    require(re.fullmatch(r"[A-Za-z0-9_+.-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", email))
    require(re.fullmatch(r"[0-9A-Fa-f]{40}|[0-9A-Fa-f]{64}", fingerprint))
    original = path.read_bytes()
    require(b"\0" not in original)
    with os.fdopen(3) as resolved:
        values = json.load(resolved)
    require(isinstance(values, dict) and values.keys() <= managed)
    require(all(isinstance(value, str) for value in values.values()))
    require(all(values.get(key, "").strip() for key in smtp))
    require(not values.get("ROZNAMA_IMAGE"))
    require(all(key not in values or values[key] == value for key, value in fixed.items()))
    require(all(key not in values or hex_secret.fullmatch(values[key]) for key in secret_keys))
    google_id, google_secret = (values.get(key, "") for key in google_pair)
    require(
        (not google_id and not google_secret)
        or (
            re.fullmatch(r"[0-9]+(-[a-z0-9]+)?\.apps\.googleusercontent\.com", google_id)
            and re.fullmatch(r"\S+", google_secret)
        )
    )

    existing = [values[key] for key in secret_keys if key in values]
    require(len(existing) == len(set(existing)))
    private = values.get(pair[1])
    public = values.get(pair[0])
    require((public is None) == (private is None))
    if public is not None:
        require(decode(public, 65)[0] == 4)
        decode(private, 32)
    if "DATABASE_URL" in values:
        password = values.get("POSTGRES_PASSWORD", "")
        require(re.fullmatch(
            r"postgresql://roznama_staging:" + re.escape(password)
            + r"@postgres(?::5432)?/(?:roznama_staging|roznama_restore_[A-Za-z0-9_]+)",
            values["DATABASE_URL"],
        ) and password)

    backup_mode = values.get("ROZNAMA_BACKUP_MODE", "local")
    destination = values.get("BACKUP_DESTINATION", "")
    config = values.get("BACKUP_RCLONE_CONFIG", "")
    require(
        (backup_mode == "local" and not destination and not config)
        or (backup_mode == "off-host" and ":" in destination and config.startswith("/"))
    )
    if mode == "inspect":
        if public is not None:
            print(public, private)
        return

    if public is None:
        public, private = sys.stdin.read().split()
        require(decode(public, 65)[0] == 4)
        decode(private, 32)
    generated = {key: values.get(key) or secrets.token_hex(32) for key in secret_keys}
    desired = {
        **fixed,
        **generated,
        "SOURCE_USER_AGENT": "",
        pair[0]: public,
        pair[1]: private,
        "DATABASE_URL": (
            "postgresql://roznama_staging:" + generated["POSTGRES_PASSWORD"]
            + "@postgres/roznama_staging"
        ),
        "ROZNAMA_BACKUP_MODE": backup_mode,
        "BACKUP_DESTINATION": destination,
        "BACKUP_RCLONE_CONFIG": config,
    }
    addition = "".join(f"{key}={value}\n" for key, value in desired.items() if key not in values)
    sys.stdout.buffer.write(original)
    if addition:
        if original and not original.endswith(b"\n"):
            sys.stdout.buffer.write(b"\n")
        sys.stdout.buffer.write(addition.encode())


try:
    run()
except (OSError, ValueError, TypeError):
    sys.exit("Staging environment has missing, conflicting, or invalid configuration.")
