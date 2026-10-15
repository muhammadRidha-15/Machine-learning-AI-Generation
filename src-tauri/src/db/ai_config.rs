// filepath: src/db/ai_config.rs

use serde::{Deserialize, Serialize};
use rusqlite::{params, Result};
use super::connection::Database;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub provider: String,
    pub is_active: bool,
    pub api_key_hint: String,
    pub api_key: Option<String>,
    pub selected_model: String,
}

impl Database {
    pub(crate) fn get_provider_config(&self, provider: &str) -> Result<ProviderConfig> {
        let result = self.conn.query_row(
            "SELECT provider, is_active, COALESCE(api_key_hint, ''), api_key, COALESCE(selected_model, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| {
                Ok(ProviderConfig {
                    provider: r.get(0)?,
                    is_active: r.get::<_, i32>(1)? != 0,
                    api_key_hint: r.get(2)?,
                    api_key: r.get(3)?,
                    selected_model: r.get(4)?,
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
            }),
            Err(e) => Err(e),
        }
    }

    pub(crate) fn save_provider_config(
        &self,
        provider: &str,
        key: Option<&str>,
        selected_model: Option<&str>,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO ai_config (provider, is_active) VALUES (?1, 0)",
            params![provider],
        )?;

        if let Some(api_key) = key {
            let key = api_key.trim();
            if !key.is_empty() {
                let hint = if key.len() >= 4 {
                    key[key.len() - 4..].to_string()
                } else {
                    key.to_string()
                };
                self.conn.execute(
                    "UPDATE ai_config SET api_key = ?1, api_key_hint = ?2, last_used = CURRENT_TIMESTAMP WHERE provider = ?3",
                    params![key, hint, provider],
                )?;
            }
        }

        if let Some(model) = selected_model {
            self.conn.execute(
                "UPDATE ai_config SET selected_model = ?1 WHERE provider = ?2",
                params![model, provider],
            )?;
        }

        Ok(())
    }

    pub(crate) fn get_active_provider(&self) -> Result<String> {
        let result = self.conn.query_row(
            "SELECT provider FROM ai_config WHERE is_active = 1 LIMIT 1",
            [],
            |r| r.get(0),
        );
        match result {
            Ok(p) => Ok(p),
            Err(_) => Ok("9router".to_string()),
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
    pub(crate) fn save_api_key(&self, provider: &str, key: &str) -> Result<()> {
        let hint = if key.len() >= 4 {
            key[key.len() - 4..].to_string()
        } else {
            key.to_string()
        };
        self.conn.execute(
            "UPDATE ai_config SET api_key = ?1, api_key_hint = ?2 WHERE provider = ?3",
            params![key, hint, provider],
        )?;
        Ok(())
    }

    #[allow(dead_code)]
    pub(crate) fn get_api_key(&self, provider: &str) -> Result<Option<String>> {
        let result = self.conn.query_row(
            "SELECT api_key FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get::<_, Option<String>>(0),
        );
        match result {
            Ok(key) => Ok(key),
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
