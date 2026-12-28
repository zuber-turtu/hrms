import re
from typing import Optional

PASSWORD_POLICY_MESSAGE = (
    "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character."
)


def validate_password_strength(password: Optional[str]) -> Optional[str]:
    """
    Validate password strength:
    - Minimum 8 characters
    - At least 1 uppercase letter (A-Z)
    - At least 1 lowercase letter (a-z)
    - At least 1 digit (0-9)
    - At least 1 special character (non-alphanumeric)
    Returns None if valid, or a human-readable error message.
    """
    pw = password or ""
    if (
        len(pw) < 8
        or not re.search(r"[A-Z]", pw)
        or not re.search(r"[a-z]", pw)
        or not re.search(r"\d", pw)
        or not re.search(r"[^A-Za-z0-9]", pw)
    ):
        return PASSWORD_POLICY_MESSAGE
    return None
