// filepath: src/security/encryption.rs

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::prelude::*;
use sha2::{Digest, Sha256};

const APP_SALT: &[u8] = b"mlflow-studio-secret-salt-v1-sqlite-storage";
const ENCRYPTED_PREFIX: &str = "enc:v1:";
const NONCE_LEN: usize = 12;

/// Checks if a string has the encrypted prefix.
#[allow(dead_code)]
pub(crate) fn is_encrypted(val: &str) -> bool {
    val.starts_with(ENCRYPTED_PREFIX)
}

/// Derives a 32-byte AES-256 key from a machine seed and application salt.
fn derive_key_from_seed(seed: &str) -> Key<Aes256Gcm> {
    let mut hasher = Sha256::new();
    hasher.update(seed.as_bytes());
    hasher.update(b":");
    hasher.update(APP_SALT);
    let hash = hasher.finalize();
    *Key::<Aes256Gcm>::from_slice(&hash)
}

/// Identifies the current machine based on OS-level identifiers.
fn get_machine_id() -> String {
    let mut parts = Vec::new();

    #[cfg(windows)]
    {
        if let Ok(val) = std::env::var("COMPUTERNAME") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
        if let Ok(val) = std::env::var("USERNAME") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
        if let Ok(val) = std::env::var("PROCESSOR_IDENTIFIER") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
    }

    #[cfg(not(windows))]
    {
        if let Ok(content) = std::fs::read_to_string("/etc/machine-id") {
            let trimmed = content.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        } else if let Ok(content) = std::fs::read_to_string("/var/lib/dbus/machine-id") {
            let trimmed = content.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
        if let Ok(val) = std::env::var("HOSTNAME") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
        if let Ok(val) = std::env::var("USER") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                parts.push(trimmed.to_string());
            }
        }
    }

    if parts.is_empty() {
        "fallback-device-id-mlflow".to_string()
    } else {
        parts.join("::")
    }
}

/// Derives the active AES-256 key for the current host machine.
fn derive_key() -> Key<Aes256Gcm> {
    derive_key_from_seed(&get_machine_id())
}

/// Encrypts plaintext using AES-256-GCM and a specific key.
fn encrypt_with_key(key: &Key<Aes256Gcm>, plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }

    let cipher = Aes256Gcm::new(key);
    let random_bytes = uuid::Uuid::new_v4();
    let nonce_bytes = &random_bytes.as_bytes()[..NONCE_LEN];
    let nonce = Nonce::from_slice(nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| format!("Encryption error: {}", e))?;

    let mut combined = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    combined.extend_from_slice(nonce_bytes);
    combined.extend_from_slice(&ciphertext);

    let encoded = BASE64_STANDARD.encode(&combined);
    Ok(format!("{}{}", ENCRYPTED_PREFIX, encoded))
}

/// Decrypts a base64 payload using AES-256-GCM and a specific key.
fn decrypt_payload_with_key(key: &Key<Aes256Gcm>, base64_str: &str) -> Result<String, String> {
    let bytes = BASE64_STANDARD
        .decode(base64_str.trim())
        .map_err(|e| format!("Base64 decode failed: {}", e))?;

    // Must at least contain 12 bytes nonce + 16 bytes GCM tag
    if bytes.len() < NONCE_LEN + 16 {
        return Err("Ciphertext too short".to_string());
    }

    let (nonce_bytes, ciphertext) = bytes.split_at(NONCE_LEN);
    let cipher = Aes256Gcm::new(key);
    let nonce = Nonce::from_slice(nonce_bytes);

    let decrypted = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|e| format!("Decryption failed: {}", e))?;

    String::from_utf8(decrypted).map_err(|e| format!("Invalid UTF-8: {}", e))
}

/// Encrypts an API key or secret string using AES-256-GCM with machine-derived key.
/// Returns a base64 encoded ciphertext prefixed with `enc:v1:`.
pub(crate) fn encrypt_secret(plain: &str) -> Result<String, String> {
    let key = derive_key();
    encrypt_with_key(&key, plain)
}

