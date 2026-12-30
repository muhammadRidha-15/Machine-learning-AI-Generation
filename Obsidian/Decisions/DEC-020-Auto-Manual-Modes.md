# DEC-020 — Support Both Auto and Manual Algorithm Modes

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M3
**Related:** DEC-019

---

## Context

After deciding to add algorithm selection step (DEC-019), need to decide: should it be AI-only, manual-only, or both?

**Target Users:**
1. **Beginners** — don't know which algorithm to choose
2. **Students** — need to use specific algorithm for assignments
3. **Researchers** — want to experiment with different algorithms

---

## Decision

**Support BOTH auto (AI recommendation) and manual (user selection) modes.**

User chooses mode via radio buttons:
- ○ Otomatis (AI Rekomendasi)
- ○ Manual (Pilih Sendiri)

---

## Rationale

### User Needs Analysis

| User Type | Need | Best Mode |
|-----------|------|-----------|
| Beginner | Guidance, don't know algorithms | Auto |
| Student (assignment) | Must use specific algorithm | Manual |
| Student (learning) | Learn algorithm suitability | Auto (see reasoning) |
| Researcher | Experiment with variations | Manual |
| Power user | Fast workflow | Auto (trust AI) |

**Conclusion:** No single mode fits all users → need both.

### Mode Comparison

#### Auto Mode (AI Recommendation)

**How it works:**
1. User clicks "Otomatis (AI Rekomendasi)"
2. AI analyzes dataset characteristics
3. AI returns: algorithm + reasoning + confidence
4. User reviews recommendation
5. User clicks "Apply Recommendation" to proceed

**Pros:**
- ✅ Perfect for beginners
- ✅ Educational (shows reasoning)
- ✅ Fast (AI does analysis work)
- ✅ Data-driven (based on dataset characteristics)

**Cons:**
- ❌ Less control for advanced users
- ❌ Requires user to trust AI judgment

**Use Cases:**
- First-time user exploring dataset
- Production use (need reliable recommendation)
- Learning mode (understand why algorithm chosen)

#### Manual Mode (User Selection)

**How it works:**
1. User clicks "Manual (Pilih Sendiri)"
2. Dropdown appears with algorithm choices
3. User selects algorithm
4. User clicks "Lanjutkan"
5. AI validates choice (may show warning if unsuitable)

**Pros:**
- ✅ Full control for user
- ✅ Academic use cases (required algorithm)
- ✅ Experimentation-friendly
- ✅ Learning by trial-and-error

**Cons:**
- ❌ Intimidating for beginners
- ❌ User may pick wrong algorithm (mitigated by validation)

**Use Cases:**
- Assignment: "Compare Naive Bayes vs Random Forest"
- Research experiment with specific algorithm
- User has domain knowledge (knows best algorithm)

---

## Implementation Details

### UI Component: Mode Selector

```tsx
// PlanModeSelector.tsx
<div>
  <label>
    <input type="radio" name="mode" value="auto" />
    Otomatis (AI Rekomendasi)
    <small>AI akan menganalisis dataset dan merekomendasikan algoritma terbaik</small>
  </label>
  
  <label>
    <input type="radio" name="mode" value="manual" />
    Manual (Pilih Sendiri)
    <small>Anda memilih algoritma yang akan digunakan</small>
  </label>
</div>

{mode === 'auto' && <AIRecommendationCard />}
{mode === 'manual' && <AlgorithmDropdown />}
```

### Backend: Differentiated Logic

```rust
// Auto mode: cmd_recommend_algorithm
pub async fn cmd_recommend_algorithm(
    state: State<'_, AppState>,
) -> Result<AlgorithmRecommendation, String> {
    // AI analyzes dataset profile
    // Returns recommendation with reasoning
}

// Manual mode: cmd_validate_algorithm
pub async fn cmd_validate_algorithm(
    algorithm: String,
    state: State<'_, AppState>,
) -> Result<AlgorithmValidation, String> {
    // AI checks if algorithm suitable
    // Returns validation result (suitable or warning)
}
```

