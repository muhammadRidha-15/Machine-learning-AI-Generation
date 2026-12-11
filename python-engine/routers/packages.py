import json
import re
import subprocess
import sys
from fastapi import APIRouter, HTTPException
from models.packages_schemas import (
    PackageActionRequest,
    PackageActionResponse,
    PackageItem,
    PackageListResponse,
)
from utils.library_catalog import optional_entries, required_entries

router = APIRouter()

_SAFE_PACKAGE_NAME = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$")

_REQUIRED_BOOSTING_PACKAGES = ("xgboost", "lightgbm", "catboost")

# Derived from the curated catalog so validator, listings, and prompt hints agree.
REQUIRED_ENTRIES = required_entries()
OPTIONAL_ENTRIES = optional_entries()

REQUIRED_PACKAGES = [entry.pip_name for entry in REQUIRED_ENTRIES]
OPTIONAL_PACKAGES = [entry.pip_name for entry in OPTIONAL_ENTRIES]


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
        for entry in REQUIRED_ENTRIES:
            req = entry.pip_name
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
                        import_name=entry.import_name,
                        steps=list(entry.steps),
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
                        import_name=entry.import_name,
                        steps=list(entry.steps),
                    )
                )

        # 2. Process Optional Packages
        for entry in OPTIONAL_ENTRIES:
            opt = entry.pip_name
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
                        import_name=entry.import_name,
                        steps=list(entry.steps),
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
                        import_name=entry.import_name,
                        steps=list(entry.steps),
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


def _get_validated_package_base_name(name: str) -> str:
    """Extract and validate a package base name from an optional version spec."""
    base = re.split(r"[=!<>]", name.strip(), maxsplit=1)[0]
    if not _SAFE_PACKAGE_NAME.match(base):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid package name: '{base}'. Only alphanumeric, dash, dot, underscore allowed.",
        )
    return base.lower()


def _validate_package_name(name: str) -> str:
    """Validate a package requirement while preserving an optional version spec."""
    _get_validated_package_base_name(name)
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
    pkg = _get_validated_package_base_name(req.package_name)
    if pkg in _REQUIRED_BOOSTING_PACKAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Package '{pkg}' is required and cannot be uninstalled.",
        )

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
