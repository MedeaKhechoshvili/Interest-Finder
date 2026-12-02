"""Start the Compose backend with a persistent local signing secret."""

import os
import secrets
from pathlib import Path


def main() -> None:
    if not os.environ.get("JWT_SECRET_KEY"):
        secret_path = Path("/data/jwt-secret")
        secret_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with open(
                secret_path, "x", opener=lambda path, flags: os.open(path, flags, 0o600)
            ) as secret_file:
                secret_file.write(secrets.token_urlsafe(32))
        except FileExistsError:
            pass
        os.environ["JWT_SECRET_KEY"] = secret_path.read_text().strip()

    os.execvp("uvicorn", ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"])


if __name__ == "__main__":
    main()