### Database: Track Mode

```sql
-- sessions table
algorithm_mode TEXT  -- Values: 'auto' | 'manual' | 'manual_override'

-- 'auto' = User used AI recommendation
-- 'manual' = User picked manually, validation passed
-- 'manual_override' = User picked manually, ignored warning
```

---

## User Journeys

### Journey 1: Beginner Using Auto Mode

```
1. Sarah uploads student_performance.csv
2. Sees "Pilih Mode Perencanaan"
3. Clicks "Otomatis (AI Rekomendasi)" (default)
4. Loading spinner: "AI sedang menganalisis dataset..."
5. Recommendation appears:
   
   💡 Rekomendasi: Random Forest (Confidence: High)
   
   Dataset Anda memiliki 11 fitur dengan mix tipe numerik 
   dan kategorikal. Terdapat korelasi tinggi antar fitur, 
   sehingga Random Forest lebih cocok.

6. Sarah: "Makes sense, I don't know algorithms well anyway"
7. Clicks "Apply Recommendation"
8. Proceeds to target column selection
9. Pipeline starts with Random Forest

**Result:** Sarah learns "high correlation → Random Forest" without needing to know algorithms beforehand.
```

### Journey 2: Student Using Manual Mode (Assignment)

```
1. Ahmad uploads same student_performance.csv
2. Assignment: "Bandingkan Naive Bayes vs Random Forest"
3. Clicks "Manual (Pilih Sendiri)"
4. Dropdown shows: Naive Bayes / Random Forest
5. Selects "Naive Bayes" (tugas requirement)
6. Clicks "Lanjutkan"
7. AI validates: "⚠️ Algoritma Tidak Sesuai"
   
   Warning modal explains why Naive Bayes suboptimal
   for this dataset (high correlation)
   
8. Ahmad: "Good to know, but I need to use it for assignment"
9. Clicks "Tetap Naive Bayes"
10. Flag saved: algorithm_mode = 'manual_override'
11. Pipeline starts with Naive Bayes

**Result:** Ahmad completes assignment requirement, but learns why Naive Bayes not ideal for this data.
```

### Journey 3: Researcher Using Manual Mode (Experiment)

```
1. Dr. Rini uploads custom research dataset
2. Research question: "Does Random Forest outperform Naive Bayes for this domain?"
3. Clicks "Manual (Pilih Sendiri)"
4. Selects "Random Forest"
5. Clicks "Lanjutkan"
6. AI validates: "✓ Algoritma Sesuai"
7. No warning modal (suitable choice)
8. Pipeline starts with Random Forest
9. Dr. Rini documents results
10. Later: repeat with "Naive Bayes" untuk comparison

**Result:** Dr. Rini gets systematic comparison with AI validation as reference point.
```

---

## Default Mode Selection

**Question:** Which mode should be default?

**Option A: Auto (recommended) ✅ Selected**
- Beginner-friendly
- Safer default
- User can always switch to Manual

**Option B: Manual**
- More control
- But intimidating for beginners

**Option C: No default (force choice)**
- Makes user think about it
- But adds friction

**Decision:** Default to Auto mode, with clear option to switch to Manual.

```tsx
const [mode, setMode] = useState<'auto' | 'manual'>('auto')
```

---

## Progressive Disclosure

### Auto Mode: Simple by Default

Initial state:
```
💡 Rekomendasi: Random Forest (Confidence: High)
Dataset Anda memiliki korelasi tinggi antar fitur...
[Apply Recommendation]
```

Optional expansion (future M6):
```
[Show Detailed Analysis ▼]
→ Feature correlation matrix
→ Dataset size considerations
→ Alternative algorithms considered
```

### Manual Mode: Validate on Continue

