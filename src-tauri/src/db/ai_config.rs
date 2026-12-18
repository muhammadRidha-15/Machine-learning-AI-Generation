// filepath: src/db/ai_config.rs

use serde::{Deserialize, Serialize};
use rusqlite::{params, Result};
use super::connection::Database;
use crate::ai::openai::{normalize_base_url, DEEPSEEK_BASE_URL};
use crate::ai::providers::is_supported_provider;

const NINE_ROUTER_DEFAULT_BASE_URL: &str = "http://localhost:20128/v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub provider: String,
    pub is_active: bool,
    pub api_key_hint: String,
    pub api_key: Option<String>,
    pub selected_model: String,
    pub base_url: Option<String>,
}

impl Database {
    pub(crate) fn get_provider_config(&self, provider: &str) -> Result<ProviderConfig> {
        let result = self.conn.query_row(
            "SELECT provider, is_active, COALESCE(api_key_hint, ''), api_key, COALESCE(selected_model, ''), base_url FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| {
                let raw_key: Option<String> = r.get(3)?;
                let api_key = match raw_key {
                    Some(k) if !k.trim().is_empty() => {
                        crate::security::encryption::decrypt_secret(&k).ok()
                    }
                    _ => None,
                };
                Ok(ProviderConfig {
                    provider: r.get(0)?,
                    is_active: r.get::<_, i32>(1)? != 0,
                    api_key_hint: r.get(2)?,
                    api_key,
                    selected_model: r.get(4)?,
                    base_url: r.get(5)?,
                })
            },
        );

