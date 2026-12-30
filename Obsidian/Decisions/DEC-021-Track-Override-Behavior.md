# DEC-021 — Track User Override Behavior

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M3
**Related:** DEC-019, DEC-020

---

## Context

When user manually selects algorithm dan AI validation mengembalikan warning "tidak sesuai", user punya 2 pilihan:
1. **Ganti ke recommended algorithm** (ikut saran AI)
2. **Tetap dengan pilihan sendiri** (override warning)

**Question:** Should we track override behavior? If yes, how?

---

## Decision

**Track user override behavior dengan flag `user_overrode_warning` dan `algorithm_mode` differentiation.**

**Database Schema:**
```sql
-- sessions table
algorithm TEXT                -- e.g., 'naive_bayes', 'random_forest'
algorithm_mode TEXT           -- 'auto' | 'manual' | 'manual_override'
```

**Algorithm Mode Values:**
- `'auto'` — User used AI recommendation (Auto mode)
- `'manual'` — User picked manually, validation passed (no warning)
- `'manual_override'` — User picked manually, got warning, chose to override

---

## Rationale

### Why Track Override Behavior?

**Product Benefits:**
1. **Improve AI validation logic**
   - If override → success: validation too strict (false positive)
   - If override → failure: validation correct (true positive)
   - Adjust threshold accordingly

2. **Understand user behavior**
   - High override rate → users disagree with AI (need better validation)
   - Low override rate → validation works well (users trust it)

3. **Feature prioritization**
   - If 80% users override → maybe remove validation? (adds friction)
   - If 5% users override → validation useful (catches real issues)

4. **Academic insights**
   - Research question: "Do users perform better when following AI advice?"
   - Compare: pipeline success rate (auto vs manual vs override)

### Alternative Approaches Considered

**Option A: Don't track (ignore overrides)** ❌
```sql
algorithm TEXT
algorithm_mode TEXT  -- only 'auto' | 'manual' (no differentiation)
```
**Problem:** Cannot distinguish "manual + no warning" vs "manual + override warning"

**Option B: Track with boolean flag only** ❌
```sql
algorithm TEXT
user_overrode_warning BOOLEAN
```
**Problem:** Cannot distinguish auto vs manual mode

**Option C: Track with differentiated algorithm_mode** ✅ **Selected**
```sql
algorithm TEXT
algorithm_mode TEXT  -- 'auto' | 'manual' | 'manual_override'
```
**Benefits:** 
- ✅ Single field captures full context
- ✅ Easy to query ("show all override sessions")
- ✅ Future-proof (can add more modes like 'hybrid')

---

## Implementation

### Backend: Rust

```rust
// src-tauri/src/commands/pipeline.rs

#[tauri::command]
pub async fn cmd_plan_pipeline(
    algorithm: String,
    target_columns: Vec<String>,
    objective: String,
    user_overrode_warning: bool,  // NEW parameter from frontend
    state: State<'_, AppState>,
) -> Result<Vec<PlannedStep>, String> {
    // ... generate steps ...
    
    // Determine algorithm_mode based on context
    let algorithm_mode = if user_overrode_warning {
        "manual_override"
    } else {
        // Check if this was auto recommendation or manual selection
        // (passed from frontend store context)
        state.current_plan_mode.lock().unwrap().as_str()
    };
    
    // Save to database
    db.update_session_algorithm(&session.id, &algorithm, algorithm_mode)?;
    
    Ok(planned_steps)
}
```

### Frontend: TypeScript

