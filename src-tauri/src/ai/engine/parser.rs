// filepath: src/ai/engine/parser.rs
//! AI Response Parsing Helper
//! Extracts and parses JSON, code blocks, parameters, and structured outputs from AI responses.

use serde::de::DeserializeOwned;
use regex::Regex;
use crate::models::StepParameter;

/// Sanitize generated code to auto-fix common invalid scikit-learn transformer call patterns
/// and auto-correct capitalization artifacts (e.g. Import -> import, Df -> df, Print -> print).
pub(crate) fn sanitize_generated_code(code: &str) -> String {
    let mut sanitized = code.to_string();

    // Auto-fix: Capitalization artifacts caused by OS/Editor auto-correct (e.g. Import, Df, Print, Pd, Np)
    let cap_fixes: &[(&str, &str)] = &[
        (r"(?m)^\s*Import\b", "import"),
        (r"(?m)^\s*From\b", "from"),
        (r"\bPrint\s*\(", "print("),
        (r"\bDf\s*=", "df ="),
        (r"\bDf\b", "df"),
        (r"\bPd\.", "pd."),
        (r"\bNp\.", "np."),
    ];

    for (pattern, replacement) in cap_fixes {
        if let Ok(re) = Regex::new(pattern) {
            sanitized = re.replace_all(&sanitized, *replacement).to_string();
        }
    }

    // Auto-fix: Unsafe globals() / locals() reflection patterns -> direct variable access
    let reflection_fixes: &[(&str, &str)] = &[
        (r#"\bglobals\s*\(\s*\)\s*\.\s*get\s*\(\s*['"](\w+)['"]\s*(?:,\s*[^)]+)?\)"#, "$1"),
        (r#"\bglobals\s*\(\s*\)\s*\[\s*['"](\w+)['"]\s*\]"#, "$1"),
        (r#"\bin\s+globals\s*\(\s*\)"#, "in dir()"),
        (r#"\blocals\s*\(\s*\)\s*\.\s*get\s*\(\s*['"](\w+)['"]\s*(?:,\s*[^)]+)?\)"#, "$1"),
        (r#"\blocals\s*\(\s*\)\s*\[\s*['"](\w+)['"]\s*\]"#, "$1"),
        (r#"\bin\s+locals\s*\(\s*\)"#, "in dir()"),
    ];

    for (pattern, replacement) in reflection_fixes {
        if let Ok(re) = Regex::new(pattern) {
            sanitized = re.replace_all(&sanitized, *replacement).to_string();
        }
    }

    // Auto-fix: encoder/scaler.fit_transform(X, y) -> fit_transform(X)
    if let Ok(re) = Regex::new(r#"(?:fit_transform)\s*\(\s*([^,\(\)]+(?:\([^\)]*\))?)\s*,\s*(?:df\[[^\]]+\]|target_col|y_?\w*|df\[target_col\]|df\[['"][^'"]+['"]\])\s*\)"#) {
        sanitized = re.replace_all(&sanitized, "fit_transform($1)").to_string();
    }

    // Auto-fix: Strip outer try-except wrapper if present
    if let Ok(re) = Regex::new(r"(?s)^\s*try:\s*\n(.*)\nexcept(?:\s+[^\n:]+)?:\s*(?:[^\n]*print[^\n]*|[^\n]*pass|[^\n]*raise)?\s*$") {
        if let Some(caps) = re.captures(&sanitized) {
            if let Some(body) = caps.get(1) {
                let lines: Vec<&str> = body.as_str().lines().collect();
                let unindented: Vec<String> = lines.iter().map(|line| {
                    if line.starts_with("    ") {
                        line[4..].to_string()
                    } else {
                        line.to_string()
                    }
                }).collect();
                sanitized = unindented.join("\n").trim().to_string();
            }
        }
    }

    sanitized
}

/// Parsed code response structure containing extracted script code, explanation, and parameters.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedCodeResponse {
    pub code: String,
    pub explanation: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
    pub parameter_error: Option<String>,
}

/// Extract and deserialize JSON from content that may be wrapped in markdown code blocks
/// or contain extra explanatory text before/after JSON.
pub(crate) fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    let trimmed = content.trim();

    let first_brace = trimmed.find('{');
    let first_bracket = trimmed.find('[');

    let json_str = match (first_brace, first_bracket) {
        (Some(brace_idx), Some(bracket_idx)) => {
            if brace_idx < bracket_idx {
                if let Some(end) = trimmed.rfind('}') {
                    &trimmed[brace_idx..=end]
                } else {
                    trimmed
                }
            } else {
                if let Some(end) = trimmed.rfind(']') {
                    &trimmed[bracket_idx..=end]
                } else {
                    trimmed
                }
            }
        }
        (Some(brace_idx), None) => {
            if let Some(end) = trimmed.rfind('}') {
                let candidate = &trimmed[brace_idx..=end];
                if candidate.contains("}, {") {
                    let wrapped = format!("[{}]", candidate);
                    return serde_json::from_str(&wrapped)
                        .map_err(|e| format!("JSON parse error (auto-wrapped): {}. Original: {}", e, candidate));
                }
                candidate
            } else {
                trimmed
            }
        }
        (None, Some(bracket_idx)) => {
            if let Some(end) = trimmed.rfind(']') {
                &trimmed[bracket_idx..=end]
            } else {
                trimmed
            }
        }
        (None, None) => trimmed,
    };

    serde_json::from_str(json_str)
        .map_err(|e| format!("JSON parse error: {}. Content: {}", e, json_str))
}

/// Alias for `extract_json` to provide consistent naming.
#[allow(dead_code)]
pub(crate) fn parse_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    extract_json(content)
}

/// Strip markdown code fences (e.g. ```python ... ``` or ``` ... ```) from code strings.
pub(crate) fn strip_code_fence(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.starts_with("```") {
        let lines: Vec<&str> = trimmed.lines().collect();
        if lines.len() >= 2 && lines.last().map_or(false, |l| l.trim() == "```") {
            return lines[1..lines.len() - 1].join("\n");
        }
    }
    trimmed.to_string()
}

/// Parse AI response containing code, explanation, and parameters.
pub(crate) fn parse_code_response(content: &str) -> ParsedCodeResponse {
    let trimmed = content.trim();

    if let Ok(parsed) = extract_json::<serde_json::Value>(trimmed) {
        let raw_code = parsed["code"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| strip_code_fence(trimmed));
        let code = sanitize_generated_code(&raw_code);
        let explanation = parsed["explanation"].as_str().map(|s| s.to_string());
        let (parameters, parameter_error) = match parsed.get("parameters") {
            None | Some(serde_json::Value::Null) => (None, None),
            Some(serde_json::Value::Array(items)) => {
                let decoded = items.iter().map(|item| {
                    let mut item = item.clone();
                    if let Some(fields) = item.as_object_mut() {
                        // Provenance belongs to the application, not the AI response.
                        fields.remove("source");
                        fields.remove("ignored");
                    }
                    let key = item["key"].as_str().unwrap_or("tanpa nama").to_owned();
                    serde_json::from_value(item).map_err(|_| format!("Parameter '{key}': struktur atau tipe metadata tidak sah"))
                }).collect::<Result<Vec<_>, _>>();
                match decoded {
                    Ok(parameters) => (
                        Some(crate::models::step_parameters::sanitize_ai_candidates(parameters)),
                        None,
                    ),
                    Err(error) => (None, Some(error)),
                }
            }
            Some(_) => (None, Some("Kandidat parameter harus berupa daftar".into())),
        };

        ParsedCodeResponse {
            code,
            explanation,
            parameters,
            parameter_error,
        }
    } else {
        let raw_code = strip_code_fence(trimmed);
        ParsedCodeResponse {
            code: sanitize_generated_code(&raw_code),
            explanation: None,
            parameters: None,
            parameter_error: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn preserves_imputation_select_options_for_validation() {
        let response = serde_json::json!({
            "code": "imputer = SimpleImputer(strategy='median')",
            "parameters": [{
                "key": "strategy",
                "label": "Strategi imputasi",
                "description": "Isi nilai kosong",
                "param_type": "select",
                "value": "median",
                "default": "median",
                "options": ["mean", "median", "most_frequent", "constant"]
            }]
        });
        let parsed = parse_code_response(&response.to_string());
        assert!(parsed.parameter_error.is_none());
        let mut parameters = parsed.parameters.expect("select parameter decoded");
        assert_eq!(parameters[0].options, Some(["mean", "median", "most_frequent", "constant"].map(str::to_owned).to_vec()));
        assert!(crate::models::step_parameters::validate_parameters(&parameters).is_ok());
        parameters[0].options = None;
        assert!(crate::models::step_parameters::validate_parameters(&parameters).is_err());
        parameters[0].options = Some(vec!["mean".into()]);
        assert!(crate::models::step_parameters::validate_parameters(&parameters).is_err());
    }

    #[test]
    fn parse_code_response_drops_empty_ai_parameter_candidates() {
        let response = serde_json::json!({
            "code": "df = df.drop(columns=[c for c in [] if c in df.columns])",
            "parameters": [
                {"key": "extra_drop", "label": "Extra Drop", "description": "", "param_type": "string", "value": "", "default": ""},
                {"key": "kolom_dibuang", "label": "Kolom Dibuang", "description": "", "param_type": "string", "value": null, "default": null},
                {"key": "keep", "label": "Keep", "description": "", "param_type": "string", "value": "ok", "default": "ok"}
            ]
        });
        let parsed = parse_code_response(&response.to_string());
        assert!(parsed.parameter_error.is_none());
        let parameters = parsed.parameters.expect("parameters");
        assert_eq!(parameters.len(), 1);
        assert_eq!(parameters[0].key, "keep");
    }

    #[test]
    fn test_extract_json_plain() {
        let input = r#"{"key": "value"}"#;
        let result: Value = extract_json(input).unwrap();
        assert_eq!(result["key"], "value");
    }

    #[test]
    fn test_extract_json_with_markdown() {
        let input = "```json\n{\"key\": \"value\"}\n```";
        let result: Value = extract_json(input).unwrap();
        assert_eq!(result["key"], "value");
    }

    #[test]
    fn test_extract_json_with_text_before() {
        let input = "Here is the result: {\"key\": \"value\"}";
        let result: Value = extract_json(input).unwrap();
        assert_eq!(result["key"], "value");
    }

    #[test]
    fn test_extract_json_array() {
        let input = r#"[{"step_type": "impute"}]"#;
        let result: Vec<Value> = extract_json(input).unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0]["step_type"], "impute");
    }

    #[test]
    fn test_strip_code_fence() {
        let input = "```python\nimport pandas as pd\n```";
        assert_eq!(strip_code_fence(input), "import pandas as pd");

        let input_plain = "import pandas as pd";
        assert_eq!(strip_code_fence(input_plain), "import pandas as pd");
    }

    #[test]
    fn test_parse_code_response_json() {
        let input = r#"{
            "code": "df.fillna(0)",
            "explanation": "Imputed missing values",
            "parameters": [{
                "key": "strategy",
                "label": "Strategy",
                "description": "Imputation strategy",
                "param_type": "select",
                "value": "mean",
                "default": "mean",
                "options": ["mean", "median"]
            }]
        }"#;
        let parsed = parse_code_response(input);
        assert_eq!(parsed.code, "df.fillna(0)");
        assert_eq!(parsed.explanation, Some("Imputed missing values".to_string()));
        assert!(parsed.parameters.is_some());
        let params = parsed.parameters.unwrap();
        assert_eq!(params.len(), 1);
        assert_eq!(params[0].key, "strategy");
    }

    #[test]
    fn test_sanitize_generated_code_onehot_encoder() {
        let bad_code = "encoded = encoder.fit_transform(df[cat_cols], df[target_col])";
        let fixed = sanitize_generated_code(bad_code);
        assert_eq!(fixed, "encoded = encoder.fit_transform(df[cat_cols])");
    }

    #[test]
    fn test_sanitize_fit_transform_with_quoted_target() {
        let bad = "ohe.fit_transform(df[cat_cols], df['math_score'])";
        assert_eq!(sanitize_generated_code(bad), "ohe.fit_transform(df[cat_cols])");
    }

    #[test]
    fn test_sanitize_fit_transform_with_y_var() {
        let bad = "scaler.fit_transform(df[num_cols], y_train)";
        assert_eq!(sanitize_generated_code(bad), "scaler.fit_transform(df[num_cols])");
    }

    #[test]
    fn test_sanitize_capitalization_artifacts() {
        let bad = "Import pandas as pd\n\nDf = pd.read_csv('a.csv')\nPrint(f'{df.shape}')";
        let expected = "import pandas as pd\n\ndf = pd.read_csv('a.csv')\nprint(f'{df.shape}')";
        assert_eq!(sanitize_generated_code(bad), expected);
    }

    #[test]
    fn test_sanitize_preserves_valid_code() {
        let good = "model.fit(X_train, y_train)";
        assert_eq!(sanitize_generated_code(good), good);
    }

    #[test]
    fn test_sanitize_globals_reflection() {
        let bad = "model = globals().get('model')\ndf = globals()['df']\nif 'model' in globals(): pass";
        let expected = "model = model\ndf = df\nif 'model' in dir(): pass";
        assert_eq!(sanitize_generated_code(bad), expected);
    }

    #[test]
    fn test_sanitize_locals_reflection() {
        let bad = "model = locals().get('model')\ndf = locals()['df']\nif 'model' in locals(): pass";
        let expected = "model = model\ndf = df\nif 'model' in dir(): pass";
        assert_eq!(sanitize_generated_code(bad), expected);
    }

    #[test]
    fn test_parse_code_response_raw_code() {
        let input = "```python\ndf.fillna(0)\n```";
        let parsed = parse_code_response(input);
        assert_eq!(parsed.code, "df.fillna(0)");
        assert_eq!(parsed.explanation, None);
        assert_eq!(parsed.parameters, None);
    }
}
