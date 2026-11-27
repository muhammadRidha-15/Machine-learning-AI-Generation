// filepath: src/ai/memory/template_render.rs

use std::collections::BTreeMap;
use serde_json::Value;

use crate::db::memory::templates::PipelineTemplate;
use crate::db::Database;
use crate::sidecar::client::PythonSidecarClient;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum RenderStatus { Rendered, RenderFailed, ValidationFailed }

#[derive(Debug, PartialEq)]
pub(crate) struct RenderResult {
    pub status: RenderStatus,
    pub code: Option<String>,
    pub reasons: Vec<RenderReason>,
}

#[derive(Debug, PartialEq)]
pub(crate) struct RenderReason { pub code: String, pub message: String }

fn reason(code: &str, message: impl Into<String>) -> RenderReason {
    RenderReason { code: code.into(), message: message.into() }
}

pub(crate) async fn render_template(
    db: &Database,
    sidecar: &PythonSidecarClient,
    template_id: i64,
    version: i64,
    params: &BTreeMap<String, Value>,
) -> RenderResult {
    let template = match db.get_template(template_id, version) {
        Ok(Some(template)) => template,
        Ok(None) => return failed("template_not_found", "explicit template version not found"),
        Err(error) => return failed("template_store", error.to_string()),
    };
    let result = render(&template, params);
    if result.status != RenderStatus::Rendered { return result; }
    let code = result.code.as_deref().unwrap_or_default();
    match sidecar.validate_script(&template.code_template, code).await {
        Ok(_) => result,
        Err(error) => RenderResult { status: RenderStatus::ValidationFailed, code: None, reasons: vec![reason("validation_failed", error.to_string())] },
    }
}

pub(crate) fn render(template: &PipelineTemplate, params: &BTreeMap<String, Value>) -> RenderResult {
    let schema: Value = match serde_json::from_str(&template.params_schema) {
        Ok(value) => value,
        Err(error) => return failed("invalid_schema", error.to_string()),
    };
    let schema = match schema.as_object() { Some(value) => value, None => return failed("invalid_schema", "schema must be object") };
    if schema.keys().any(|key| !valid_key(key)) { return failed("invalid_schema", "invalid parameter name"); }
    if schema.len() != params.len() || schema.keys().any(|key| !params.contains_key(key)) {
        return failed("parameter_set", "parameters must exactly match schema");
    }
    for (key, definition) in schema {
        if let Err(message) = validate_value(key, definition, &params[key]) { return failed("parameter", message); }
    }
    let mut output = String::with_capacity(template.code_template.len());
    let mut cursor = 0;
    let bytes = template.code_template.as_bytes();
    while cursor < bytes.len() {
        if bytes[cursor..].starts_with(b"{{") {
            let end = match template.code_template[cursor + 2..].find("}}") { Some(end) => cursor + 2 + end, None => return failed("placeholder", "unterminated placeholder") };
            let key = &template.code_template[cursor + 2..end];
            if !valid_key(key) { return failed("placeholder", "invalid placeholder"); }
            let value = match params.get(key) { Some(value) => value, None => return failed("placeholder", "unknown placeholder") };
            output.push_str(&python_literal(value));
            cursor = end + 2;
        } else {
            output.push(bytes[cursor] as char);
            cursor += 1;
        }
    }
    RenderResult { status: RenderStatus::Rendered, code: Some(output), reasons: vec![] }
}

fn failed(code: &str, message: impl Into<String>) -> RenderResult {
    RenderResult { status: RenderStatus::RenderFailed, code: None, reasons: vec![reason(code, message)] }
}

fn valid_key(key: &str) -> bool { !key.is_empty() && key.as_bytes()[0].is_ascii_lowercase() && key.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_') }

fn validate_value(key: &str, schema: &Value, value: &Value) -> Result<(), String> {
    let object = schema.as_object().ok_or_else(|| format!("{key}: schema entry must be object"))?;
    let kind = object.get("type").and_then(Value::as_str).ok_or_else(|| format!("{key}: missing type"))?;
    let valid = match kind { "string" => value.as_str().is_some_and(|v| !v.trim().is_empty()), "number" => value.as_f64().is_some_and(f64::is_finite), "boolean" => value.is_boolean(), "list" => value.is_array(), "select" => value.as_str().is_some_and(|v| !v.trim().is_empty()), _ => false };
    if !valid { return Err(format!("{key}: invalid type or empty value")); }
    if let Some(min) = object.get("min").and_then(Value::as_f64) { if value.as_f64().is_some_and(|v| v < min) { return Err(format!("{key}: below minimum")); } }
    if let Some(max) = object.get("max").and_then(Value::as_f64) { if value.as_f64().is_some_and(|v| v > max) { return Err(format!("{key}: above maximum")); } }
    if let Some(options) = object.get("options").and_then(Value::as_array) { if !options.iter().any(|option| option == value) { return Err(format!("{key}: value not in options")); } }
    Ok(())
}

fn python_literal(value: &Value) -> String {
    match value { Value::Null => "None".into(), Value::Bool(v) => v.to_string().replace("true", "True").replace("false", "False"), Value::Number(v) => v.to_string(), Value::String(v) => format!("'{}'", v.replace('\\', "\\\\").replace('\'', "\\'").replace('\n', "\\n").replace('\r', "\\r").replace('\t', "\\t")), Value::Array(v) => format!("[{}]", v.iter().map(python_literal).collect::<Vec<_>>().join(", ")), Value::Object(v) => format!("{{{}}}", v.iter().map(|(k, val)| format!("{}: {}", python_literal(&Value::String(k.clone())), python_literal(val))).collect::<Vec<_>>().join(", ")) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deterministic_and_escaped() {
        let template = PipelineTemplate { id: 1, step_type: "x".into(), version: 1, status: "active".into(), code_template: "x = {{value}}".into(), params_schema: r#"{"value":{"type":"string"}}"#.into(), capabilities: "[]".into(), fingerprint: "x".into(), created_at: None, activated_at: None };
        let mut params = BTreeMap::new(); params.insert("value".into(), Value::String("a\n'b".into()));
        let first = render(&template, &params); assert_eq!(first, render(&template, &params)); assert_eq!(first.code.as_deref(), Some("x = 'a\\n\\'b'"));
    }
}
