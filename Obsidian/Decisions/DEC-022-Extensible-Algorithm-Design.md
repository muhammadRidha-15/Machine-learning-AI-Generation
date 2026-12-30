# DEC-022 — Extensible Algorithm Design

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M3
**Related:** DEC-019, DEC-020

---

## Context

M3 launches dengan **2 algorithms:**
- Naive Bayes
- Random Forest

**Future requirement:** Tambah 5-10 algoritma lain (XGBoost, Logistic Regression, SVM, KNN, K-Means, etc.)

**Question:** Bagaimana design system agar mudah extend tanpa major refactoring?

---

## Decision

**Use extensible enum-based type system dengan centralized algorithm metadata.**

**Design Principles:**
1. Single source of truth untuk algorithm list
2. Type-safe algorithm references (TypeScript enums, Rust enums)
3. Metadata-driven UI rendering (no hardcoded strings)
4. Versioned validation rules (easy to update per algorithm)

---

## Implementation Architecture

### 1. TypeScript: Centralized Types

```typescript
// src/types/algorithms.ts

export type AlgorithmType = 
  | 'naive_bayes'
  | 'random_forest'
  // Future additions (commented out for M3):
  // | 'xgboost'
  // | 'logistic_regression'
  // | 'svm'
  // | 'knn'
  // | 'linear_regression'
  // | 'kmeans'
  // | 'dbscan'

export type AlgorithmCategory = 'classification' | 'regression' | 'clustering'

export interface AlgorithmMetadata {
  id: AlgorithmType
  name: string                    // Display name (e.g., "Naive Bayes")
  category: AlgorithmCategory
  description: string             // Short description (1 sentence)
  icon?: string                   // Lucide icon name (optional)
  availability: 'stable' | 'beta' | 'experimental'
}

// Single source of truth
export const ALGORITHMS: Record<AlgorithmType, AlgorithmMetadata> = {
  naive_bayes: {
    id: 'naive_bayes',
    name: 'Naive Bayes',
    category: 'classification',
    description: 'Algoritma probabilistik untuk klasifikasi, cocok untuk data kategorikal',
    icon: 'Binary',
    availability: 'stable',
  },
  random_forest: {
    id: 'random_forest',
    name: 'Random Forest',
    category: 'classification',
    description: 'Ensemble learning untuk klasifikasi dan regresi, robust dan akurat',
    icon: 'TreeDeciduous',
    availability: 'stable',
  },
  // Future algorithms (M4+):
  // xgboost: { ... },
  // logistic_regression: { ... },
}

// Helper functions
export function getAlgorithmName(id: AlgorithmType): string {
  return ALGORITHMS[id].name
}

export function getAlgorithmsByCategory(category: AlgorithmCategory): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.category === category)
}

export function getAvailableAlgorithms(): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.availability === 'stable')
}
```

### 2. Rust: Parallel Enum Structure

```rust
// src-tauri/src/types/algorithm.rs

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AlgorithmType {
    NaiveBayes,
    RandomForest,
    // Future additions (commented out for M3):
    // XGBoost,
    // LogisticRegression,
    // Svm,
    // Knn,
}

impl AlgorithmType {
    pub fn as_str(&self) -> &'static str {
        match self {
            AlgorithmType::NaiveBayes => "naive_bayes",
            AlgorithmType::RandomForest => "random_forest",
        }
    }
    
    pub fn from_str(s: &str) -> Result<Self, String> {
        match s {
            "naive_bayes" => Ok(AlgorithmType::NaiveBayes),
            "random_forest" => Ok(AlgorithmType::RandomForest),
            _ => Err(format!("Unknown algorithm: {}", s)),
        }
    }
    
    pub fn display_name(&self) -> &'static str {
        match self {
            AlgorithmType::NaiveBayes => "Naive Bayes",
            AlgorithmType::RandomForest => "Random Forest",
        }
    }
}
```

### 3. AI Skill File: Versioned Validation Rules

