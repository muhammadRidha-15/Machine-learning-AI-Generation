from pydantic import BaseModel


class ValidateRequest(BaseModel):
    template: str
    code: str
    step_type: str | None = None


class ParameterLiteralRequest(BaseModel):
    code: str
    step_type: str
    names: list[str]

class ValidationReason(BaseModel):
    code: str
    message: str
    position: int | None = None
    line: int | None = None


class ValidateResponse(BaseModel):
    valid: bool
    reasons: list[ValidationReason]
    allowed_imports: list[str] = []
