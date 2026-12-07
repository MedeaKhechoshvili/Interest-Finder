"""Start the Compose backend with persistent local secrets."""

import os
import secrets
from pathlib import Path


def load_or_create_secret(env_name: str, file_name: str) -> None:
    """Use the environment value if set, otherwise create and reuse a secret file."""
    if os.environ.get(env_name):
        return

    secret_path = Path("/data") / file_name
    secret_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with open(
            secret_path, "x", opener=lambda path, flags: os.open(path, flags, 0o600)
        ) as secret_file:
            secret_file.write(secrets.token_urlsafe(32))
    except FileExistsError:
        pass
    os.environ[env_name] = secret_path.read_text().strip()


def main() -> None:
    # JWT signing secret
    load_or_create_secret("JWT_SECRET_KEY", "jwt-secret")
    # password pepper. losing this file makes existing passwords unusable.
    # for a real deployment, set PASSWORD_PEPPER in the environment instead so
    # it is stored apart from the database volume
    load_or_create_secret("PASSWORD_PEPPER", "password-pepper")

    os.execvp("uvicorn", ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"])


if __name__ == "__main__":
    main()