```markdown
<!-- ai-reference/algorithm_selection.md -->

# Algorithm Selection & Validation

## Available Algorithms (v1.0 - M3)

### Naive Bayes
- **Type:** Classification
- **Best For:**
  - Text classification (spam detection, sentiment analysis)
  - High categorical feature ratio (>70%)
  - Low feature correlation (<0.5)
  - Small to medium datasets (<10k rows)
- **Assumptions:**
  - Feature independence (naive assumption)
- **Fails When:**
  - High feature correlation (>0.7)
  - Continuous numeric features dominate

### Random Forest
- **Type:** Classification, Regression
- **Best For:**
  - Mixed feature types (numeric + categorical)
  - Non-linear relationships
  - High feature correlation
  - Medium to large datasets (>1k rows)
- **Strengths:**
  - No feature independence assumption
  - Handles missing values well
  - Robust to outliers

## Validation Logic (v1.0)

### Check 1: Feature Correlation
- High correlation (>0.7) → Random Forest (warning for Naive Bayes)
- Low correlation (<0.5) → Either OK

### Check 2: Feature Type Ratio
- Categorical ratio >70% → Naive Bayes OK
- Mixed types → Random Forest recommended

### Check 3: Dataset Size
- <1k rows → Either OK
- 1k-10k rows → Random Forest more stable
- >10k rows → Random Forest recommended

## Future Algorithms (v2.0 - M4)

### XGBoost
- **Type:** Classification, Regression
- **Best For:** [TBD]

### Logistic Regression
- **Type:** Classification
- **Best For:** [TBD]

[... more algorithms ...]
```

### 4. UI Components: Metadata-Driven Rendering

```tsx
// src/features/pipeline/components/AlgorithmDropdown.tsx

import { ALGORITHMS, getAvailableAlgorithms } from '../../../types/algorithms'

export function AlgorithmDropdown({ value, onChange }) {
  const availableAlgorithms = getAvailableAlgorithms()
  
  return (
    <select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-- Pilih Algoritma --</option>
      {availableAlgorithms.map(algo => (
        <option key={algo.id} value={algo.id}>
          {algo.name}
        </option>
      ))}
    </select>
  )
}

// With category grouping (future M4+):
export function AlgorithmDropdownGrouped({ value, onChange }) {
  const categories = ['classification', 'regression', 'clustering']
  
  return (
    <select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-- Pilih Algoritma --</option>
      {categories.map(category => (
        <optgroup key={category} label={category.toUpperCase()}>
          {getAlgorithmsByCategory(category).map(algo => (
            <option key={algo.id} value={algo.id}>
              {algo.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
```

---

## Extension Workflow

### Step 1: Add New Algorithm Type

**TypeScript:**
```typescript
// src/types/algorithms.ts

export type AlgorithmType = 
  | 'naive_bayes'
  | 'random_forest'
  | 'xgboost'  // NEW

export const ALGORITHMS: Record<AlgorithmType, AlgorithmMetadata> = {
  // ... existing ...
  xgboost: {  // NEW
    id: 'xgboost',
    name: 'XGBoost',
    category: 'classification',
    description: 'Gradient boosting optimized untuk speed dan performance',
    icon: 'Zap',
    availability: 'stable',
  },
}
```

**Rust:**
```rust
// src-tauri/src/types/algorithm.rs

pub enum AlgorithmType {
    NaiveBayes,
    RandomForest,
    XGBoost,  // NEW
}

impl AlgorithmType {
    pub fn as_str(&self) -> &'static str {
        match self {
            // ... existing ...
            AlgorithmType::XGBoost => "xgboost",  // NEW
        }
    }
    
    pub fn from_str(s: &str) -> Result<Self, String> {
        match s {
            // ... existing ...
            "xgboost" => Ok(AlgorithmType::XGBoost),  // NEW
            _ => Err(format!("Unknown algorithm: {}", s)),
        }
    }
    
    pub fn display_name(&self) -> &'static str {
        match self {
            // ... existing ...
            AlgorithmType::XGBoost => "XGBoost",  // NEW
        }
    }
}
```

### Step 2: Add Validation Rules

