// filepath: src/commands/pipeline/execution/available_libraries.rs
//
// Builds the `{{available_libraries}}` prompt hint: the installed packages that the
// curated catalog says generated scripts may import. Cached per workspace session;
// `cmd_install_package` / `cmd_uninstall_package` clear the cache.

use crate::models::{PackageItem, PackageListResponse};
use crate::state::AppState;

/// Modules every sandbox run may import regardless of pip state (curated core + stdlib).
const ALWAYS_AVAILABLE: &[&str] = &[
    "collections",
    "json",
    "math",
    "matplotlib",
    "numpy",
    "pandas",
    "re",
    "scipy",
    "seaborn",
    "sklearn",
    "string",
    "unicodedata",
    "warnings",
];

pub(crate) async fn resolve_available_libraries(state: &AppState) -> String {
    if let Ok(Some(cached)) = state.session.get_available_libraries() {
        return cached;
    }

    // Do not cache a failed sidecar call; the next step retries instead of reusing an empty list.
    let Ok(list) = state
        .python_client
        .list_packages::<PackageListResponse>()
        .await
    else {
        return format_available_libraries(&[]);
    };
    let text = format_available_libraries(&list.packages);
    let _ = state.session.set_available_libraries(text.clone());
    text
}

pub(crate) fn format_available_libraries(packages: &[PackageItem]) -> String {
    let mut seen: Vec<&str> = Vec::new();
    let mut extras: Vec<String> = Vec::new();

    for package in packages.iter().filter(|p| p.status == "installed") {
        let import_name = package.import_name.trim();
        if import_name.is_empty() || ALWAYS_AVAILABLE.contains(&import_name) {
            continue;
        }
        if seen.contains(&import_name) {
            continue;
        }
        seen.push(import_name);

        let mut line = import_name.to_string();
        if !package.name.eq_ignore_ascii_case(import_name) {
            line.push_str(" (pip: ");
            line.push_str(&package.name);
            line.push(')');
        }
        if !package.steps.is_empty() {
            line.push_str(" [steps: ");
            line.push_str(&package.steps.join(", "));
            line.push(']');
        }
        extras.push(line);
    }

    let core = ALWAYS_AVAILABLE.join(", ");
    if extras.is_empty() {
        format!(
            "core (selalu tersedia): {core}\nTidak ada library katalog tambahan yang terpasang."
        )
    } else {
        format!("core (selalu tersedia): {core}\nterpasang (katalog):\n- {}", extras.join("\n- "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn package(name: &str, import_name: &str, status: &str, steps: &[&str]) -> PackageItem {
        PackageItem {
            name: name.to_string(),
            version: "1.0.0".to_string(),
            is_required: true,
            is_optional: false,
            status: status.to_string(),
            import_name: import_name.to_string(),
            steps: steps.iter().map(|step| step.to_string()).collect(),
        }
    }

    #[test]
    fn missing_packages_never_appear_in_the_prompt_hint() {
        let packages = vec![
            package("pandas", "pandas", "installed", &[]),
            package("imbalanced-learn", "imblearn", "installed", &["class_balancing"]),
            package("xgboost", "xgboost", "missing", &["training"]),
        ];

        let text = format_available_libraries(&packages);

        assert!(text.contains("imblearn (pip: imbalanced-learn) [steps: class_balancing]"));
        assert!(!text.contains("xgboost"));
    }

    #[test]
    fn custom_packages_without_catalog_import_are_ignored() {
        let packages = vec![
            package("polars", "", "installed", &[]),
            package("stopwordsiso", "stopwordsiso", "installed", &["text_cleaning"]),
        ];

        let text = format_available_libraries(&packages);

        assert!(!text.contains("polars"));
        assert!(text.contains("stopwordsiso [steps: text_cleaning]"));
        assert!(text.contains("sklearn"));
    }

    #[test]
    fn empty_listing_still_lists_core_modules() {
        let text = format_available_libraries(&[]);
        assert!(text.contains("core (selalu tersedia)"));
        assert!(text.contains("pandas") && text.contains("sklearn"));
        assert!(text.contains("Tidak ada library katalog tambahan"));
    }
}
