// filepath: src-tauri/src/workspace/project_schema_registry.rs
//
// The registry is the only authority for project schema compatibility, JSON
// canonicalization, and archive safety. Archive replay code consumes its result.

use std::collections::{BTreeSet, HashMap};
use std::fmt;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::{Duration, Instant};

use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

use crate::models::{
    ProjectManifest, ProjectSchemaCompatibility, ProjectSchemaValidation, ProjectValidationFailure,
    EXECUTION_MANIFEST_VERSION,
};

pub const ACTIVE_PROJECT_SCHEMA_VERSION: u32 = 1;
pub const CANONICAL_JSON_PROFILE: &str = "MLFlow-JCS-1";
const MAX_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_ENTRY_COUNT: u64 = 10_000;
const MAX_ENTRY_UNCOMPRESSED_BYTES: u64 = 128 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_JSON_BYTES: u64 = 64 * 1024 * 1024;
const MAX_COMPRESSION_RATIO: u64 = 100;
const EOCD_SIGNATURE: u32 = 0x0605_4b50;
const CENTRAL_DIRECTORY_SIGNATURE: u32 = 0x0201_4b50;
const VALIDATION_TIMEOUT: Duration = Duration::from_secs(10);

pub(crate) type SchemaValidationResult = ProjectSchemaValidation;
pub(crate) type SchemaCompatibility = ProjectSchemaCompatibility;

#[derive(Debug, Clone)]
pub(crate) struct MigratedManifest {
    pub manifest: ProjectManifest,
    pub validation: SchemaValidationResult,
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedArchive {
    entries: HashMap<String, ZipEntry>,
}

impl ValidatedArchive {
    pub(crate) fn entry_size(&self, path: &str) -> Option<u64> {
        self.entries.get(path).map(|entry| entry.uncompressed_size)
    }

    pub(crate) fn contains(&self, path: &str) -> bool {
        self.entries.contains_key(path)
    }
}

#[derive(Debug, Clone)]
struct ZipEntry {
    uncompressed_size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ProjectValidationError {
    pub failure: ProjectValidationFailure,
}

impl ProjectValidationError {
    pub(crate) fn new(code: impl Into<String>, reason: impl Into<String>) -> Self {
        Self {
            failure: ProjectValidationFailure {
                code: code.into(),
                reason: reason.into(),
            },
        }
    }

    #[cfg(test)]
    pub(crate) fn code(&self) -> &str {
        &self.failure.code
    }

    pub(crate) fn into_failure(self) -> ProjectValidationFailure {
        self.failure
    }
}

impl fmt::Display for ProjectValidationError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}: {}", self.failure.code, self.failure.reason)
    }
}

impl std::error::Error for ProjectValidationError {}

#[derive(Debug, Default, Clone, Copy)]
pub(crate) struct ProjectSchemaRegistry;

pub(crate) trait ArchiveValidationBudget {
    fn checkpoint(&mut self) -> Result<(), ProjectValidationError>;
}

pub(crate) struct DeadlineValidationBudget {
    deadline: Instant,
}

impl DeadlineValidationBudget {
    pub(crate) fn new(timeout: Duration) -> Self {
        Self {
            deadline: Instant::now() + timeout,
        }
    }

    pub(crate) fn for_archive_validation() -> Self {
        Self::new(VALIDATION_TIMEOUT)
    }
}

impl ArchiveValidationBudget for DeadlineValidationBudget {
    fn checkpoint(&mut self) -> Result<(), ProjectValidationError> {
        if Instant::now() > self.deadline {
            return Err(ProjectValidationError::new(
                "validation-timeout",
                "Validasi archive melewati batas waktu keamanan.",
            ));
        }
        Ok(())
    }
}

impl ProjectSchemaRegistry {
    pub(crate) fn active_version(&self) -> u32 {
        ACTIVE_PROJECT_SCHEMA_VERSION
    }

