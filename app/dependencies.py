from datetime import datetime, timedelta
from typing import Optional
from fastapi import Depends, HTTPException, status, Request
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models.employee import Employee

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password):
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=15)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt

def extract_token_from_request(request: Request) -> Optional[str]:
    """
    Extracts JWT token from Authorization Bearer header or fallback HttpOnly cookie.
    Query-parameter tokens (?token=) are intentionally disallowed to prevent token
    leakage in server logs, browser history, and Referer headers.
    """
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    return request.cookies.get(settings.COOKIE_NAME)


def get_token_from_cookie(request: Request):
    token = extract_token_from_request(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )
    return token


def get_current_user(request: Request, db: Session = Depends(get_db)):
    token = extract_token_from_request(request)
    if not token:
        return None  # Return None if not logged in
    
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        email: str = payload.get("sub")
        if email is None:
            return None
    except JWTError:
        return None
        
    user = db.query(Employee).filter(Employee.email == email).first()
    if not user:
        return None
        
    token_ver = payload.get("ver")
    if token_ver is None or token_ver != (user.token_version or 1):
        return None

    return user


def require_auth(current_user: Employee = Depends(get_current_user)):
    if not current_user or not current_user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return current_user

class RoleChecker:
    def __init__(self, allowed_roles: list):
        self.allowed_roles = allowed_roles

    def __call__(self, user: Employee = Depends(require_auth)):
        # Super Admin has unconditional universal access across all routes
        if user.role == "super_admin" or getattr(user, "is_super_admin", False):
            return user
        if user.role not in self.allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted"
            )
        return user


# Convenient Preconfigured Role Dependency Checkers
require_super_admin = RoleChecker(["super_admin"])
require_admin = RoleChecker(["super_admin", "admin"])
require_hr = RoleChecker(["super_admin", "admin", "hr", "hr_admin"])
require_manager = RoleChecker(["super_admin", "admin", "hr", "hr_admin", "manager"])

