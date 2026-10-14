from pydantic import BaseModel


class ExecuteRequest(BaseModel):
    script: str
    csv_path: str
    step_type: str
