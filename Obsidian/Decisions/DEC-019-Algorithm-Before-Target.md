# DEC-019 — Algorithm Selection Before Target Column

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M3

---

## Context

**Current Flow:**
```
Upload CSV → Select Target Column → Start Pipeline
```

**Problem:**
- User tidak tahu algoritma apa yang akan digunakan
- AI tidak bisa recommend algoritma yang cocok
- Algoritma implicitly chosen by AI during pipeline generation (not transparent)
- No way untuk user pilih algoritma tertentu (e.g., harus pakai Naive Bayes untuk tugas)

**User Stories:**
1. **As a student**, I want to see AI recommendation untuk algoritma yang cocok dengan dataset saya
2. **As a researcher**, I want to manually choose specific algorithm untuk eksperimen
3. **As a beginner**, I want to understand why certain algorithm recommended untuk dataset saya

---

## Decision

**Add "Plan Mode" step SEBELUM target column selection.**

**New Flow:**
```
Upload CSV → Plan Mode (Algorithm Selection) → Select Target Column → Start Pipeline
```

---

## Rationale

### Why Before Target Column?

**Option A: Algorithm selection AFTER target column** ❌
- Pros: AI bisa analyze target column type (classification/regression)
- Cons: User sudah committed to target → feels like extra step
- Cons: Cannot change algorithm without re-selecting target (bad UX)

**Option B: Algorithm selection BEFORE target column** ✅ **Selected**
- Pros: User makes strategic decision first (what algorithm to use)
- Pros: AI can validate algorithm suitability for dataset characteristics
- Pros: Cleaner flow — plan first, execute later
- Cons: AI cannot consider target column type (mitigated: user selects target during planning if needed)

**Option C: Algorithm selection during pipeline start** ❌
- Pros: Single-step flow
- Cons: Overwhelming UI (too many inputs at once)
- Cons: Hard to validate algorithm choice interactively

### Why Not Auto-Only or Manual-Only?

