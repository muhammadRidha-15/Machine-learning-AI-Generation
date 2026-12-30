from pydantic import BaseModel, Field


class PackageItem(BaseModel):
    name: str
    version: str
    is_required: bool
    is_optional: bool = False
    status: str
    import_name: str = ""
    steps: list[str] = Field(default_factory=list)


class PackageListResponse(BaseModel):
    packages: list[PackageItem]
    python_version: str
    environment_path: str


class PackageActionRequest(BaseModel):
    package_name: str


class PackageActionResponse(BaseModel):
    success: bool
    package_name: str
    message: str