/// Decrypts a secret string.
/// - If prefixed with `enc:v1:`, strips prefix and decrypts with machine key.
/// - If not prefixed, attempts raw decryption; on failure, falls back to returning
///   the string as-is for backward compatibility with legacy plaintext API keys.
pub(crate) fn decrypt_secret(cipher_text: &str) -> Result<String, String> {
    if cipher_text.is_empty() {
        return Ok(String::new());
    }

    let key = derive_key();

    if let Some(payload) = cipher_text.strip_prefix(ENCRYPTED_PREFIX) {
        decrypt_payload_with_key(&key, payload)
    } else {
        // Attempt raw base64 decryption; if it fails, fallback to legacy plaintext
        match decrypt_payload_with_key(&key, cipher_text) {
            Ok(decrypted) => Ok(decrypted),
            Err(_) => Ok(cipher_text.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encrypt_decrypt_roundtrip() {
        let original = "sk-ant-api03-test-secret-key-1234567890abcdef";
        let encrypted = encrypt_secret(original).expect("encryption should succeed");

        assert!(is_encrypted(&encrypted));
        assert_ne!(encrypted, original);

        let decrypted = decrypt_secret(&encrypted).expect("decryption should succeed");
        assert_eq!(decrypted, original);
    }

    #[test]
    fn test_encrypt_empty_string() {
        let encrypted = encrypt_secret("").expect("empty string should encrypt");
        assert_eq!(encrypted, "");

        let decrypted = decrypt_secret("").expect("empty string should decrypt");
        assert_eq!(decrypted, "");
    }

    #[test]
    fn test_encrypt_nonce_randomness() {
        let secret = "sk-proj-same-key-twice";
        let enc1 = encrypt_secret(secret).expect("enc1");
        let enc2 = encrypt_secret(secret).expect("enc2");

        // Different nonces must produce different ciphertexts
        assert_ne!(enc1, enc2);

        // Both decrypt to the same original secret
        assert_eq!(decrypt_secret(&enc1).unwrap(), secret);
        assert_eq!(decrypt_secret(&enc2).unwrap(), secret);
    }

    #[test]
    fn test_decrypt_legacy_plaintext_fallback() {
        // Legacy plaintext keys should be returned as-is without error
        let anthropic_legacy = "sk-ant-api03-legacy-plaintext-key-for-test";
        assert_eq!(
            decrypt_secret(anthropic_legacy).unwrap(),
            anthropic_legacy
        );

        let gemini_legacy = "AIzaSyD-1234567890-test-gemini-key";
        assert_eq!(
            decrypt_secret(gemini_legacy).unwrap(),
            gemini_legacy
        );

        let router9_legacy = "9r-custom-token-plain";
        assert_eq!(
            decrypt_secret(router9_legacy).unwrap(),
            router9_legacy
        );
    }

    #[test]
    fn test_decrypt_corrupted_payload_fails() {
        // When prefixed with enc:v1:, corruption must return an error (not silently return garbage)
        let corrupted = "enc:v1:AAAA-corrupted-base64-payload";
        assert!(decrypt_secret(corrupted).is_err());
    }

    #[test]
    fn test_cross_machine_decryption_fails() {
        let key_machine_a = derive_key_from_seed("machine-alpha::user1");
        let key_machine_b = derive_key_from_seed("machine-beta::user2");

        let secret = "sk-secret-from-machine-a";
        let encrypted_a = encrypt_with_key(&key_machine_a, secret).expect("enc machine a");

        let payload = encrypted_a.strip_prefix(ENCRYPTED_PREFIX).unwrap();
        // Trying to decrypt with Machine B's key must fail authentication
        let result = decrypt_payload_with_key(&key_machine_b, payload);
        assert!(result.is_err());
    }

    #[test]
    fn test_is_encrypted_helper() {
        assert!(is_encrypted("enc:v1:abc123xyz"));
        assert!(!is_encrypted("sk-ant-123"));
        assert!(!is_encrypted("AIzaSy123"));
    }
}