```typescript
// src/stores/pipeline.ts

interface PipelineStore {
  // ... existing state ...
  planMode: 'auto' | 'manual'
  userOverrodeWarning: boolean
  
  overrideWarning: () => void
}

export const usePipelineStore = create<PipelineStore>((set, get) => ({
  // ... existing state ...
  planMode: 'auto',
  userOverrodeWarning: false,
  
  overrideWarning: () => {
    set({ userOverrodeWarning: true })
  },
  
  planPipeline: async (targetColumns, objective) => {
    const { selectedAlgorithm, userOverrodeWarning, planMode } = get()
    
    // Call backend with override flag
    const steps = await invoke<PlannedStep[]>('cmd_plan_pipeline', {
      algorithm: selectedAlgorithm,
      targetColumns,
      objective,
      userOverrodeWarning,
      planMode,  // 'auto' or 'manual'
    })
    
    set({ plannedSteps: steps })
  },
}))
```

### UI: Warning Modal

```tsx
// AlgorithmWarningModal.tsx

function AlgorithmWarningModal({ validation, onContinue, onChangeAlgorithm }) {
  const { overrideWarning } = usePipelineStore()
  
  const handleContinueAnyway = () => {
    overrideWarning()  // Set flag
    onContinue()       // Close modal, proceed
  }
  
  return (
    <Modal>
      <h3>⚠️ Algoritma Tidak Sesuai</h3>
      <p>{validation.warning_message}</p>
      
      <button onClick={onChangeAlgorithm}>
        Ganti ke {validation.recommended_algorithm}
      </button>
      
      <button onClick={handleContinueAnyway}>
        Tetap {selectedAlgorithm}
      </button>
    </Modal>
  )
}
```

---

## Data Analysis Queries

### Query 1: Override Rate

```sql
-- How often do users override warnings?
SELECT 
  COUNT(*) FILTER (WHERE algorithm_mode = 'manual_override') AS override_count,
  COUNT(*) FILTER (WHERE algorithm_mode = 'manual') AS manual_no_warning,
  COUNT(*) FILTER (WHERE algorithm_mode = 'auto') AS auto_count,
  COUNT(*) AS total
FROM sessions
WHERE created_at > '2026-08-01';

-- Example result:
-- override_count: 12
-- manual_no_warning: 45
-- auto_count: 143
-- total: 200
-- Override rate: 12 / (12+45) = 21% (of manual selections)
```

### Query 2: Override Success Rate

```sql
-- Do overrides lead to success or failure?
SELECT 
  algorithm_mode,
  AVG(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS success_rate
FROM sessions
GROUP BY algorithm_mode;

-- Example result:
-- auto: 0.85 (85% success)
-- manual: 0.78 (78% success)
-- manual_override: 0.62 (62% success)
-- Interpretation: Overrides have lower success rate → validation is correct
```

### Query 3: Algorithm Choice Distribution

```sql
-- What algorithms are chosen, and how?
SELECT 
  algorithm,
  algorithm_mode,
  COUNT(*) AS count
FROM sessions
GROUP BY algorithm, algorithm_mode
ORDER BY count DESC;

-- Example result:
-- random_forest, auto: 120
-- random_forest, manual: 35
-- naive_bayes, manual_override: 10
-- naive_bayes, manual: 8
```

---

## User Privacy Considerations

### What We Track

**Session-level only:**
- Algorithm chosen
- How it was chosen (mode)
- Whether warning was overridden
- Final pipeline status (success/failure)

**We do NOT track:**
- User identity (no personal data)
- Dataset content
- User's reasoning for override (no comment field)

### Data Retention

```sql
-- sessions table retention policy
-- Keep data for max 1 year for analytics
-- After 1 year: anonymize or delete old sessions

DELETE FROM sessions 
WHERE created_at < DATE('now', '-1 year');
```

### User Control (Future M6)

```tsx
// Settings modal option
<Checkbox>
  Allow anonymous usage data collection for AI improvement
</Checkbox>

// If unchecked: set algorithm_mode = NULL (opt-out)
```

---

## AI Improvement Workflow (M4+)

### Step 1: Collect Override Cases

```sql
-- Get all override cases from last month
SELECT 
  id AS session_id,
  algorithm,
  dataset_name,
  status,
  final_accuracy
FROM sessions
WHERE algorithm_mode = 'manual_override'
  AND created_at > DATE('now', '-1 month');
```