    pub(crate) fn validate_manifest(
        &self,
        manifest: &ProjectManifest,
    ) -> Result<SchemaValidationResult, ProjectValidationError> {
        let version = manifest.project_schema_version;
        let validation = match version {
            ACTIVE_PROJECT_SCHEMA_VERSION => SchemaValidationResult {
                file_schema_version: version,
                active_schema_version: self.active_version(),
                compatibility: SchemaCompatibility::Current,
                migration_path: Vec::new(),
                requires_resave: false,
            },
            0 => SchemaValidationResult {
                file_schema_version: version,
                active_schema_version: self.active_version(),
                compatibility: SchemaCompatibility::Migratable,
                migration_path: vec![0, ACTIVE_PROJECT_SCHEMA_VERSION],
                requires_resave: true,
            },
            unsupported if unsupported > self.active_version() => {
                return Err(ProjectValidationError::new(
                    "unsupported-schema",
                    "Versi proyek lebih baru dan belum didukung aplikasi ini.",
                ));
            }
            _ => {
                return Err(ProjectValidationError::new(
                    "missing-migration",
                    "Versi proyek lama tidak memiliki jalur migrasi yang terdaftar.",
                ));
            }
        };

        if manifest
            .engine_compatibility
            .minimum_execution_manifest_version
            > EXECUTION_MANIFEST_VERSION
        {
            return Err(ProjectValidationError::new(
                "unsupported-engine",
                "Proyek memerlukan execution engine yang lebih baru.",
            ));
        }
        if manifest
            .execution_manifest
            .get("execution_manifest_version")
            != Some(&serde_json::json!(EXECUTION_MANIFEST_VERSION))
        {
            return Err(ProjectValidationError::new(
                "unsupported-execution-manifest",
                "Versi execution manifest proyek tidak didukung.",
            ));
        }
        validate_archive_path(&manifest.dataset.archive_path)?;
        Ok(validation)
    }

    pub(crate) fn migrate_manifest(
        &self,
        mut manifest: ProjectManifest,
    ) -> Result<MigratedManifest, ProjectValidationError> {
        let validation = self.validate_manifest(&manifest)?;
        if validation.compatibility == SchemaCompatibility::Migratable {
            // Schema 0 has the same persisted replay fields; only its version marker changes.
            manifest.project_schema_version = self.active_version();
        }
        Ok(MigratedManifest {
            manifest,
            validation,
        })
    }

    #[cfg(test)]
    pub(crate) fn validate_archive(
        &self,
        source: &Path,
    ) -> Result<ValidatedArchive, ProjectValidationError> {
        let mut budget = DeadlineValidationBudget::for_archive_validation();
        self.validate_archive_with_budget(source, &mut budget)
    }

    pub(crate) fn validate_archive_with_budget(
        &self,
        source: &Path,
        budget: &mut dyn ArchiveValidationBudget,
    ) -> Result<ValidatedArchive, ProjectValidationError> {
        budget.checkpoint()?;
        let metadata = std::fs::symlink_metadata(source).map_err(|error| {
            ProjectValidationError::new(
                "unreadable-archive",
                format!("Tidak dapat membaca archive: {error}"),
            )
        })?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(ProjectValidationError::new(
                "unsafe-source",
                "Archive proyek bukan regular file.",
            ));
        }
        if metadata.len() > MAX_ARCHIVE_BYTES {
            return Err(ProjectValidationError::new(
                "archive-too-large",
                "Ukuran archive melewati batas keamanan.",
            ));
        }

        let mut file = File::open(source).map_err(|error| {
            ProjectValidationError::new(
                "unreadable-archive",
                format!("Tidak dapat membuka archive: {error}"),
            )
        })?;
        let directory = read_central_directory(&mut file, metadata.len(), budget)?;
        let mut entries = HashMap::new();
        let mut normalized_names = BTreeSet::new();
        let mut total_uncompressed = 0_u64;
        let mut total_json = 0_u64;

