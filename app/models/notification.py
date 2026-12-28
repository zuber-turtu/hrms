from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.timezone import get_ist_now


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(40), nullable=False, default="general", index=True)
    target_url = Column(String(255), nullable=True)
    mobile_route = Column(String(255), nullable=True)
    is_read = Column(Boolean, nullable=False, default=False, index=True)
    created_at = Column(DateTime, nullable=False, default=get_ist_now, index=True)

    user = relationship("Employee", foreign_keys=[user_id])


class DevicePushToken(Base):
    __tablename__ = "device_push_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    expo_push_token = Column(String(255), nullable=False, unique=True, index=True)
    platform = Column(String(30), nullable=False, default="android")
    updated_at = Column(DateTime, nullable=False, default=get_ist_now, onupdate=get_ist_now)

    user = relationship("Employee", foreign_keys=[user_id])