Don't validate immediately on selection (noisy):
```
❌ Bad: Validate onChange → warning appears while user browsing dropdown
✅ Good: Validate onClick "Lanjutkan" → warning appears when user commits
```

---

## Confidence Indicators (Auto Mode)

### Confidence Levels

```typescript
type Confidence = 'high' | 'medium' | 'low'

// Display mapping
const confidenceColors = {
  high: 'var(--color-success)',
  medium: 'var(--color-warning)',
  low: 'var(--color-error)',
}

const confidenceIcons = {
  high: <TrendingUp />,
  medium: <Minus />,
  low: <TrendingDown />,
}
```

### What Determines Confidence?

```rust
// AI logic (simplified)
if dataset_characteristics.clear_indicators() {
    confidence = "high"  // e.g., high correlation + mixed types → definitely Random Forest
} else if dataset_characteristics.mixed_signals() {
    confidence = "medium"  // e.g., some indicators point to both algorithms
} else {
    confidence = "low"  // e.g., edge case, unusual dataset
}
```

**User Impact:**
- High confidence → user likely to trust recommendation
- Medium confidence → user might want to try manual mode
- Low confidence → signals "this dataset unusual, consider manual selection"

---

## Error Handling

### Auto Mode Errors

**AI service unavailable:**
```
❌ Tidak dapat memuat rekomendasi (AI service offline)
→ Fallback: Show manual mode by default
→ User message: "Silakan pilih algoritma secara manual"
```

**AI returns no recommendation:**
```
❌ AI tidak dapat menentukan algoritma (unusual dataset)
→ Fallback: Default to Random Forest (safest choice)
→ User message: "Dataset tidak biasa, menggunakan Random Forest (umum)"
```

### Manual Mode Errors

**Validation service unavailable:**
```
⚠️ Tidak dapat memvalidasi pilihan (AI service offline)
→ Allow user to continue with warning
→ User message: "Validasi tidak tersedia, melanjutkan dengan pilihan Anda"
```

---

## A/B Testing Opportunities (Future)

### Metrics to Compare

**Auto Mode Metrics:**
- % users who accept recommendation
- % users who switch to manual after seeing recommendation
- Pipeline success rate with AI recommendation

**Manual Mode Metrics:**
- % users who get validation warning
- % users who override warning
- Pipeline success rate with manual selection vs override

**Experiment Ideas:**
- Test different confidence thresholds
- Test different warning message phrasings
- Test impact of showing "detailed analysis" by default

---

## Trade-offs

**Benefits:**
- ✅ Serves all user types (beginners to experts)
- ✅ Educational for both modes
- ✅ Flexibility without overwhelming
- ✅ Data collection (mode preferences)

**Costs:**
- Additional UI complexity (mode selector)
- Two code paths to maintain (auto + manual)
- Need to handle mode-specific errors

**Verdict:** Benefits justify costs. Serving diverse user base requires flexibility.

---

## Future Enhancements

### 1. Quick Switch After Recommendation
```
💡 Rekomendasi: Random Forest
[Apply] [Or choose manually →]
```

### 2. Remember User Preference
```typescript
// localStorage
const preferredMode = localStorage.getItem('algorithm_mode_preference') ?? 'auto'
setMode(preferredMode)
```

### 3. Hybrid Mode (M6)
```
○ Otomatis (AI Rekomendasi)
○ Manual (Pilih Sendiri)
● Hybrid (AI suggests, I review all options)  // NEW
  → Shows AI recommendation + dropdown with all algorithms
  → Best of both worlds
```

---

## Related Decisions

- DEC-019: Algorithm selection before target column
- DEC-021: Track user override behavior
- DEC-022: Extensible algorithm design

---

## References

- Progressive Disclosure: https://www.nngroup.com/articles/progressive-disclosure/
- Radio Button UX: https://www.nngroup.com/articles/radio-buttons-default-selection/
- AI Confidence Indicators: https://pair.withgoogle.com/chapter/mental-models/
