from pydantic import BaseModel


class ValidateRequest(BaseModel):
    template: str
    code: str


class ValidationReason(BaseModel):
    code: str
    message: str
    position: int | None = None


class ValidateResponse(BaseModel):
    valid: bool
    reasons: list[ValidationReason]
