import ast
import re

from fastapi import APIRouter, HTTPException
from models import ParameterLiteralRequest, ValidateRequest, ValidateResponse, ValidationReason
from utils.parameter_literals import extract_parameter_literals
from utils.step_guards import guard_reasons
from utils.validator import ALLOWED_IMPORTS, validate_script

router = APIRouter()
_PLACEHOLDER = re.compile(r"\{\{([a-z][a-z0-9_]*)\}\}")


def _placeholder_reasons(template: str) -> list[ValidationReason]:
    matches = list(_PLACEHOLDER.finditer(template))
    if "{{" in template and not matches:
        return [ValidationReason(code="placeholder_invalid", message="Invalid placeholder")]
    source_parts = []
    cursor = 0
    names = []
    for index, match in enumerate(matches):
        source_parts.append(template[cursor:match.start()])
        name = f"__template_{index}__"
        names.append((name, match))
        source_parts.append(name)
        cursor = match.end()
    source_parts.append(template[cursor:])
    try:
        tree = ast.parse("".join(source_parts))
    except SyntaxError as error:
        return [ValidationReason(code="template_syntax", message=str(error))]
    parents = {child: parent for parent in ast.walk(tree) for child in ast.iter_child_nodes(parent)}
    nodes = {node.id: node for node in ast.walk(tree) if isinstance(node, ast.Name) and node.id.startswith("__template_")}
    reasons = []
    for name, match in names:
        node = nodes.get(name)
        parent = parents.get(node)
        valid = isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load)
        valid = valid and not (isinstance(parent, ast.Call) and parent.func is node)
        valid = valid and not (isinstance(parent, ast.Attribute) and parent.value is node)
        if not valid:
            reasons.append(ValidationReason(code="placeholder_position", message="Placeholder is not in executable expression value position", position=match.start()))
    return reasons


@router.post("", response_model=ValidateResponse)
async def validate(request: ValidateRequest):
    reasons = _placeholder_reasons(request.template)
    validation = validate_script(request.code)
    if not validation.is_safe:
        reasons.append(ValidationReason(code="script_rejected", message=validation.reason, line=validation.line))
    else:
        reasons.extend(
            ValidationReason(code="step_guard", message=message)
            for message in guard_reasons(request.step_type, request.code)
        )
    return ValidateResponse(
        valid=not reasons,
        reasons=reasons,
        allowed_imports=sorted(ALLOWED_IMPORTS),
    )


@router.post("/parameter-literals")
async def parameter_literals(request: ParameterLiteralRequest):
    # This endpoint is local only. Never execute source or evaluate expressions.
    if not validate_script(request.code).is_safe:
        raise HTTPException(status_code=422, detail="Script validation failed")
    return extract_parameter_literals(request.code, request.step_type, request.names)
