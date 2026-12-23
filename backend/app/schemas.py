from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_]+$")
    password: str = Field(min_length=6, max_length=72)

    @field_validator("password")
    @classmethod
    def password_within_bcrypt_limit(cls, value: str) -> str:
        # bcrypt 只接受不超过 72 字节的密码，多字节字符按 UTF-8 字节数校验
        if len(value.encode("utf-8")) > 72:
            raise ValueError("密码过长（UTF-8 编码不能超过 72 字节）")
        return value


class LoginRequest(BaseModel):
    username: str
    password: str


class ConversationCreate(BaseModel):
    model: Literal["deepseek-flash", "deepseek-v4-pro"] = "deepseek-flash"


class ConversationUpdate(BaseModel):
    title: str = Field(max_length=100)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("标题不能为空")
        return title


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    model: str
    created_at: datetime
    updated_at: datetime


class ChatRequest(BaseModel):
    conversation_id: int
    content: str = Field(min_length=1, max_length=32000)
    model: Literal["deepseek-flash", "deepseek-v4-pro"]
    thinking: bool = False
    search: bool = False

    @field_validator("content", mode="before")
    @classmethod
    def strip_content(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: str
    content: str
    reasoning_content: str | None
    annotations: list | None
    model: str | None
    thinking: bool
    search: bool
    created_at: datetime