**Auto-Only (AI always decides):**
- ❌ Removes user control
- ❌ No learning opportunity (user doesn't understand why)
- ❌ Tidak cocok untuk academic use cases (harus pakai algoritma tertentu)

**Manual-Only (User always picks):**
- ❌ Intimidating for beginners
- ❌ No guidance (user bisa salah pilih)
- ❌ Missed opportunity untuk AI to add value

**Both Modes (Auto + Manual):** ✅ **Selected**
- ✅ Flexibility: AI recommendation or manual selection
- ✅ Educational: user sees reasoning for recommendation
- ✅ Control: user can override if needed
- ✅ Validation: AI warns jika user pick unsuitable algorithm

---

## User Flow

### Mode 1: Auto (AI Recommendation)

```
1. Upload CSV
   ↓
2. Plan Mode UI appears
   ↓
3. User selects "Otomatis (AI Rekomendasi)"
   ↓
4. AI analyzes dataset:
   - Feature types (numeric/categorical ratio)
   - Dataset size
   - Feature correlation
   - Missing value patterns
   ↓
5. AI returns recommendation:
   - Algorithm name (e.g., "Random Forest")
   - Reasoning (2-3 sentences bahasa Indonesia)
   - Confidence level (high/medium/low)
   ↓
6. User reviews recommendation
   ↓
7. User clicks "Apply Recommendation"
   ↓
8. Continue to Target Column Selection
```

**Example Recommendation:**
```
💡 Rekomendasi: Random Forest (Confidence: High)

Dataset Anda memiliki 11 fitur dengan mix tipe numerik dan kategorikal. 
Terdapat korelasi tinggi antar fitur (>0.7), sehingga Random Forest lebih 
cocok karena tidak mengasumsikan independensi fitur seperti Naive Bayes.
```

### Mode 2: Manual (User Selection)

```
1. Upload CSV
   ↓
2. Plan Mode UI appears
   ↓
3. User selects "Manual (Pilih Sendiri)"
   ↓
4. Dropdown appears: Naive Bayes / Random Forest
   ↓
5. User selects algorithm (e.g., Naive Bayes)
   ↓
6. User clicks "Lanjutkan"
   ↓
7. AI validates selection:
   - Is algorithm suitable?
   - Severity: critical/warning/info
   ↓
8a. If suitable → Continue to Target Column
8b. If NOT suitable → Show Warning Modal:
    ⚠️ Algoritma Tidak Sesuai
    
    Naive Bayes cocok untuk klasifikasi dengan asumsi 
    independensi fitur. Dataset Anda memiliki korelasi 
    tinggi antar fitur (>0.7).
    
    Rekomendasi: Random Forest
    
    [Ganti ke Random Forest] [Tetap Naive Bayes]
```

---

## Implementation Impact

### Backend Changes

**New Commands:**
```rust
cmd_recommend_algorithm() -> AlgorithmRecommendation
cmd_validate_algorithm(algorithm: String) -> AlgorithmValidation
```

**Updated Command:**
```rust
cmd_plan_pipeline(
    algorithm: String,  // NEW parameter
    target_columns: Vec<String>,
    objective: String,
    user_overrode_warning: bool,  // NEW parameter for tracking
) -> Vec<PlannedStep>
```

**Database:**
```sql
-- sessions table (already has these columns)
algorithm TEXT
algorithm_mode TEXT  -- 'auto' | 'manual' | 'manual_override'
```

### Frontend Changes

**New Components:**
- `PlanModeSelector.tsx` — Radio buttons + dropdown + AI recommendation card
- `AlgorithmWarningModal.tsx` — Warning modal dengan action buttons

**Updated Components:**
- `App.tsx` — Add plan mode step before target selection
- `stores/pipeline.ts` — Add algorithm state + actions

**New Types:**
```typescript
AlgorithmType = 'naive_bayes' | 'random_forest'
PlanMode = 'not_selected' | 'auto' | 'manual'
AlgorithmRecommendation = { algorithm, confidence, reasoning }
AlgorithmValidation = { is_suitable, warning_message, recommended_algorithm, severity }
```

---

## User Behavior Tracking

### Metrics to Track (M4+ with memory system)

```rust
// Track in sessions table
algorithm: String            // Which algorithm was used
algorithm_mode: String       // How it was chosen
user_overrode_warning: bool  // Did user ignore AI warning?

// Future analytics queries:
// - What % of users use Auto vs Manual mode?
// - How often do users override warnings?
// - Which algorithms most popular?
// - Correlation: algorithm choice → pipeline success rate
```

### Use Cases for Tracking Data

**Product Decisions:**
- If 90% users use Auto → strengthen AI recommendation engine
- If 50% users override warnings → improve validation logic (too strict?)
- If Naive Bayes rarely used → maybe remove from UI? (but keep extensible)

**AI Improvement:**
- Track algorithm_mode='manual_override' sessions
- If override leads to failure → validation was correct
- If override leads to success → validation too strict (need tuning)

---

## Educational Value

### User Learning Outcomes

**Auto Mode:**
- User sees AI reasoning → learns what makes algorithm suitable
- Confidence level → user understands AI certainty
- Example: "Korelasi tinggi → Random Forest" teaches feature independence concept

**Manual Mode with Validation:**
- User tries unsuitable algorithm → AI explains why not suitable
- User can proceed anyway → learning by experimentation
- Example: "Naive Bayes assumes feature independence" teaches algorithm assumptions

### Academic Use Cases

**Scenario 1: Student Assignment**
> "Tugas: Bandingkan performa Naive Bayes vs Random Forest"

- Student pilih Manual mode
- Try Naive Bayes first → AI warns but allows override
- Run pipeline → see results
- Try Random Forest → AI recommends → run pipeline
- Compare results → complete assignment

**Scenario 2: Research Experiment**
> "Penelitian: Apakah Naive Bayes cocok untuk dataset dengan high correlation?"

- Researcher pilih Manual mode
- Deliberately choose Naive Bayes → override warning
- Document warning message → add to paper ("Algorithm choice rationale")
- Run experiment → analyze results

---

## Trade-offs

**Benefits:**
- ✅ User control + AI guidance (best of both worlds)
- ✅ Educational (user learns algorithm suitability)
- ✅ Transparency (user knows which algorithm used)
- ✅ Academic-friendly (manual selection for experiments)
- ✅ Tracking (understand user behavior)

**Costs:**
- One extra step di flow (Upload → **Plan Mode** → Target → Pipeline)
- Development effort: 2 new commands + 2 new components + validation logic
- Complexity: mode selection + validation + warning modal

**Verdict:** Benefits justify costs. Extra step provides significant value for transparency & education.

---

## Future Enhancements (M4+)

### 1. Multi-Algorithm Comparison Mode
```
User selects: "Compare Naive Bayes vs Random Forest"
→ Pipeline runs both algorithms
→ Side-by-side results comparison
```

### 2. Hyperparameter Preview
```
After algorithm selection:
→ Show default hyperparameters
→ User can adjust before pipeline start
```

### 3. Historical Performance Data
```
AI recommendation includes:
"Random Forest berhasil 85% untuk dataset serupa (based on 12 past sessions)"
```

### 4. Algorithm Explanation Modal
```
User clicks "?" next to Naive Bayes
→ Modal explains:
   - What is Naive Bayes?
   - When to use?
   - Assumptions
   - Example use cases
```

---

## Related Decisions

- DEC-020: Support both auto and manual modes (this decision)
- DEC-021: Track user override behavior (for AI improvement)
- DEC-022: Use extensible algorithm design (easy to add more)

---

## References

- Naive Bayes: https://scikit-learn.org/stable/modules/naive_bayes.html
- Random Forest: https://scikit-learn.org/stable/modules/ensemble.html#forest
- Algorithm Selection Criteria: https://scikit-learn.org/stable/tutorial/machine_learning_map/
