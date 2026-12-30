# DEC-018 — JSON Parse Error Fix: Dual Strategy

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M2.9

---

## Context

**Critical bug** di production: Pipeline tidak bisa dimulai karena error:
```
JSON parse error: invalid type: map, expected a sequence at line 1 column 0
```

**Root Cause Analysis:**

AI response dari `cmd_plan_pipeline` mengembalikan multiple JSON objects separated by commas:
```json
{ "step_type": "missing_values", ... }, { "step_type": "encoding", ... }
```

Instead of valid JSON array:
```json
[{ "step_type": "missing_values", ... }, { "step_type": "encoding", ... }]
```

**Why This Happens:**
1. AI prompt tidak eksplisit enough tentang array format
2. `extract_json()` di `utils/json.rs` mencari `{` pertama sampai `}` terakhir
3. Result: `{ obj1 }, { obj2 }` → treated as single object (invalid JSON)
4. `serde_json::from_str::<Vec<RawPlannedStep>>()` expects array → error

---

## Decision

**Implement dual-layer fix strategy:**

### Layer 1: Prompt Engineering (Primary Defense)
Make AI prompt explicitly require array format dengan example.

### Layer 2: Parser Safety Net (Fallback Defense)
Add auto-wrap logic di `extract_json()` untuk detect dan fix comma-separated objects.

---

## Rationale

### Why Dual Strategy?

**Single fix approaches considered:**

| Approach | Pros | Cons | Verdict |
|----------|------|------|---------|
| Prompt only | No code change, simple | AI bisa tetap ignore | ❌ Not reliable enough |
| Parser only | Handles all AI variations | Hides prompt quality issues | ❌ Treating symptoms |
| **Dual strategy** | Defense-in-depth, resilient | Slightly more complex | ✅ **Selected** |

**Benefits of Dual Strategy:**
- ✅ Primary fix (prompt) improves AI behavior long-term
- ✅ Fallback fix (parser) handles edge cases AI masih salah
- ✅ Future-proof: works even if AI provider changes
- ✅ Debugging: error messages show which layer caught the issue

---

## Implementation

### Layer 1: Prompt Engineering Fix

**File:** `src-tauri/src/commands/pipeline.rs` (line 145-148)

**Current Prompt:**
```rust
let system_prompt = format!(
    "{}\n\n---\nYou are planning ML pipeline steps. 
    Return ONLY valid JSON array, no explanation, no markdown
    ...",
    skill_content
);
```

