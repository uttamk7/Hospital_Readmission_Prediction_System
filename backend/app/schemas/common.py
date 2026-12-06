from __future__ import annotations

from typing import Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict

T = TypeVar("T")

Role = Literal["admin", "clinician", "analyst"]
RiskTier = Literal["low", "medium", "high"]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):  # noqa: UP046 - pydantic generic model
    items: list[T]
    total: int
    page: int
    size: int
    pages: int


class Message(BaseModel):
    detail: str


class ModelRef(BaseModel):
    id: int
    name: str
    version: str
    display_name: str
