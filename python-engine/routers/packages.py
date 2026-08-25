import json
import re
import subprocess
import sys
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter()

_SAFE_PACKAGE_NAME = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$")

REQUIRED_PACKAGES = [
    "pandas",
    "numpy",
    "scipy",
    "scikit-learn",
    "matplotlib",
    "seaborn",
    "imbalanced-learn",
]

OPTIONAL_PACKAGES = [
    "xgboost",
    "lightgbm",
    "catboost",
    "statsmodels",
    "prophet",
    "scikit-surprise",
    "shap",
    "lime",
    "optuna",
    "polars",
    "plotly",
    "ydata-profiling",
]


class PackageItem(BaseModel):
    name: str
    version: str
    is_required: bool
    is_optional: bool = False
    status: str


class PackageListResponse(BaseModel):
    packages: list[PackageItem]
    python_version: str
    environment_path: str


@router.post("/list", response_model=PackageListResponse)
async def list_packages():
    try:
        res = subprocess.run(
            [sys.executable, "-m", "pip", "list", "--format=json"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if res.returncode != 0:
            raise HTTPException(status_code=500, detail=f"Pip list failed: {res.stderr}")

        raw_list = json.loads(res.stdout)
        installed_dict = {pkg["name"].lower(): (pkg["name"], pkg["version"]) for pkg in raw_list}

        result_packages: list[PackageItem] = []
        processed_names = set()

        # 1. Process Required Packages
        for req in REQUIRED_PACKAGES:
            req_lower = req.lower()
            processed_names.add(req_lower)
            if req_lower in installed_dict:
                orig_name, version = installed_dict[req_lower]
                result_packages.append(
                    PackageItem(
                        name=orig_name,
                        version=version,
                        is_required=True,
                        is_optional=False,
                        status="installed",
                    )
                )
            else:
                result_packages.append(
                    PackageItem(
                        name=req,
                        version="",
                        is_required=True,
                        is_optional=False,
                        status="missing",
                    )
                )

        # 2. Process Optional Packages
        for opt in OPTIONAL_PACKAGES:
            opt_lower = opt.lower()
            processed_names.add(opt_lower)
            if opt_lower in installed_dict:
                orig_name, version = installed_dict[opt_lower]
                result_packages.append(
                    PackageItem(
                        name=orig_name,
                        version=version,
                        is_required=False,
                        is_optional=True,
                        status="installed",
                    )
                )
            else:
                result_packages.append(
                    PackageItem(
                        name=opt,
                        version="",
                        is_required=False,
                        is_optional=True,
                        status="missing",
                    )
                )

        # 3. Custom / Other Installed Packages
        for pkg in raw_list:
            lower_name = pkg["name"].lower()
            if lower_name not in processed_names:
                result_packages.append(
                    PackageItem(
                        name=pkg["name"],
                        version=pkg["version"],
                        is_required=False,
                        is_optional=False,
                        status="installed",
                    )
                )

        py_version = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"

        return PackageListResponse(
            packages=result_packages,
            python_version=py_version,
            environment_path=sys.executable,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="Timed out getting package list")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list packages: {str(e)}")


class PackageActionRequest(BaseModel):
    package_name: str


class PackageActionResponse(BaseModel):
    success: bool
    package_name: str
    message: str


def _validate_package_name(name: str) -> str:
    """Strip optional version spec and validate the base name is safe."""
    # Allow e.g. "pandas==2.2.0" or "pandas>=1.0"
    base = re.split(r"[=!<>]", name.strip())[0]
    if not _SAFE_PACKAGE_NAME.match(base):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid package name: '{base}'. Only alphanumeric, dash, dot, underscore allowed.",
        )
    return name.strip()


@router.post("/install", response_model=PackageActionResponse)
async def install_package(req: PackageActionRequest):
    pkg = _validate_package_name(req.package_name)
    try:
        res = subprocess.run(
            [sys.executable, "-m", "pip", "install", pkg],
            capture_output=True,
            text=True,
            timeout=120,
        )
        if res.returncode != 0:
            return PackageActionResponse(
                success=False,
                package_name=pkg,
                message=res.stderr.strip() or res.stdout.strip(),
            )
        return PackageActionResponse(
            success=True,
            package_name=pkg,
            message=f"Package '{pkg}' installed successfully.",
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail=f"Timed out installing '{pkg}'")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Install failed: {str(e)}")


@router.post("/uninstall", response_model=PackageActionResponse)
async def uninstall_package(req: PackageActionRequest):
    pkg = _validate_package_name(req.package_name)
    try:
        res = subprocess.run(
            [sys.executable, "-m", "pip", "uninstall", "-y", pkg],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if res.returncode != 0:
            return PackageActionResponse(
                success=False,
                package_name=pkg,
                message=res.stderr.strip() or res.stdout.strip(),
            )
        return PackageActionResponse(
            success=True,
            package_name=pkg,
            message=f"Package '{pkg}' uninstalled successfully.",
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail=f"Timed out uninstalling '{pkg}'")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Uninstall failed: {str(e)}")