### Step 2: Analyze Patterns

**Case A: Override → Success (False Positive)**
```
Session: ABC123
Algorithm: naive_bayes
Dataset: 80% categorical features, low correlation
Status: completed
Accuracy: 0.89

AI said: "⚠️ Warning: Random Forest recommended"
User overrode → succeeded with Naive Bayes

→ Conclusion: Validation too strict for high categorical ratio
→ Action: Adjust validation rule (allow Naive Bayes for >70% categorical)
```

**Case B: Override → Failure (True Positive)**
```
Session: DEF456
Algorithm: naive_bayes
Dataset: High feature correlation (>0.8)
Status: failed
Error: "Low accuracy, model converged poorly"

AI said: "⚠️ Warning: Random Forest recommended"
User overrode → failed with Naive Bayes

→ Conclusion: Validation correct
→ Action: Keep validation rule (high correlation → prefer Random Forest)
```

### Step 3: Update Validation Logic

```rust
// ai-reference/algorithm_selection.md

// Before:
// High correlation (>0.7) → Random Forest (warning for Naive Bayes)

// After (based on override analysis):
// High correlation (>0.8) → Random Forest (critical for Naive Bayes)
// Moderate correlation (0.5-0.8) → Random Forest recommended (warning for Naive Bayes)
// Low correlation (<0.5) → Both OK
```

---

## User Communication

### Warning Modal Copy

**Good (Clear Consequences):**
```
⚠️ Algoritma Tidak Sesuai

Naive Bayes cocok untuk klasifikasi dengan asumsi independensi fitur.

Dataset Anda memiliki korelasi tinggi antar fitur (>0.7), sehingga 
performa model mungkin tidak optimal.

Rekomendasi: Random Forest

[Ganti ke Random Forest]  [Tetap Naive Bayes]
```

**Bad (Too Vague):**
```
⚠️ Warning

This algorithm might not work well.

[Change]  [Continue]
```

### Post-Override Message (Optional)

```tsx
// After user clicks "Tetap Naive Bayes"
<InfoBanner>
  ℹ️ Melanjutkan dengan Naive Bayes. Jika hasilnya tidak memuaskan, 
  coba regenerate pipeline dengan Random Forest.
</InfoBanner>
```

---

## Ethical Considerations

### Nudging vs Control

**Balance:**
- AI provides guidance (recommendation + warning)
- User has final say (can override)
- System respects user's choice (doesn't block)

**Avoid:**
- Dark patterns ("Are you sure? Are you REALLY sure?")
- Aggressive nudging (multiple confirmation dialogs)
- Hiding manual mode option

**Principle:** Informed choice, not forced compliance.

### Learning Opportunity

Override is not "wrong choice" — it's learning opportunity:
- User experiments with unsuitable algorithm
- Sees results (success or failure)
- Learns from experience
- AI warning provides reference point

Academic context: student SHOULD try both algorithms to compare.

---

## Trade-offs

**Benefits:**
- ✅ Data-driven AI improvement
- ✅ Product insights (feature effectiveness)
- ✅ Research opportunities (user behavior studies)
- ✅ Minimal implementation cost (just one field)

**Costs:**
- Database field added (negligible)
- Need to handle privacy considerations
- Potential for analysis paralysis (too much data)

**Verdict:** Low cost, high value. Essential for continuous improvement.

---

## Success Metrics

**6 months after launch:**
- [ ] Override rate < 20% (validation is good enough)
- [ ] Override success rate within 10% of auto success rate (validation not too strict)
- [ ] At least 3 validation rule improvements based on override analysis

---

## Related Decisions

- DEC-019: Algorithm selection before target column
- DEC-020: Support both auto and manual modes
- DEC-022: Extensible algorithm design

---

## References

- Privacy-Preserving Analytics: https://developers.google.com/analytics/devguides/collection/protocol/policy
- Ethical AI Design: https://pair.withgoogle.com/guidebook/
- User Control in AI Systems: https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/