        for entry in directory {
            budget.checkpoint()?;
            validate_archive_path(&entry.name)?;
            let collision_key = entry.name.nfc().collect::<String>().to_lowercase();
            if !normalized_names.insert(collision_key) {
                return Err(ProjectValidationError::new(
                    "duplicate-entry",
                    "Archive memiliki nama entry yang bertabrakan.",
                ));
            }
            if entry.uncompressed_size > MAX_ENTRY_UNCOMPRESSED_BYTES {
                return Err(ProjectValidationError::new(
                    "entry-too-large",
                    "Entry archive melewati batas ukuran.",
                ));
            }
            total_uncompressed = total_uncompressed
                .checked_add(entry.uncompressed_size)
                .ok_or_else(|| {
                    ProjectValidationError::new("archive-too-large", "Ukuran archive tidak valid.")
                })?;
            if total_uncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES {
                return Err(ProjectValidationError::new(
                    "archive-too-large",
                    "Total entry archive melewati batas keamanan.",
                ));
            }
            if entry.name.ends_with(".json") {
                total_json = total_json
                    .checked_add(entry.uncompressed_size)
                    .ok_or_else(|| {
                        ProjectValidationError::new("json-too-large", "Ukuran JSON tidak valid.")
                    })?;
                if total_json > MAX_JSON_BYTES {
                    return Err(ProjectValidationError::new(
                        "json-too-large",
                        "Total JSON archive melewati batas keamanan.",
                    ));
                }
            }
            if entry.compressed_size > 0
                && entry.uncompressed_size
                    > entry.compressed_size.saturating_mul(MAX_COMPRESSION_RATIO)
            {
                return Err(ProjectValidationError::new(
                    "compression-ratio",
                    "Rasio kompresi archive tidak aman.",
                ));
            }
            entries.insert(
                entry.name,
                ZipEntry {
                    uncompressed_size: entry.uncompressed_size,
                },
            );
        }

        let has_current_layout =
            entries.contains_key("manifest.json") && entries.contains_key("project.json");
        let has_legacy_layout = entries.contains_key("project/manifest.json");
        if !has_current_layout && !has_legacy_layout {
            return Err(ProjectValidationError::new(
                "missing-required-entry",
                "Archive tidak memiliki manifest proyek.",
            ));
        }
        Ok(ValidatedArchive { entries })
    }
}

pub(crate) fn canonical_json_bytes(value: &Value) -> Result<Vec<u8>, ProjectValidationError> {
    let mut canonical = canonicalize_json(value)?;
    canonical.push('\n');
    Ok(canonical.into_bytes())
}

pub(crate) fn parse_canonical_json_bytes(bytes: &[u8]) -> Result<Value, ProjectValidationError> {
    let value = serde_json::from_slice(bytes)
        .map_err(|_| ProjectValidationError::new("invalid-json", "JSON archive tidak valid."))?;
    if canonical_json_bytes(&value)? != bytes {
        return Err(ProjectValidationError::new(
            "non-canonical-json",
            "JSON archive tidak memakai canonical JSON yang diwajibkan.",
        ));
    }
    Ok(value)
}

pub(crate) fn canonicalize_json(value: &Value) -> Result<String, ProjectValidationError> {
    validate_nfc(value)?;
    canonicalize_value(value, None)
}

fn canonicalize_value(
    value: &Value,
    field_name: Option<&str>,
) -> Result<String, ProjectValidationError> {
    match value {
        Value::Null => Ok("null".to_string()),
        Value::Bool(value) => Ok(value.to_string()),
        Value::String(value) => serde_json::to_string(value)
            .map_err(|error| ProjectValidationError::new("invalid-json", error.to_string())),
        Value::Number(number) => {
            if field_name.is_some_and(requires_string_number) {
                return Err(ProjectValidationError::new(
                    "unsafe-number",
                    "Identifier atau counter proyek harus diserialisasi sebagai string canonical.",
                ));
            }
            canonicalize_number(number)
        }
        Value::Array(values) => values
            .iter()
            .map(|value| canonicalize_value(value, None))
            .collect::<Result<Vec<_>, _>>()
            .map(|values| format!("[{}]", values.join(","))),
        Value::Object(values) => {
            let mut keys: Vec<&String> = values.keys().collect();
            keys.sort_unstable_by(|left, right| utf16_compare(left, right));
            let fields = keys
                .into_iter()
                .map(|key| {
                    let encoded_key = serde_json::to_string(key).map_err(|error| {
                        ProjectValidationError::new("invalid-json", error.to_string())
                    })?;
                    let encoded_value = canonicalize_value(&values[key], Some(key))?;
                    Ok(format!("{encoded_key}:{encoded_value}"))
                })
                .collect::<Result<Vec<_>, ProjectValidationError>>()?;
            Ok(format!("{{{}}}", fields.join(",")))
        }
    }
}

