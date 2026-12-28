import datetime
from typing import Optional
from pydantic import BaseModel


class NotificationOut(BaseModel):
    id: int
    user_id: int
    title: str
    message: str
    category: str
    target_url: Optional[str] = None
    mobile_route: Optional[str] = None
    is_read: bool
    created_at: datetime.datetime

    class Config:
        from_attributes = True


class UnreadCountOut(BaseModel):
    unread_count: int


class PushTokenRegisterRequest(BaseModel):
    expo_push_token: str
    platform: Optional[str] = "android"