```markdown
<!-- ai-reference/algorithm_selection.md -->

### XGBoost
- **Type:** Classification, Regression
- **Best For:**
  - Large datasets (>10k rows)
  - Complex non-linear relationships
  - When highest accuracy is priority
  - Time and computational resources available
- **Strengths:**
  - Regularization (reduces overfitting)
  - Handles missing values internally
  - Parallel processing
- **Fails When:**
  - Very small datasets (<500 rows) - prone to overfitting
  - Real-time prediction needed (slower than simpler models)

## Validation Logic (v2.0)

### Check 4: Dataset Size for XGBoost
- <500 rows → Critical warning (overfitting risk)
- 500-5k rows → Warning (Random Forest might be better)
- >5k rows → XGBoost OK
```

### Step 3: Test Extension

**Test checklist:**
- [ ] TypeScript type checking passes (`npx tsc --noEmit`)
- [ ] Rust compilation passes (`cargo check`)
- [ ] Dropdown shows new algorithm
- [ ] AI recommendation can suggest new algorithm
- [ ] AI validation works for new algorithm
- [ ] Database accepts new algorithm string
- [ ] Pipeline executes with new algorithm

**That's it!** No other code changes needed (UI auto-updates from metadata).

---

## Scalability Analysis

### Current (M3): 2 Algorithms

**Lines of code per algorithm:**
- TypeScript metadata: ~10 lines
- Rust enum variant: ~5 lines
- AI skill section: ~15 lines
- **Total: ~30 lines per algorithm**

### Future (M5): 10 Algorithms

**Total additional code:**
- 8 new algorithms × 30 lines = ~240 lines
- Grouped dropdown UI: ~20 lines (one-time)
- Algorithm comparison view: ~50 lines (one-time, future feature)
- **Total: ~310 lines for 8x expansion**

**Maintenance burden:** Low
- No refactoring needed
- Type-safe (compiler catches errors)
- Centralized (one place to update)

---

## Trade-offs

### Option A: Hardcoded Strings (NOT Chosen) ❌

```tsx
// Bad: Hardcoded everywhere
<option value="naive_bayes">Naive Bayes</option>
<option value="random_forest">Random Forest</option>

if (algorithm === "naive_bayes") { ... }
if (algorithm === "random_forest") { ... }
```

**Problems:**
- ❌ String typos (no type safety)
- ❌ Duplicated display names
- ❌ Hard to update (search-and-replace everywhere)

### Option B: Database-Driven (NOT Chosen) ❌

```sql
-- algorithms table
CREATE TABLE algorithms (
  id TEXT PRIMARY KEY,
  name TEXT,
  category TEXT,
  description TEXT
);
```

**Problems:**
- ❌ Overkill for small list (2-10 items)
- ❌ Requires migration for new algorithms
- ❌ No type safety in code
- ❌ Need seeding logic

### Option C: Metadata-Driven Enums (CHOSEN) ✅

```typescript
export const ALGORITHMS: Record<AlgorithmType, AlgorithmMetadata> = { ... }
```

**Benefits:**
- ✅ Type-safe (compiler errors for typos)
- ✅ Single source of truth
- ✅ Easy to extend (add one entry)
- ✅ No database dependency
- ✅ Version control friendly (git diff shows changes)

---

## Future Enhancements

### 1. Algorithm Comparison Matrix (M4)

```tsx
// Show comparison table for 2+ algorithms
<AlgorithmComparisonTable algorithms={['naive_bayes', 'random_forest']} />

// Renders:
// | Feature          | Naive Bayes | Random Forest |
// |------------------|-------------|---------------|
// | Type             | Classification | Classification, Regression |
// | Best For         | Categorical data | Mixed features |
// | Handles Correlation | ❌ No     | ✅ Yes         |
```

### 2. Algorithm Recommendations Engine (M5)