fn canonicalize_number(number: &serde_json::Number) -> Result<String, ProjectValidationError> {
    if let Some(integer) = number.as_i64() {
        return Ok(integer.to_string());
    }
    if let Some(integer) = number.as_u64() {
        return Ok(integer.to_string());
    }
    let value = number.as_f64().ok_or_else(|| {
        ProjectValidationError::new("non-finite-number", "JSON number tidak finite.")
    })?;
    if !value.is_finite() {
        return Err(ProjectValidationError::new(
            "non-finite-number",
            "JSON number tidak finite.",
        ));
    }
    if value == 0.0 {
        return Ok("0".to_string());
    }
    let encoded = serde_json::Number::from_f64(value)
        .ok_or_else(|| {
            ProjectValidationError::new("non-finite-number", "JSON number tidak finite.")
        })?
        .to_string();
    normalize_ecmascript_exponent(&encoded, value.abs())
}

fn normalize_ecmascript_exponent(
    encoded: &str,
    absolute: f64,
) -> Result<String, ProjectValidationError> {
    let Some((coefficient, exponent)) = encoded.split_once(['e', 'E']) else {
        return Ok(encoded.to_string());
    };
    let exponent: i32 = exponent
        .parse()
        .map_err(|_| ProjectValidationError::new("invalid-json", "Exponent JSON tidak valid."))?;
    if (1e-6..1e21).contains(&absolute) {
        return expand_exponent(coefficient, exponent);
    }
    Ok(format!("{coefficient}e{exponent:+}"))
}

fn expand_exponent(coefficient: &str, exponent: i32) -> Result<String, ProjectValidationError> {
    let negative = coefficient.starts_with('-');
    let plain = coefficient.trim_start_matches('-');
    let digits = plain.replace('.', "");
    let decimal_index = plain.find('.').unwrap_or(plain.len()) as i32;
    let target_index = decimal_index + exponent;
    let body = if target_index <= 0 {
        format!(
            "0.{}{}",
            "0".repeat(target_index.unsigned_abs() as usize),
            digits
        )
    } else if target_index as usize >= digits.len() {
        format!(
            "{}{}",
            digits,
            "0".repeat(target_index as usize - digits.len())
        )
    } else {
        format!(
            "{}.{}",
            &digits[..target_index as usize],
            &digits[target_index as usize..]
        )
    };
    Ok(if negative { format!("-{body}") } else { body })
}

fn validate_nfc(value: &Value) -> Result<(), ProjectValidationError> {
    match value {
        Value::String(value) if value.nfc().collect::<String>() != *value => {
            Err(ProjectValidationError::new(
                "non-canonical-unicode",
                "String archive harus memakai normalisasi Unicode NFC.",
            ))
        }
        Value::Array(values) => values.iter().try_for_each(validate_nfc),
        Value::Object(values) => values.iter().try_for_each(|(key, value)| {
            if key.nfc().collect::<String>() != *key {
                return Err(ProjectValidationError::new(
                    "non-canonical-unicode",
                    "Key archive harus memakai normalisasi Unicode NFC.",
                ));
            }
            validate_nfc(value)
        }),
        _ => Ok(()),
    }
}

fn requires_string_number(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name == "id"
        || name.ends_with("_id")
        || name.contains("identifier")
        || name.contains("byte_count")
        || name.contains("timestamp")
}

fn utf16_compare(left: &str, right: &str) -> std::cmp::Ordering {
    left.encode_utf16().cmp(right.encode_utf16())
}

fn validate_archive_path(path: &str) -> Result<(), ProjectValidationError> {
    if path.is_empty()
        || path.starts_with('/')
        || path.starts_with('\\')
        || path.contains('\\')
        || path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(ProjectValidationError::new(
            "unsafe-entry-path",
            "Archive berisi path entry tidak aman.",
        ));
    }
    Ok(())
}