        match result {
            Ok(config) => Ok(config),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(ProviderConfig {
                provider: provider.to_string(),
                is_active: false,
                api_key_hint: String::new(),
                api_key: None,
                selected_model: String::new(),
                base_url: None,
            }),
            Err(e) => Err(e),
        }
    }

    #[allow(dead_code)]
    pub fn get_all_configs(&self) -> Result<Vec<ProviderConfig>> {
        let mut stmt = self.conn.prepare(
            "SELECT provider, is_active, COALESCE(api_key_hint, ''), api_key, COALESCE(selected_model, ''), base_url FROM ai_config",
        )?;
        let rows = stmt.query_map([], |r| {
            let raw_key: Option<String> = r.get(3)?;
            let api_key = match raw_key {
                Some(k) if !k.trim().is_empty() => {
                    crate::security::encryption::decrypt_secret(&k).ok()
                }
                _ => None,
            };
            Ok(ProviderConfig {
                provider: r.get(0)?,
                is_active: r.get::<_, i32>(1)? != 0,
                api_key_hint: r.get(2)?,
                api_key,
                selected_model: r.get(4)?,
                base_url: r.get(5)?,
            })
        })?;

        let mut configs = Vec::new();
        for config in rows {
            configs.push(config?);
        }
        Ok(configs)
    }

    pub fn save_provider_config(
        &self,
        provider: &str,
        key: Option<&str>,
        selected_model: Option<&str>,
        base_url: Option<&str>,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES (?1, 0)",
            params![provider],
        )?;

        if let Some(api_key) = key {
            let key = api_key.trim();
            if key.is_empty() {
                self.conn.execute(
                    "UPDATE ai_config SET api_key = NULL, api_key_hint = NULL WHERE provider = ?1",
                    params![provider],
                )?;
            } else {
                let hint = if key.len() >= 4 {
                    key[key.len() - 4..].to_string()
                } else {
                    key.to_string()
                };
                let encrypted_key = crate::security::encryption::encrypt_secret(key)
                    .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(std::io::Error::new(std::io::ErrorKind::Other, e))))?;
                self.conn.execute(
                    "UPDATE ai_config SET api_key = ?1, api_key_hint = ?2, last_used = CURRENT_TIMESTAMP WHERE provider = ?3",
                    params![encrypted_key, hint, provider],
                )?;
            }
        }

        if let Some(model) = selected_model {
            self.conn.execute(
                "UPDATE ai_config SET selected_model = ?1 WHERE provider = ?2",
                params![model, provider],
            )?;
        }

        if let Some(url) = base_url {
            let url = url.trim();
            let normalized_url = match provider {
                "9router" => Some(normalize_base_url(Some(url), NINE_ROUTER_DEFAULT_BASE_URL)),
                "deepseek" => Some(normalize_base_url(Some(url), DEEPSEEK_BASE_URL)),
                _ if url.is_empty() => None,
                _ => Some(url.trim_end_matches('/').to_string()),
            };
            self.conn.execute(
                "UPDATE ai_config SET base_url = ?1 WHERE provider = ?2",
                params![normalized_url, provider],
            )?;
        }

        Ok(())
    }

    fn active_provider_row(&self) -> Result<Option<String>> {
        match self.conn.query_row(
            "SELECT provider FROM ai_config WHERE is_active = 1 LIMIT 1",
            [],
            |r| r.get(0),
        ) {
            Ok(provider) => Ok(Some(provider)),
            Err(_) => Ok(None),
        }
    }

    pub(crate) fn get_active_provider(&self) -> Result<String> {
        Ok(self
            .active_provider_row()?
            .filter(|provider| is_supported_provider(provider))
            .unwrap_or_else(|| "9router".to_string()))
    }

    /// Reset an unsupported persisted active provider to 9router.
    pub(crate) fn normalize_active_provider(&self) -> Result<String> {
        match self.active_provider_row()? {
            Some(provider) if is_supported_provider(&provider) => Ok(provider),
            _ => {
                self.set_active_provider("9router")?;
                Ok("9router".to_string())
            }
        }
    }

    pub(crate) fn set_active_provider(&self, provider: &str) -> Result<()> {
        self.conn.execute("UPDATE ai_config SET is_active = 0", [])?;
        self.conn.execute(
            "INSERT INTO ai_config (provider, is_active) VALUES (?1, 1) ON CONFLICT(provider) DO UPDATE SET is_active = 1",
            params![provider],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub(crate) fn set_api_key_hint(&self, provider: &str, hint: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET api_key_hint = ?1 WHERE provider = ?2",
            params![hint, provider],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn save_api_key(&self, provider: &str, key: &str) -> Result<()> {
        let key = key.trim();
        let hint = if key.len() >= 4 {
            key[key.len() - 4..].to_string()
        } else {
            key.to_string()
        };
        let encrypted_key = crate::security::encryption::encrypt_secret(key)
            .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(std::io::Error::new(std::io::ErrorKind::Other, e))))?;
        self.conn.execute(
            "UPDATE ai_config SET api_key = ?1, api_key_hint = ?2 WHERE provider = ?3",
            params![encrypted_key, hint, provider],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub fn update_api_key(&self, provider: &str, key: &str) -> Result<()> {
        self.save_api_key(provider, key)
    }

    #[allow(dead_code)]
    pub fn get_api_key(&self, provider: &str) -> Result<Option<String>> {
        let result = self.conn.query_row(
            "SELECT api_key FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get::<_, Option<String>>(0),
        );
        match result {
            Ok(Some(raw_key)) => {
                if raw_key.trim().is_empty() {
                    Ok(None)
                } else {
                    Ok(crate::security::encryption::decrypt_secret(&raw_key).ok())
                }
            }
            Ok(None) => Ok(None),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub(crate) fn get_api_key_hint(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(api_key_hint, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }

    pub(crate) fn save_selected_model(&self, provider: &str, model: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET selected_model = ?1 WHERE provider = ?2",
            params![model, provider],
        )?;
        Ok(())
    }

    pub(crate) fn get_selected_model(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(selected_model, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn test_save_and_get_provider_config_encrypted() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        let secret_key = "sk-proj-super-secret-key-12345";

        db.save_provider_config("openai", Some(secret_key), Some("gpt-4o"), None)
            .expect("save config");

        // Raw SQL check: SQLite must NOT store plaintext
        let raw_db_key: String = db
            .conn
            .query_row(
                "SELECT api_key FROM ai_config WHERE provider = 'openai'",
                [],
                |r| r.get(0),
            )
            .expect("query raw api_key");

        assert_ne!(raw_db_key, secret_key);
        assert!(crate::security::encryption::is_encrypted(&raw_db_key));

        // Transparent decryption in get_provider_config
        let config = db.get_provider_config("openai").expect("get config");
        assert_eq!(config.api_key.as_deref(), Some(secret_key));
        assert_eq!(config.api_key_hint, "2345");
        assert_eq!(config.selected_model, "gpt-4o");
        assert_eq!(config.base_url, None);

        // Transparent decryption in get_api_key
        let api_key = db.get_api_key("openai").expect("get api key");
        assert_eq!(api_key.as_deref(), Some(secret_key));
    }

    #[test]
    fn clearing_provider_removes_key_hint_and_url_but_none_preserves_them() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        db.save_provider_config("openai", Some("secret-key"), None, Some("https://example.com"))
            .expect("save");
        db.save_provider_config("openai", None, None, None).expect("preserve");
        assert_eq!(db.get_provider_config("openai").expect("config").api_key.as_deref(), Some("secret-key"));
        db.save_provider_config("openai", Some(""), None, Some("")).expect("clear");
        let raw: (Option<String>, Option<String>, Option<String>) = db.conn.query_row(
            "SELECT api_key, api_key_hint, base_url FROM ai_config WHERE provider = 'openai'",
            [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        ).expect("query");
        assert_eq!(raw, (None, None, None));
    }

    #[test]
    fn test_save_and_get_provider_base_url() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        let url = "https://gateway.example/v1";

        db.save_provider_config("9router", None, None, Some(url))
            .expect("save config");

        let config = db.get_provider_config("9router").expect("get config");
        assert_eq!(config.base_url.as_deref(), Some(url));

        let all = db.get_all_configs().expect("get all configs");
        let config = all.iter().find(|config| config.provider == "9router").unwrap();
        assert_eq!(config.base_url.as_deref(), Some(url));
        db.save_provider_config("9router", None, None, Some("")).expect("reset URL");
        assert_eq!(db.get_provider_config("9router").expect("config").base_url.as_deref(), Some("http://localhost:20128/v1"));
    }

    #[test]
    fn test_legacy_plaintext_backward_compatibility() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        let legacy_key = "sk-ant-api03-legacy-plaintext-key";

        // Simulate existing legacy row with plaintext API key
        db.conn
            .execute(
                "UPDATE ai_config SET api_key = ?1, api_key_hint = 'ykey' WHERE provider = 'deepseek'",
                params![legacy_key],
            )
            .expect("update legacy key");

        // Raw SQL check: verifies it is indeed plaintext in DB
        let raw_db_key: String = db
            .conn
            .query_row(
                "SELECT api_key FROM ai_config WHERE provider = 'deepseek'",
                [],
                |r| r.get(0),
            )
            .expect("query raw api_key");
        assert_eq!(raw_db_key, legacy_key);

        // Reading legacy plaintext key must succeed without error
        let config = db.get_provider_config("deepseek").expect("get config");
        assert_eq!(config.api_key.as_deref(), Some(legacy_key));

        // get_all_configs also returns legacy plaintext decrypted
        let all = db.get_all_configs().expect("get all configs");
        let deepseek_conf = all.iter().find(|c| c.provider == "deepseek").expect("deepseek exists");
        assert_eq!(deepseek_conf.api_key.as_deref(), Some(legacy_key));

        // Now simulate next save: should migrate to encrypted
        db.save_provider_config("deepseek", Some(legacy_key), Some("deepseek-chat"), None)
            .expect("save config migration");

        let migrated_raw: String = db
            .conn
            .query_row(
                "SELECT api_key FROM ai_config WHERE provider = 'deepseek'",
                [],
                |r| r.get(0),
            )
            .expect("query migrated raw api_key");
        assert_ne!(migrated_raw, legacy_key);
        assert!(crate::security::encryption::is_encrypted(&migrated_raw));

        // And reading still yields original key
        let post_migration = db.get_provider_config("deepseek").expect("get config post migration");
        assert_eq!(post_migration.api_key.as_deref(), Some(legacy_key));
    }

    #[test]
    fn test_update_api_key_and_get_all_configs() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        let key = "sk-deepseek-test-secret-9999";

        db.update_api_key("deepseek", key).expect("update api key");

        let raw: String = db
            .conn
            .query_row(
                "SELECT api_key FROM ai_config WHERE provider = 'deepseek'",
                [],
                |r| r.get(0),
            )
            .expect("query raw api_key");
        assert!(crate::security::encryption::is_encrypted(&raw));

        let configs = db.get_all_configs().expect("get all configs");
        let deepseek = configs.iter().find(|c| c.provider == "deepseek").expect("deepseek found");
        assert_eq!(deepseek.api_key.as_deref(), Some(key));
        assert_eq!(deepseek.api_key_hint, "9999");
    }

    #[test]
    fn deepseek_and_openai_base_url_defaults_on_empty_reset() {
        let db = Database::open(Path::new(":memory:")).expect("db open");

        db.save_provider_config("deepseek", None, None, Some("https://custom.example/v1/"))
            .expect("save custom");
        assert_eq!(
            db.get_provider_config("deepseek").expect("config").base_url.as_deref(),
            Some("https://custom.example/v1")
        );
        db.save_provider_config("deepseek", None, None, Some(""))
            .expect("reset");
        assert_eq!(
            db.get_provider_config("deepseek").expect("config").base_url.as_deref(),
            Some(DEEPSEEK_BASE_URL)
        );

        db.save_provider_config("openai", None, None, Some(""))
            .expect("reset openai");
        assert_eq!(db.get_provider_config("openai").expect("config").base_url, None);
        db.save_provider_config("openai", None, None, Some("https://proxy.example/v1/"))
            .expect("save openai");
        assert_eq!(
            db.get_provider_config("openai").expect("config").base_url.as_deref(),
            Some("https://proxy.example/v1")
        );
    }

    #[test]
    fn unsupported_active_provider_is_clamped_and_reset_to_9router() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        db.conn
            .execute("UPDATE ai_config SET is_active = 0", [])
            .expect("deactivate");
        db.conn
            .execute(
                "INSERT INTO ai_config (provider, is_active) VALUES ('legacy', 1)",
                [],
            )
            .expect("insert legacy active");

        assert_eq!(db.get_active_provider().expect("active"), "9router");

        assert_eq!(db.normalize_active_provider().expect("normalize"), "9router");
        let active: String = db
            .conn
            .query_row(
                "SELECT provider FROM ai_config WHERE is_active = 1 LIMIT 1",
                [],
                |r| r.get(0),
            )
            .expect("query active");
        assert_eq!(active, "9router");
    }

    #[test]
    fn fresh_database_seeds_only_supported_providers() {
        let db = Database::open(Path::new(":memory:")).expect("db open");
        let providers = db
            .get_all_configs()
            .expect("configs")
            .into_iter()
            .map(|config| config.provider)
            .collect::<Vec<_>>();
        assert!(providers.contains(&"9router".to_string()));
        assert!(providers.contains(&"deepseek".to_string()));
        assert!(providers.contains(&"openai".to_string()));
        assert!(!providers.contains(&"legacy".to_string()));
    }
}

