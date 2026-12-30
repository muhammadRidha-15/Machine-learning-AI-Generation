// filepath: src/models/packages.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PackageItem {
    pub name: String,
    pub version: String,
    pub is_required: bool,
    #[serde(default)]
    pub is_optional: bool,
    pub status: String,
    /// Top-level Python import name from the curated catalog (empty for custom packages).
    #[serde(default)]
    pub import_name: String,
    /// Pipeline steps this library is relevant to (empty when always applicable).
    #[serde(default)]
    pub steps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PackageListResponse {
    pub packages: Vec<PackageItem>,
    pub python_version: String,
    pub environment_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PackageActionResponse {
    pub success: bool,
    pub package_name: String,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_package_list_response_deserialization() {
        let json_data = serde_json::json!({
            "packages": [
                {
                    "name": "pandas",
                    "version": "2.2.0",
                    "is_required": true,
                    "status": "installed"
                },
                {
                    "name": "xgboost",
                    "version": "",
                    "is_required": true,
                    "status": "missing"
                }
            ],
            "python_version": "3.13.0",
            "environment_path": "C:\\Python313\\python.exe"
        });

        let resp: PackageListResponse = serde_json::from_value(json_data).unwrap();
        assert_eq!(resp.packages.len(), 2);
        assert_eq!(resp.packages[0].name, "pandas");
        assert!(resp.packages[0].is_required);
        assert_eq!(resp.packages[1].status, "missing");
    }
}
