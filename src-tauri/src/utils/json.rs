//! JSON Parsing Helper
//! Extract and parse JSON from AI responses that may contain markdown or extra text

use serde::de::DeserializeOwned;

/// Extract JSON from content that may be wrapped in markdown code blocks or have extra text.
/// 
/// This function handles AI responses that may include:
/// - Markdown code blocks (```json ... ```)
/// - Extra explanatory text before or after the JSON
/// - Both JSON objects and arrays
/// 
/// # Arguments
/// 
/// * `content` - The raw string content that contains JSON
/// 
/// # Returns
/// 
/// * `Ok(T)` - Successfully parsed JSON of type T
/// * `Err(String)` - Parse error with context about what failed
/// 
/// # Examples
/// 
/// ```
/// use serde_json::Value;
/// 
/// let content = "```json\n{\"key\": \"value\"}\n```";
/// let result: Value = extract_json(content).unwrap();
/// ```
pub fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    let trimmed = content.trim();

    let first_brace = trimmed.find('{');
    let first_bracket = trimmed.find('[');

    let json_str = match (first_brace, first_bracket) {
        (Some(brace_idx), Some(bracket_idx)) => {
            if brace_idx < bracket_idx {
                // Object muncul duluan: misal { "target_columns": ["col"] }
                if let Some(end) = trimmed.rfind('}') {
                    &trimmed[brace_idx..=end]
                } else {
                    trimmed
                }
            } else {
                // Array muncul duluan: misal [ { "step_type": "drop" } ]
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
        let input = r#"[{"id": 1}, {"id": 2}]"#;
        let result: Vec<Value> = extract_json(input).unwrap();
        assert_eq!(result.len(), 2);
    }
}