struct CentralDirectoryEntry {
    name: String,
    compressed_size: u64,
    uncompressed_size: u64,
}

fn read_central_directory(
    file: &mut File,
    file_len: u64,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<Vec<CentralDirectoryEntry>, ProjectValidationError> {
    budget.checkpoint()?;
    let tail_len = file_len.min(65_557) as usize;
    file.seek(SeekFrom::End(-(tail_len as i64)))
        .map_err(io_error)?;
    let mut tail = vec![0_u8; tail_len];
    read_exact_with_budget(file, &mut tail, budget)?;
    budget.checkpoint()?;
    let eocd_offset = tail
        .windows(4)
        .rposition(|window| le_u32(window) == EOCD_SIGNATURE)
        .ok_or_else(|| {
            ProjectValidationError::new(
                "malformed-zip",
                "Archive tidak memiliki central directory ZIP.",
            )
        })?;
    let eocd = tail
        .get(eocd_offset..eocd_offset + 22)
        .ok_or_else(|| ProjectValidationError::new("malformed-zip", "Metadata ZIP terpotong."))?;
    let disk_number = le_u16(&eocd[4..6]);
    let central_disk = le_u16(&eocd[6..8]);
    let entry_count = u64::from(le_u16(&eocd[10..12]));
    let central_size = u64::from(le_u32(&eocd[12..16]));
    let central_offset = u64::from(le_u32(&eocd[16..20]));
    if disk_number != 0 || central_disk != 0 || le_u16(&eocd[8..10]) != le_u16(&eocd[10..12]) {
        return Err(ProjectValidationError::new(
            "multi-disk-zip",
            "Archive ZIP multi-disk tidak didukung.",
        ));
    }
    if entry_count > MAX_ENTRY_COUNT {
        return Err(ProjectValidationError::new(
            "too-many-entries",
            "Jumlah entry archive melewati batas keamanan.",
        ));
    }
    if central_offset
        .checked_add(central_size)
        .is_none_or(|end| end > file_len)
    {
        return Err(ProjectValidationError::new(
            "malformed-zip",
            "Central directory ZIP tidak valid.",
        ));
    }
    file.seek(SeekFrom::Start(central_offset))
        .map_err(io_error)?;
    let mut bytes = vec![0_u8; central_size as usize];
    read_exact_with_budget(file, &mut bytes, budget)?;
    parse_central_directory(&bytes, entry_count, budget)
}

fn parse_central_directory(
    bytes: &[u8],
    expected_entries: u64,
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<Vec<CentralDirectoryEntry>, ProjectValidationError> {
    let mut offset = 0_usize;
    let mut entries = Vec::with_capacity(expected_entries as usize);
    while offset < bytes.len() {
        budget.checkpoint()?;
        let fixed = bytes.get(offset..offset + 46).ok_or_else(|| {
            ProjectValidationError::new("malformed-zip", "Entry central directory ZIP terpotong.")
        })?;
        if le_u32(&fixed[..4]) != CENTRAL_DIRECTORY_SIGNATURE {
            return Err(ProjectValidationError::new(
                "malformed-zip",
                "Signature central directory ZIP tidak valid.",
            ));
        }
        let made_by = le_u16(&fixed[4..6]);
        let flags = le_u16(&fixed[8..10]);
        let compression = le_u16(&fixed[10..12]);
        let compressed_size = u64::from(le_u32(&fixed[20..24]));
        let uncompressed_size = u64::from(le_u32(&fixed[24..28]));
        let name_len = usize::from(le_u16(&fixed[28..30]));
        let extra_len = usize::from(le_u16(&fixed[30..32]));
        let comment_len = usize::from(le_u16(&fixed[32..34]));
        let disk_start = le_u16(&fixed[34..36]);
        let external_attributes = le_u32(&fixed[38..42]);
        if flags & 0x0001 != 0 {
            return Err(ProjectValidationError::new(
                "encrypted-entry",
                "Archive terenkripsi tidak didukung.",
            ));
        }
        if flags & 0x0008 != 0 {
            return Err(ProjectValidationError::new(
                "data-descriptor",
                "Archive dengan data descriptor tidak didukung.",
            ));
        }
        if disk_start != 0 {
            return Err(ProjectValidationError::new(
                "multi-disk-zip",
                "Archive ZIP multi-disk tidak didukung.",
            ));
        }
        if compression != 0 && compression != 8 {
            return Err(ProjectValidationError::new(
                "unsupported-compression",
                "Metode kompresi archive tidak didukung.",
            ));
        }
        let name_start = offset + 46;
        let name_end = name_start.checked_add(name_len).ok_or_else(|| {
            ProjectValidationError::new("malformed-zip", "Panjang nama entry ZIP tidak valid.")
        })?;
        let name_bytes = bytes.get(name_start..name_end).ok_or_else(|| {
            ProjectValidationError::new("malformed-zip", "Nama entry ZIP terpotong.")
        })?;
        let name = std::str::from_utf8(name_bytes)
            .map_err(|_| {
                ProjectValidationError::new(
                    "invalid-entry-name",
                    "Nama entry ZIP bukan UTF-8 valid.",
                )
            })?
            .to_string();
        if flags & 0x0800 == 0 && !name.is_ascii() {
            return Err(ProjectValidationError::new(
                "invalid-entry-name",
                "Nama entry non-ASCII harus ditandai UTF-8.",
            ));
        }
        validate_regular_file_metadata((made_by >> 8) as u8, external_attributes)?;
        let next = name_end
            .checked_add(extra_len)
            .and_then(|value| value.checked_add(comment_len))
            .ok_or_else(|| {
                ProjectValidationError::new("malformed-zip", "Panjang metadata ZIP tidak valid.")
            })?;
        if next > bytes.len() {
            return Err(ProjectValidationError::new(
                "malformed-zip",
                "Metadata entry ZIP terpotong.",
            ));
        }
        entries.push(CentralDirectoryEntry {
            name,
            compressed_size,
            uncompressed_size,
        });
        offset = next;
    }
    if entries.len() as u64 != expected_entries {
        return Err(ProjectValidationError::new(
            "malformed-zip",
            "Jumlah entry ZIP tidak konsisten.",
        ));
    }
    Ok(entries)
}

fn read_exact_with_budget(
    reader: &mut impl Read,
    bytes: &mut [u8],
    budget: &mut dyn ArchiveValidationBudget,
) -> Result<(), ProjectValidationError> {
    const CHUNK_BYTES: usize = 64 * 1024;

    for chunk in bytes.chunks_mut(CHUNK_BYTES) {
        budget.checkpoint()?;
        reader.read_exact(chunk).map_err(io_error)?;
    }
    budget.checkpoint()
}

fn validate_regular_file_metadata(host: u8, attributes: u32) -> Result<(), ProjectValidationError> {
    match host {
        0 | 10 => {
            if attributes & 0x10 != 0 {
                return Err(ProjectValidationError::new(
                    "non-regular-entry",
                    "Archive tidak boleh memiliki directory entry.",
                ));
            }
            Ok(())
        }
        3 => {
            let mode = (attributes >> 16) as u16;
            if mode & 0o170000 != 0o100000 || mode & 0o7000 != 0 {
                return Err(ProjectValidationError::new(
                    "non-regular-entry",
                    "Archive memiliki tipe file Unix yang tidak aman.",
                ));
            }
            Ok(())
        }
        _ => Err(ProjectValidationError::new(
            "unknown-zip-host",
            "Metadata host ZIP tidak dapat dinormalisasi.",
        )),
    }
}

fn le_u16(bytes: &[u8]) -> u16 {
    u16::from_le_bytes([bytes[0], bytes[1]])
}

fn le_u32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn io_error(error: std::io::Error) -> ProjectValidationError {
    ProjectValidationError::new(
        "unreadable-archive",
        format!("Tidak dapat membaca archive: {error}"),
    )
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    #[test]
    fn canonical_json_uses_utf16_key_order_and_normalizes_negative_zero() {
        let value = serde_json::json!({ "\u{e000}": -0.0, "😀": true });
        assert_eq!(
            canonicalize_json(&value).expect("canonical JSON"),
            "{\"😀\":true,\"\":0}"
        );
    }

    #[test]
    fn canonical_json_rejects_non_nfc_strings() {
        let value = serde_json::json!({ "label": "e\u{301}" });
        assert_eq!(
            canonicalize_json(&value)
                .expect_err("non NFC must fail")
                .code(),
            "non-canonical-unicode"
        );
    }

    #[test]
    fn canonical_json_rejects_numeric_identifier() {
        let value = serde_json::json!({ "project_id": 9007199254740992_u64 });
        assert_eq!(
            canonicalize_json(&value)
                .expect_err("numeric identifier must fail")
                .code(),
            "unsafe-number"
        );
    }

    #[test]
    fn schema_zero_migrates_to_active_schema_and_requires_resave() {
        let manifest = legacy_manifest(0);
        let migrated = ProjectSchemaRegistry
            .migrate_manifest(manifest)
            .expect("registered migration");

        assert!(migrated.validation.requires_resave);
        assert_eq!(
            migrated.manifest.project_schema_version,
            ACTIVE_PROJECT_SCHEMA_VERSION
        );
    }

    #[test]
    fn future_schema_is_rejected_with_safe_reason() {
        let error = ProjectSchemaRegistry
            .validate_manifest(&legacy_manifest(ACTIVE_PROJECT_SCHEMA_VERSION + 1))
            .expect_err("future schema must fail");

        assert_eq!(error.code(), "unsupported-schema");
    }

    #[test]
    fn archive_rejects_duplicate_entries_and_data_descriptors() {
        let duplicate_path = temporary_path("duplicate");
        write_zip(
            &duplicate_path,
            &["manifest.json", "project.json", "Project.json"],
        );
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&duplicate_path)
                .expect_err("duplicate entries must fail")
                .code(),
            "duplicate-entry"
        );

        let descriptor_path = temporary_path("descriptor");
        write_zip(&descriptor_path, &["manifest.json", "project.json"]);
        mutate_central_directory(&descriptor_path, |entry| {
            let flags = le_u16(&entry[8..10]) | 0x0008;
            entry[8..10].copy_from_slice(&flags.to_le_bytes());
        });
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&descriptor_path)
                .expect_err("data descriptor must fail")
                .code(),
            "data-descriptor"
        );

        let _ = std::fs::remove_file(duplicate_path);
        let _ = std::fs::remove_file(descriptor_path);
    }

    #[test]
    fn archive_rejects_encryption_and_multi_disk_metadata() {
        let encrypted_path = temporary_path("encrypted");
        write_zip(&encrypted_path, &["manifest.json", "project.json"]);
        mutate_central_directory(&encrypted_path, |entry| {
            let flags = le_u16(&entry[8..10]) | 0x0001;
            entry[8..10].copy_from_slice(&flags.to_le_bytes());
        });
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&encrypted_path)
                .expect_err("encrypted entries must fail")
                .code(),
            "encrypted-entry"
        );

        let multi_disk_path = temporary_path("multi-disk");
        write_zip(&multi_disk_path, &["manifest.json", "project.json"]);
        mutate_eocd(&multi_disk_path, |eocd| {
            eocd[4..6].copy_from_slice(&1_u16.to_le_bytes())
        });
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&multi_disk_path)
                .expect_err("multi disk archive must fail")
                .code(),
            "multi-disk-zip"
        );

        let _ = std::fs::remove_file(encrypted_path);
        let _ = std::fs::remove_file(multi_disk_path);
    }

    #[test]
    fn archive_rejects_non_regular_unix_entries_and_limit_metadata() {
        let non_regular_path = temporary_path("non-regular");
        write_zip(&non_regular_path, &["manifest.json", "project.json"]);
        mutate_central_directory(&non_regular_path, |entry| {
            entry[38..42].copy_from_slice(&((0o120777_u32) << 16).to_le_bytes());
        });
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&non_regular_path)
                .expect_err("symlink metadata must fail")
                .code(),
            "non-regular-entry"
        );

        let limited_path = temporary_path("limits");
        write_zip(&limited_path, &["manifest.json", "project.json"]);
        mutate_central_directory(&limited_path, |entry| {
            entry[24..28].copy_from_slice(&(MAX_ENTRY_UNCOMPRESSED_BYTES as u32 + 1).to_le_bytes());
        });
        assert_eq!(
            ProjectSchemaRegistry
                .validate_archive(&limited_path)
                .expect_err("single entry limit must fail")
                .code(),
            "entry-too-large"
        );

        let _ = std::fs::remove_file(non_regular_path);
        let _ = std::fs::remove_file(limited_path);
    }

    #[test]
    fn archive_validation_returns_timeout_when_budget_is_exhausted() {
        struct ExhaustedBudget;

        impl ArchiveValidationBudget for ExhaustedBudget {
            fn checkpoint(&mut self) -> Result<(), ProjectValidationError> {
                Err(ProjectValidationError::new(
                    "validation-timeout",
                    "Validasi archive melewati batas waktu keamanan.",
                ))
            }
        }

        let path = temporary_path("timeout");
        write_zip(&path, &["manifest.json", "project.json"]);
        let error = ProjectSchemaRegistry
            .validate_archive_with_budget(&path, &mut ExhaustedBudget)
            .expect_err("exhausted budget must fail before archive promotion");

        assert_eq!(error.code(), "validation-timeout");
        let _ = std::fs::remove_file(path);
    }

    fn temporary_path(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "mlflow-registry-{name}-{}.mlflow",
            uuid::Uuid::new_v4()
        ))
    }

    fn write_zip(path: &Path, entries: &[&str]) {
        let file = File::create(path).expect("create test zip");
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default().unix_permissions(0o100644);
        for entry in entries {
            writer.start_file(entry, options).expect("start zip entry");
            writer.write_all(b"{}").expect("write zip entry");
        }
        writer.finish().expect("finish test zip");
    }

    fn mutate_central_directory(path: &Path, mutate: impl Fn(&mut [u8])) {
        let mut bytes = std::fs::read(path).expect("read test zip");
        let mut offset = 0_usize;
        while let Some(found) = bytes[offset..]
            .windows(4)
            .position(|window| le_u32(window) == CENTRAL_DIRECTORY_SIGNATURE)
        {
            let entry_offset = offset + found;
            mutate(&mut bytes[entry_offset..entry_offset + 46]);
            offset = entry_offset + 46;
        }
        std::fs::write(path, bytes).expect("write mutated zip");
    }

    fn mutate_eocd(path: &Path, mutate: impl Fn(&mut [u8])) {
        let mut bytes = std::fs::read(path).expect("read test zip");
        let offset = bytes
            .windows(4)
            .rposition(|window| le_u32(window) == EOCD_SIGNATURE)
            .expect("find end of central directory");
        mutate(&mut bytes[offset..offset + 22]);
        std::fs::write(path, bytes).expect("write mutated zip");
    }

    fn legacy_manifest(version: u32) -> ProjectManifest {
        ProjectManifest {
            project_schema_version: version,
            engine_compatibility: crate::models::EngineCompatibility {
                minimum_execution_manifest_version: EXECUTION_MANIFEST_VERSION,
                execution_engine: "jupyter-replay".to_string(),
            },
            dataset: crate::models::ProjectDataset {
                archive_path: "dataset/primary.csv".to_string(),
                sha256: "a".repeat(64),
                source_path_hint: "dataset.csv".to_string(),
            },
            objective: None,
            session: crate::models::ProjectSession {
                training_started: None,
                dataset_name: "dataset.csv".to_string(),
                algorithm: None,
                dataset_access_mode: None,
                session_step_catalog: Vec::new(),
            },
            steps: Vec::new(),
            execution_manifest: serde_json::json!({ "execution_manifest_version": EXECUTION_MANIFEST_VERSION, "steps": [] }),
            artifacts: Vec::new(),
        }
    }
}