```typescript
// Multi-algorithm recommendation
interface AlgorithmRecommendationMulti {
  top_choice: AlgorithmType
  alternatives: Array<{
    algorithm: AlgorithmType
    score: number  // 0-100
    pros: string[]
    cons: string[]
  }>
}

// AI returns:
{
  top_choice: 'random_forest',
  alternatives: [
    {
      algorithm: 'xgboost',
      score: 85,
      pros: ['Highest accuracy potential', 'Built-in regularization'],
      cons: ['Slower training', 'More complex'],
    },
    {
      algorithm: 'naive_bayes',
      score: 60,
      pros: ['Very fast', 'Simple'],
      cons: ['Assumes feature independence', 'Lower accuracy'],
    },
  ],
}
```

### 3. Custom Algorithm Plugins (M7+)

```typescript
// User-defined custom algorithms
interface CustomAlgorithm extends AlgorithmMetadata {
  pythonModule: string  // e.g., 'sklearn.neural_network.MLPClassifier'
  defaultParams: Record<string, any>
}

// User uploads Python file with custom model
// System validates + adds to dropdown
```

---

## Versioning Strategy

### Skill File Versions

```markdown
<!-- ai-reference/algorithm_selection.md -->

# Algorithm Selection & Validation

**Version:** 2.0
**Last Updated:** 2026-09-15
**Changelog:**
- v2.0 (2026-09-15): Added XGBoost, Logistic Regression, SVM
- v1.1 (2026-08-20): Updated Naive Bayes correlation threshold (0.7 → 0.8)
- v1.0 (2026-08-15): Initial version (Naive Bayes, Random Forest)
```

### Breaking Changes Policy

**Major version (v1.0 → v2.0):**
- Algorithm added or removed
- Validation logic fundamentally changed

**Minor version (v1.0 → v1.1):**
- Threshold adjustments
- Description updates
- New validation checks (non-breaking)

### Backward Compatibility

```sql
-- Old sessions remain valid even if algorithm deprecated
SELECT * FROM sessions WHERE algorithm = 'naive_bayes'  -- Still works

-- UI can show badge for deprecated algorithms
if (ALGORITHMS[algo].availability === 'deprecated') {
  return <Badge>⚠️ Deprecated</Badge>
}
```

---

## Testing Strategy

### Unit Tests (M6)

```typescript
// src/types/algorithms.test.ts

describe('Algorithm Metadata', () => {
  test('all algorithms have required fields', () => {
    Object.values(ALGORITHMS).forEach(algo => {
      expect(algo.id).toBeDefined()
      expect(algo.name).toBeDefined()
      expect(algo.category).toBeDefined()
      expect(algo.description).toBeDefined()
    })
  })
  
  test('getAvailableAlgorithms excludes experimental', () => {
    const available = getAvailableAlgorithms()
    expect(available.every(a => a.availability !== 'experimental')).toBe(true)
  })
  
  test('Rust enum matches TypeScript type', () => {
    // Compile-time check via CI script
    // Compare Rust enum variants with TypeScript AlgorithmType
  })
})
```

### Integration Tests

```bash
# Test new algorithm end-to-end
1. Add 'xgboost' to types
2. Add metadata entry
3. Run: npm run type-check && cargo check
4. Run dev server
5. Select XGBoost from dropdown
6. Verify AI validation works
7. Start pipeline with XGBoost
8. Verify database stores 'xgboost'
```

---

## Success Metrics

**6 months after M3:**
- [ ] At least 3 new algorithms added
- [ ] Zero breaking changes to algorithm system
- [ ] Extension time: <30 minutes per algorithm (including testing)
- [ ] No algorithm-related type errors in production

---

## Related Decisions

- DEC-019: Algorithm selection before target column
- DEC-020: Support both auto and manual modes
- DEC-021: Track user override behavior

---

## References

- Type-Safe Enums: https://www.typescriptlang.org/docs/handbook/enums.html
- Rust Enums: https://doc.rust-lang.org/book/ch06-01-defining-an-enum.html
- Extensibility Patterns: https://refactoring.guru/design-patterns/strategy
- Scikit-learn Algorithm Cheat Sheet: https://scikit-learn.org/stable/tutorial/machine_learning_map/
