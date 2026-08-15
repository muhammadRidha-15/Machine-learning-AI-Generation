/**
 * JSON Parsing Helper
 * Extract and parse JSON from AI responses that may contain markdown or extra text
 */

use serde::de::DeserializeOwned;

/// Extract JSON from content that may be wrapped in markdown code blocks or have extra text
/// Returns the parsed JSON object
pub fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    let trimmed = content.trim();
    
    // Try to find JSON object boundaries
    let json_str = if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        &trimmed[start..=end]
    } else if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        // Also support JSON arrays
        &trimmed[start..=end]
    } else {
        trimmed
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
