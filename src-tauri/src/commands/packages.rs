// filepath: src/commands/packages.rs

use tauri::State;
use crate::models::{PackageActionResponse, PackageItem, PackageListResponse};
use crate::state::AppState;

#[tauri::command]
pub async fn cmd_list_installed_packages(
    state: State<'_, AppState>,
) -> Result<PackageListResponse, String> {
    state.python_client.list_packages().await
}

#[tauri::command]
pub async fn cmd_check_package_status(
    package_name: String,
    state: State<'_, AppState>,
) -> Result<Option<PackageItem>, String> {
    let list_resp = cmd_list_installed_packages(state).await?;
    let target = package_name.to_lowercase();

    let found = list_resp
        .packages
        .into_iter()
        .find(|p| p.name.to_lowercase() == target);

    Ok(found)
}

#[tauri::command]
pub async fn cmd_install_package(
    package_name: String,
    state: State<'_, AppState>,
) -> Result<PackageActionResponse, String> {
    let response: PackageActionResponse = state.python_client.install_package(&package_name).await?;
    if response.success {
        let _ = state.session.clear_available_libraries();
    }
    Ok(response)
}

#[tauri::command]
pub async fn cmd_uninstall_package(
    package_name: String,
    state: State<'_, AppState>,
) -> Result<PackageActionResponse, String> {
    let response: PackageActionResponse = state.python_client.uninstall_package(&package_name).await?;
    if response.success {
        let _ = state.session.clear_available_libraries();
    }
    Ok(response)
}
