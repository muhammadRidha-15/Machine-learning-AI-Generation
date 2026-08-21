// filepath: src-tauri/src/ai/parser.rs
//! AI Response Parsing Helper
//! Extracts and parses JSON, code blocks, parameters, and structured outputs from AI responses.

use serde::de::DeserializeOwned;
use crate::models::StepParameter;

/// Parsed code response structure containing extracted script code, explanation, and parameters.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedCodeResponse {
    pub code: String,
    pub explanation: Option<String>,
    pub parameters: Option<Vec<StepParameter>>,
}

/// Extract and deserialize JSON from content that may be wrapped in markdown code blocks
/// or contain extra explanatory text before/after JSON.
pub fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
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
pub fn parse_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    extract_json(content)
}

/// Strip markdown code fences (e.g. ```python ... ``` or ``` ... ```) from code strings.
pub fn strip_code_fence(input: &str) -> String {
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
/// Handles JSON responses `{ "code": "...", "explanation": "...", "parameters": [...] }`
/// as well as plain text / markdown code fence fallbacks.
pub fn parse_code_response(content: &str) -> ParsedCodeResponse {
    let trimmed = content.trim();

    if let Ok(parsed) = extract_json::<serde_json::Value>(trimmed) {
        let code = parsed["code"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| strip_code_fence(trimmed));
        let explanation = parsed["explanation"].as_str().map(|s| s.to_string());
        let parameters = parsed
            .get("parameters")
            .and_then(|p| serde_json::from_value(p.clone()).ok());

        ParsedCodeResponse {
            code,
            explanation,
            parameters,
        }
    } else {
        ParsedCodeResponse {
            code: strip_code_fence(trimmed),
            explanation: None,
            parameters: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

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
    fn test_parse_code_response_raw_code() {
        let input = "```python\ndf.fillna(0)\n```";
        let parsed = parse_code_response(input);
        assert_eq!(parsed.code, "df.fillna(0)");
        assert_eq!(parsed.explanation, None);
        assert_eq!(parsed.parameters, None);
    }
}
