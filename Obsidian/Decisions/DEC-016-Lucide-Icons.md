# DEC-016 — Use Lucide React as Standard Icon Library

**Date:** 2026-08-15
**Status:** ✅ Accepted
**Milestone:** M2.9

---

## Context

Current icon usage inconsistent:
- Emoji icons (🎯, 💡, ⚠️) — tidak scalable, hard to customize
- Custom SVG inline — verbose, duplication, hard to maintain
- No standardized size/color convention

Need: modern, consistent icon library untuk long-term maintenance.

---

## Decision

**Adopt Lucide React sebagai standard icon library.**

Library: https://lucide.dev

---

## Rationale

### Why Lucide?

**Pros:**
- ✅ 1000+ icons — comprehensive coverage
- ✅ Tree-shakeable — import only what you need (~1KB per icon)
- ✅ TypeScript native — full type safety
- ✅ Customizable — size, color, strokeWidth props
- ✅ Modern design — consistent visual language
- ✅ MIT license — free for commercial use
- ✅ Active maintenance — frequent updates
- ✅ React-first — optimized for React performance

**Alternatives Considered:**

| Library | Pros | Cons | Verdict |
|---------|------|------|---------|
| **Lucide React** | Tree-shakeable, TS native, 1000+ icons | None significant | ✅ **Selected** |
| React Icons | 40+ icon packs, huge selection | Bundle size larger, mixed design styles | ❌ Too heavy |
| Heroicons | Clean design, React-first | Limited icons (~500), less comprehensive | ❌ Limited |
| Font Awesome | Popular, 7000+ icons | Font-based (not tree-shakeable), licensing | ❌ Performance |
| Material Icons | Google design system | Tied to Material Design aesthetic | ❌ Design mismatch |

---

## Implementation Guidelines

### Size Convention

```typescript
// Standardized sizes
size={16}  // Small — inline text, badges
size={20}  // Normal — buttons, cards (DEFAULT)
size={24}  // Large — headers, empty states
size={32}  // XL — modals, feature highlights
```

### Color Strategy

```typescript
// Option A: Inherit from parent (default)
<Check size={20} />  // Uses parent color

// Option B: Explicit color (semantic icons)
<Check size={20} color="var(--color-success)" />
<AlertTriangle size={20} color="var(--color-warning)" />

// Option C: CSS class (reusable styles)
<Check size={20} className="icon-success" />
```

**Recommendation:** Inherit for UI icons, explicit for semantic icons (success/warning/error).

### Import Pattern

```typescript
// Direct import per component (tree-shaking optimized)
import { Check, X, Download, Loader2 } from 'lucide-react'

// Usage
<Check size={20} />
<Loader2 size={20} className="animate-spin" />
```

**Do NOT create wrapper component** — adds abstraction overhead, defeats tree-shaking.

### Animation Pattern

```css
/* Spinner animation */
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.animate-spin {
  animation: spin 1s linear infinite;
}
```

```tsx
<Loader2 size={20} className="animate-spin" />
```

---

## Migration Strategy

**Phase 1 (M2.9):** Replace icons di touched components
- StepCard.tsx
- CodeBlock.tsx (new)
- Error displays

**Phase 2 (M3):** Replace icons di new features
- PlanModeSelector.tsx
- AlgorithmWarningModal.tsx

**Phase 3 (M6):** Full icon audit
- Replace all remaining emoji/SVG
- Standardize all icon usage
- Document icon usage guidelines di DESIGN.md

---

## Icon Mapping Reference

| Context | Emoji/SVG | Lucide Icon | Size |
|---------|-----------|-------------|------|
| Success/Approve | ✓ | `Check` | 20 |
| Cancel/Skip | ✗ | `X` | 20 |
| Warning | ⚠️ | `AlertTriangle` | 20 |
| Critical Error | 🚫 | `XCircle` | 20 |
| Info | ℹ️ | `Info` | 20 |
| Copy | 📋 | `Copy` | 16 |
| Download | 📥 | `Download` | 16 |
| Loading | ⏳ | `Loader2` + spin | 20 |
| Expand | 🔽 | `ChevronDown` | 16 |
| Collapse | 🔼 | `ChevronUp` | 16 |
| Play/Start | ▶ | `Play` | 20 |
| Pipeline | Custom SVG | `Workflow` | 24 |
| AI/Recommendation | 💡 | `Lightbulb` | 20 |
| Target | 🎯 | `Target` | 24 |

Full mapping: `Roadmap/M2.9-UX-Enhancements.md`

---

## Trade-offs

**Benefits:**
- Consistent visual design
- Easy to customize (size, color, stroke)
- Type-safe icon names
- Bundle size optimized (tree-shaking)
- Future-proof (active maintenance)

**Costs:**
- Migration effort (~2-3 hours total across M2.9 + M3 + M6)
- Learning curve (icon name discovery)
- Dependency added to project

**Verdict:** Benefits far outweigh costs. Migration effort spread across multiple milestones.

---

## Success Metrics

- ✅ No emoji icons di production UI
- ✅ All icons consistent size (16/20/24/32)
- ✅ Icon colors follow design system variables
- ✅ Bundle size impact < 20KB for ~20 icons used
- ✅ Developer velocity improved (easy to add new icons)

---

## Related Decisions

- DEC-017: Code display with react-syntax-highlighter
- DEC-018: JSON parse error dual fix strategy

---

## References

- Lucide React Docs: https://lucide.dev/guide/packages/lucide-react
- Icon Gallery: https://lucide.dev/icons/
- Bundle Size Analysis: ~1KB per icon (gzipped)
