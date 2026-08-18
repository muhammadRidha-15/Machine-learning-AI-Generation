// filepath: src/db/ai_config.rs

use rusqlite::{params, Result};
use super::connection::Database;

impl Database {
    pub fn set_api_key_hint(&self, provider: &str, hint: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET api_key_hint = ?1 WHERE provider = ?2",
            params![hint, provider],
        )?;
        Ok(())
    }

    pub fn save_api_key(&self, provider: &str, key: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET api_key = ?1 WHERE provider = ?2",
            params![key, provider],
        )?;
        Ok(())
    }

    pub fn get_api_key(&self, provider: &str) -> Result<Option<String>> {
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

    pub fn get_api_key_hint(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(api_key_hint, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }

    pub fn set_active_provider(&self, provider: &str) -> Result<()> {
        self.conn.execute("UPDATE ai_config SET is_active = 0", [])?;
        self.conn.execute(
            "UPDATE ai_config SET is_active = 1 WHERE provider = ?1",
            params![provider],
        )?;
        Ok(())
    }

    pub fn save_selected_model(&self, provider: &str, model: &str) -> Result<()> {
        self.conn.execute(
            "UPDATE ai_config SET selected_model = ?1 WHERE provider = ?2",
            params![model, provider],
        )?;
        Ok(())
    }

    pub fn get_selected_model(&self, provider: &str) -> Result<String> {
        self.conn.query_row(
            "SELECT COALESCE(selected_model, '') FROM ai_config WHERE provider = ?1",
            params![provider],
            |r| r.get(0),
        )
    }
}