**New Prompt:**
```rust
let system_prompt = format!(
    "{}\n\n---\nYou are planning ML pipeline steps. 
    
OUTPUT FORMAT (STRICT):
[
  {{\"step_type\": \"missing_values\", \"step_name\": \"Penanganan Data Kosong\", \"reason\": \"...\"}},
  {{\"step_type\": \"encoding\", \"step_name\": \"...\", \"reason\": \"...\"}}
]

RULES:
- MUST start with [ and end with ]
- MUST be valid JSON array (not comma-separated objects)
- NO markdown code blocks (no ```json)
- NO explanatory text before or after JSON
- Each step: {{\"step_type\": \"...\", \"step_name\": \"...\", \"reason\": \"...\"}}
- Available step_types: missing_values, encoding, scaling, outlier_removal, feature_selection, class_balancing
- step_name dan reason dalam bahasa Indonesia
- Only include steps actually needed based on data profile
    ...",
    skill_content
);
```

**Changes:**
- ✅ Explicit example format dengan `[` dan `]`
- ✅ Rule: "MUST start with [ and end with ]"
- ✅ Emphasize: "valid JSON array" not "comma-separated objects"
- ✅ Clear negative examples (no markdown blocks, no extra text)

---

### Layer 2: Parser Safety Net

**File:** `src-tauri/src/utils/json.rs` (line 30-44)

**Current Logic:**
```rust
pub fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    let trimmed = content.trim();
    
    // Find object boundaries
    let json_str = if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        &trimmed[start..=end]
    } else if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        &trimmed[start..=end]
    } else {
        trimmed
    };
    
    serde_json::from_str(json_str)
        .map_err(|e| format!("JSON parse error: {}. Content: {}", e, json_str))
}
```

**Problem:** Prioritizes object `{...}` over array `[...]`, extracts `{ obj1 }, { obj2 }` sebagai single invalid object.

**New Logic:**
```rust
pub fn extract_json<T: DeserializeOwned>(content: &str) -> Result<T, String> {
    let trimmed = content.trim();
    
    // Prioritize array boundaries first (swap order)
    let json_str = if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        &trimmed[start..=end]
    } else if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        let candidate = &trimmed[start..=end];
        
        // Safety net: detect comma-separated objects pattern
        if candidate.contains("}, {") {
            // Auto-wrap dengan array brackets
            let wrapped = format!("[{}]", candidate);
            return serde_json::from_str(&wrapped)
                .map_err(|e| format!("JSON parse error (auto-wrapped): {}. Original: {}", e, candidate));
        }
        
        candidate
    } else {
        trimmed
    };
    
    serde_json::from_str(json_str)
        .map_err(|e| format!("JSON parse error: {}. Content: {}", e, json_str))
}
```

**Changes:**
- ✅ Prioritize array detection first (swap `[...]` check before `{...}`)
- ✅ Detect pattern `}, {` inside object boundaries
- ✅ Auto-wrap dengan `[` dan `]` jika detected
- ✅ Clear error message: "(auto-wrapped)" untuk debugging

---

## Error Message Improvements

**Before:**
```
JSON parse error: invalid type: map, expected a sequence at line 1 column 0. 
Content: { "step_type": "missing_values", ... }, { "step_type": "encoding", ... }
```

**After (Layer 1 success):**
No error — AI returns proper array format.

**After (Layer 2 triggered):**
```
JSON parse error (auto-wrapped): <actual error if wrapped still fails>. 
Original: { "step_type": "missing_values", ... }, { "step_type": "encoding", ... }
```

This shows developers:
- ✅ Which layer handled the fix
- ✅ Original malformed content
- ✅ Whether auto-wrap worked or failed

---

## Testing Strategy

### Test Case 1: Valid Array (Expected)
**Input:**
```json
[{"step_type": "missing_values", "step_name": "...", "reason": "..."}]
```
**Expected:** ✅ Parsed successfully by Layer 1 (no Layer 2 triggered)

### Test Case 2: Comma-Separated Objects (Bug Case)
**Input:**
```json
{"step_type": "missing_values", ...}, {"step_type": "encoding", ...}
```
**Expected:** ✅ Auto-wrapped by Layer 2 → parsed successfully

### Test Case 3: Array with Markdown Wrapper
**Input:**
```
Here is the plan:
[{"step_type": "missing_values", ...}]
```
**Expected:** ✅ Extracted `[...]` successfully

### Test Case 4: Single Object (Edge Case)
**Input:**
```json
{"step_type": "missing_values", "step_name": "...", "reason": "..."}
```
**Expected:** ✅ Wrapped as `[{...}]` → parsed as single-element array

### Test Case 5: Invalid JSON
**Input:**
```json
{"step_type": "missing_values", broken syntax
```
**Expected:** ❌ Error with clear message showing malformed content

---

## Rollout Plan

### Phase 1: Deploy Prompt Fix
1. Update prompt di `cmd_plan_pipeline`
2. Test dengan 2 real datasets yang sebelumnya error
3. Monitor AI responses for 1-2 sessions

**Success Criteria:** No Layer 2 auto-wrap triggered

### Phase 2: Add Parser Safety Net
1. Update `extract_json()` logic
2. Test all 5 test cases above
3. Deploy to production

**Success Criteria:** All edge cases handled gracefully

### Phase 3: Monitor in Production
1. Log setiap kali Layer 2 triggered (auto-wrap happens)
2. If auto-wrap triggered frequently → iterate on prompt
3. Goal: <5% auto-wrap rate (AI prompt should be effective)

---

## Rollback Strategy

**If Prompt Fix Breaks Other AI Calls:**
- Revert prompt to original
- Keep parser safety net
- Investigate which AI responses need different prompt style

**If Parser Safety Net Breaks Valid JSON:**
- Revert parser to original
- Keep prompt fix only
- Add more specific detection logic (e.g., check if already valid array before wrapping)

---

## Long-term Improvements (M4+)

### 1. AI Response Validation
```rust
// Add explicit validation step
let raw_response = router.route(...).await?;

// Validate before parsing
if !raw_response.starts_with('[') {
    warn!("AI returned non-array format, applying fix...");
}
```

### 2. Response Templates
```rust
// Provide AI with JSON schema
let schema = r#"
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "step_type": {"type": "string"},
      "step_name": {"type": "string"},
      "reason": {"type": "string"}
    },
    "required": ["step_type", "step_name", "reason"]
  }
}
"#;
```

### 3. Memory-Based Learning (M4)
```rust
// Track AI response patterns
// If 9Router consistently returns valid arrays → high confidence
// If Gemini fallback needs auto-wrap often → adjust prompt per provider
```

---

## Trade-offs

**Benefits:**
- ✅ Fixes critical bug blocking pipeline start
- ✅ Defense-in-depth approach (resilient)
- ✅ Clear error messages for debugging
- ✅ Future-proof (works across AI providers)

**Costs:**
- Parser slightly more complex (+10 lines)
- Need to monitor auto-wrap frequency

**Verdict:** Critical bug fix, costs minimal, benefits immediate.

---

## Related Decisions

- DEC-016: Lucide Icons (unrelated, but same milestone)
- DEC-017: Code syntax highlighting (unrelated, but same milestone)

---

## References

- serde_json docs: https://docs.rs/serde_json/
- JSON RFC: https://www.rfc-editor.org/rfc/rfc8259
- Rust error handling: https://doc.rust-lang.org/book/ch09-00-error-handling.html
