// filepath: src/commands/pipeline/dataset_review.rs

use crate::ai::prompt_engine::render_prompt;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Deserialize, Serialize)]
pub(crate) struct DatasetHeader {
    pub columns: Vec<String>,
    pub fingerprint: String,
}

#[derive(Serialize)]
pub(crate) struct DatasetReview {
    pub header: DatasetHeader,
    pub provider: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum PrivacyCategory {
    Identity,
    Contact,
    Location,
    Health,
    Financial,
    Credentials,
    Other,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PrivacyFinding {
    index: usize,
    category: PrivacyCategory,
    reason: String,
}

pub(crate) fn validate_source(path: &str) -> Result<(), String> {
    let path = std::path::Path::new(path);
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("csv"))
    {
        return Err("Pilih file dengan ekstensi .csv.".into());
    }
    let metadata = path
        .metadata()
        .map_err(|_| "File CSV tidak dapat dibuka.")?;
    if !metadata.is_file() || metadata.len() > 50 * 1024 * 1024 {
        return Err("Pilih file CSV dengan ukuran maksimal 50 MB.".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn cmd_prepare_dataset_review(
    path: String,
    state: State<'_, AppState>,
) -> Result<DatasetReview, String> {
    validate_source(&path)?;
    let header = state
        .python_client
        .dataset_review_header(&path)
        .await
        .map_err(|_| "Header CSV tidak dapat dibaca.")?;
    let provider = state.ai_router()?.configured_provider().to_string();
    Ok(DatasetReview { header, provider })
}

fn review_payload(columns: &[String]) -> Result<String, String> {
    let payload = serde_json::to_string(columns).map_err(|_| "Nama kolom tidak dapat dibaca.")?;
    if payload.len() > 24_000 {
        return Err(
            "Daftar kolom terlalu panjang untuk diperiksa AI. Gunakan tinjauan manual.".into(),
        );
    }
    Ok(payload)
}

fn is_common_attribute_or_bare_id(column: &str) -> bool {
    let normalized = column
        .split(|ch: char| ch.is_whitespace() || matches!(ch, '_' | '-'))
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();

    // Match whole names so qualifiers such as "resident id" can still signal identity.
    matches!(
        normalized.as_str(),
        "id" | "sex"
            | "gender"
            | "jenis kelamin"
            | "age"
            | "age group"
            | "age range"
            | "usia"
            | "umur"
            | "kelompok usia"
            | "rentang usia"
            | "regency"
            | "city"
            | "province"
            | "kabupaten"
            | "kota"
            | "provinsi"
            | "education"
            | "education level"
            | "pendidikan"
            | "tingkat pendidikan"
            | "occupation"
            | "job"
            | "job category"
            | "pekerjaan"
            | "kategori pekerjaan"
            | "income"
            | "annual income"
            | "pendapatan"
            | "penghasilan"
            | "loan amount"
            | "nilai pinjaman"
            | "jumlah pinjaman"
            | "installment"
            | "installments"
            | "cicilan"
            | "angsuran"
            | "score"
            | "credit score"
            | "skor"
            | "skor kredit"
            | "balance"
            | "account balance"
            | "saldo"
            | "saldo rekening"
    )
}

fn parse_findings(text: &str, columns: &[String]) -> Result<Vec<PrivacyFinding>, String> {
    let text = text.trim();
    let json = text
        .strip_prefix("```json")
        .and_then(|body| body.strip_suffix("```"))
        .unwrap_or(text)
        .trim();
    let entries = serde_json::from_str::<Vec<PrivacyFinding>>(json)
        .map_err(|_| "Respons pemeriksaan AI tidak valid.")?;
    let mut seen = std::collections::HashSet::new();
    Ok(entries
        .into_iter()
        .filter(|finding| {
            columns
                .get(finding.index)
                .is_some_and(|column| !is_common_attribute_or_bare_id(column))
                && !finding.reason.trim().is_empty()
                && finding.reason.chars().count() <= 160
                && seen.insert(finding.index)
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn cmd_review_dataset_columns(
    path: String,
    fingerprint: String,
    provider: String,
    state: State<'_, AppState>,
) -> Result<Vec<PrivacyFinding>, String> {
    validate_source(&path)?;
    let header: DatasetHeader = state
        .python_client
        .dataset_review_header(&path)
        .await
        .map_err(|_| "Header CSV tidak dapat dibaca.")?;
    if header.fingerprint != fingerprint {
        return Err("CSV berubah. Batalkan dan impor ulang.".into());
    }
    let system = render_prompt("pipeline/review-dataset-columns.system.md", &[])?;
    let payload = review_payload(&header.columns)?;
    let router = state.ai_router()?.clone();
    let response = router
        .complete_with_confirmed_provider(&provider, &payload, &system)
        .await
        .map_err(|_| "Pemeriksaan AI gagal. Periksa provider aktif atau tinjau secara manual.")?;
    parse_findings(&response, &header.columns)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn review_payload_contains_only_original_column_names_in_order() {
        assert_eq!(
            review_payload(&["email".into(), "email".into()]).unwrap(),
            r#"["email","email"]"#
        );
    }

    #[tokio::test]
    async fn confirmed_provider_receives_only_the_headers_as_user_data() {
        use std::io::{BufRead, BufReader, Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind fake provider");
        let mut client = crate::ai::router9_client::NineRouterClient::new("test-key".into());
        client.base_url = format!("http://{}", listener.local_addr().unwrap());
        let provider = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(&mut socket);
            let mut size = None;
            loop {
                let mut line = String::new();
                assert_ne!(reader.read_line(&mut line).unwrap(), 0);
                if line == "\r\n" {
                    break;
                }
                if let Some((key, value)) = line.split_once(':') {
                    if key.eq_ignore_ascii_case("content-length") {
                        size = Some(value.trim().parse::<usize>().unwrap());
                    }
                }
            }
            let mut body = vec![0; size.unwrap()];
            reader.read_exact(&mut body).unwrap();
            let response = r#"{"choices":[{"message":{"content":"[]"}}]}"#;
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(),
                response
            )
            .unwrap();
            serde_json::from_slice::<serde_json::Value>(&body).unwrap()
        });
        let router = crate::ai::router::Router9 {
            nine_router: Some(client),
            ..Default::default()
        };
        let payload = review_payload(&["email".into(), "age".into()]).unwrap();
        assert!(router
            .complete_with_confirmed_provider("deepseek", &payload, "review")
            .await
            .is_err());
        let result = router
            .complete_with_confirmed_provider("9router", &payload, "review")
            .await
            .unwrap();
        assert_eq!(result, "[]");
        let body = provider.join().unwrap();
        assert_eq!(
            body["messages"],
            serde_json::json!([
                {"role":"system","content":"review"},
                {"role":"user","content":"[\"email\",\"age\"]"}
            ])
        );
    }

    #[test]
    fn review_flags_validate_indices_and_deduplicate_without_changing_column_identity() {
        let columns = ["email".into(), "email".into()];
        let flags = parse_findings(
            r#"[{"index":1,"category":"contact","reason":"Email"},
                 {"index":7,"category":"contact","reason":"Unknown"},
                 {"index":1,"category":"other","reason":"Duplicate"}]"#,
            &columns,
        )
        .unwrap();
        assert_eq!(flags.len(), 1);
        assert_eq!(flags[0].index, 1);
        assert!(parse_findings("unstructured", &columns).is_err());
    }

    #[test]
    fn review_flags_ignore_general_attributes_when_provider_flags_every_header() {
        let columns = [
            "Jenis_Kelamin",
            "NIK",
            "Id",
            "age-group",
            "personal_email",
            "Provinsi",
            "nomor_hp",
            "City",
            "address_line_1",
            "kelompok  usia",
            "GPS_coordinates",
            "Pendidikan",
            "tanggal_lahir",
            "Job Category",
            "customer_id",
            "Pendapatan",
            "nomor_rekening",
            "Loan_Amount",
            "card_number",
            "cicilan",
            "full_name",
            "Credit Score",
            "Saldo-Rekening",
            "city_resident_id",
        ]
        .map(String::from);
        let findings = (0..columns.len())
            .map(|index| serde_json::json!({"index": index, "category": "identity", "reason": "Saran AI"}))
            .collect::<Vec<_>>();
        let response = serde_json::to_string(&findings).unwrap();

        let flags = parse_findings(&response, &columns).unwrap();
        let indices = flags.iter().map(|flag| flag.index).collect::<Vec<_>>();

        assert_eq!(indices, [1, 4, 6, 8, 10, 12, 14, 16, 18, 20, 23]);
    }
}
