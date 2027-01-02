# Interview Sandbox — Visual Design System Specification

> **Active production design system:** **Theme B — Hybrid Studio** (with the 5 polish tweaks below).  
> Tokens live in `frontend/src/styles/tokens.css` (imported before `frontend/src/index.css`), and fonts (`IBM Plex Sans` + `JetBrains Mono`) are loaded in `frontend/index.html`. Temporary `/design-lab` route and preview files have been removed after rollout.

---

## 1. Audit of Current Frontend

### Files Inspected
- `frontend/package.json` — React 19, Vite 8, `react-router-dom` 7, `lucide-react` 1.48 (already installed), `@monaco-editor/react`, `yjs` / `y-monaco`.
- `frontend/index.html` — Minimal shell; currently loads no webfonts (`Inter` is imported in `index.css`).
- `frontend/src/index.css` — Global dark blue-tinted palette (`#0f111a`, `#1e2130`, `rgba(30,33,48,0.7)` glassmorphism), single `Inter` family, no monospace token, no custom scrollbars, no `prefers-reduced-motion` guard.
- `frontend/src/style.css` & `frontend/src/App.css` — Unused Vite starter stylesheets left in `src/` (not imported by `main.jsx`).
- **Pages & Components**:
  - `Login.jsx` — Centered glass card with gradient "Try Live Demo" CTA competing visually with primary Sign In.
  - `Dashboard.jsx` — Repeats heavy inline styles for cards, filter tabs, and badges; Account Details box adds noise above the primary interview list.
  - `ProblemBank.jsx` — Clean structure, but its Edit Modal mixes inline colors, raw native scrollbars inside textareas/modal, and uses unicode bullets/triangles (`▾`/`▸`, `•`) instead of SVG icons.
  - `WorkspaceHeader.jsx`, `.interviewer-controls-bar`, `CodeEditor.jsx`, `ProblemPanel.jsx`, `MarkdownRenderer.jsx`, `ExecutionPanel.jsx`, `InterviewerNotesDrawer.jsx` — Dense split-pane IDE with solid `#000` execution output background, blue-tinted chrome, unicode symbols (`⚠`, `✓`, `✗`) in verdicts/warnings, and inline color hexes scattered across components.
  - `InterviewReport.jsx` & `AiRubricDraftPanel.jsx` — Strong print stylesheet (`@media print`) already exists, but screen mode uses dark glass cards and inline indigo borders that require heavy overrides when printing.

### Key Pain Points to Solve
1. **Blue-cast fatigue**: `#0f111a` / `#1e2130` (and slate `#0F172A` / `#475569` defaults) create visual glare in long coding sessions. Moving to neutral zinc/graphite keeps syntax highlighting crisp and reduces eye strain.
2. **Color inflation**: Indigo, sky-blue, purple, green, amber, and red appear as decorative accents. Reserve **one restrained primary accent** for interactive focus/CTAs, and lock green/amber/red strictly to **verdicts, warnings, and destructive actions**.
3. **Inline style sprawl**: Nearly every component duplicates badge, button, and border styles inline. Centralizing CSS custom properties unlocks consistent theming and effortless dark/light switching.
4. **Action hierarchy in the IDE**: `Run` (safe, repeatable check against sample cases) and `Submit` (evaluates hidden test cases and records a persisted submission) must be visually distinct in the editor header/console toolbar.
5. **Typography pairing**: Switching from `Inter` + generic `monospace` to **`IBM Plex Sans` + `JetBrains Mono`** sharpens readability for both prose/rubrics and code/test output.
6. **Scrollbars & icons**: Replace default thick OS scrollbars with slim, theme-aware scrollbar tokens. Standardize on `lucide-react` SVG icons (no emojis or unicode symbols as structural UI icons).

---

## 2. Design Principles (from `ui-ux-pro-max` Guidance)

- **IDE-first, not marketing-first**: Skip hero-centric or FAQ/documentation landing patterns. Optimize for information density, rapid scanning, predictable split panes, and keyboard navigability.
- **Restrained elevation**: Use crisp `1px` structural borders and tonal luminance steps instead of stacked blur/glass shadows.
- **Semantic color discipline**: Green (`pass`), amber (`warn`), and red (`fail`/destructive) convey status only — never decoration. Always pair color with an icon and/or text label so color is never the sole indicator.
- **WCAG AA contrast**: Maintain ≥ 4.5:1 for all normal text (`--text-primary` and `--text-secondary`) and ≥ 3:1 for interactive control boundaries and focus rings in both themes.
- **Stable, accessible motion**: Use 150–250ms transitions for hover/focus/active states without layout-shifting transforms. Respect `@media (prefers-reduced-motion: reduce)`.
- **Focus & form hygiene**: Every interactive control gets a visible `2px` focus ring (`:focus-visible`). Modal dialogs trap/restore focus cleanly, and form inputs pair explicit `<label htmlFor>` elements with inline validation messages.

---

## 3. Typography System

```css
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap');

:root {
  --font-sans: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

  /* Type Scale */
  --text-xs: 0.75rem;    /* 12px — badges, chips, meta labels */
  --text-sm: 0.8125rem;  /* 13px — compact toolbar, console output */
  --text-base: 0.875rem; /* 14px — default dense app UI & forms */
  --text-md: 0.9375rem;  /* 15px — problem statement prose */
  --text-lg: 1.125rem;   /* 18px — panel/modal headings */
  --text-xl: 1.5rem;     /* 24px — page titles */
  --text-2xl: 2rem;      /* 32px — auth/report headline */

  --leading-tight: 1.25;
  --leading-normal: 1.5;
  --leading-relaxed: 1.65;
}
```

- Apply `font-variant-numeric: tabular-nums;` to timers, test case counters (`3 / 4 Passed`), latency (`ms`), memory (`KB`), and rubric scores (`4 / 5`).
- Use `--font-mono` strictly for code, starter/driver templates, stdin/stdout diffs, `evidence_refs` chips, model IDs (`openai/gpt-oss-20b`), and countdown clocks.

---

## 4. Shared Structural Tokens (Spacing, Radii, Motion, Scrollbars)

```css
:root {
  /* 4px base spacing scale */
  --space-1: 0.25rem;  /* 4px */
  --space-2: 0.5rem;   /* 8px */
  --space-3: 0.75rem;  /* 12px */
  --space-4: 1rem;     /* 16px */
  --space-5: 1.25rem;  /* 20px */
  --space-6: 1.5rem;   /* 24px */
  --space-8: 2rem;     /* 32px */
  --space-10: 2.5rem;  /* 40px */

  /* Radii */
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-full: 9999px;

  /* Motion */
  --duration-fast: 150ms;
  --duration-normal: 220ms;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);

  /* Custom Slim Scrollbars */
  --scrollbar-size: 6px;
  --scrollbar-radius: 9999px;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

---

## 5. Theme Definitions

### Theme A — Graphite DevTools Dark (`data-theme="graphite-dark"`)
Neutral zinc/graphite layers with zero blue tint, soft `1px` borders (quieter than `#475569`), one restrained indigo-cobalt accent, and strict semantic verdict colors.

```css
[data-theme="graphite-dark"] {
  color-scheme: dark;

  /* Surfaces (neutral zinc/graphite) */
  --bg-canvas: #0e0e10;
  --bg-surface: #161619;
  --bg-elevated: #1e1e22;

  /* Borders */
  --border-subtle: #2a2a30;
  --border-strong: #3a3a42;

  /* Text (WCAG AA >= 4.5:1 verified on surface/elevated) */
  --text-primary: #f4f4f5;   /* ~15.8:1 on #161619 */
  --text-secondary: #a1a1aa; /* ~7.1:1 on #161619, ~6.4:1 on #1e1e22 */

  /* Restrained Single Primary Accent */
  --accent: #6366f1;
  --accent-hover: #5254e0;
  --accent-text: #a5b4fc;    /* ~8.5:1 on #161619 for links/active tabs */
  --accent-subtle: rgba(99, 102, 241, 0.14);
  --accent-border: rgba(99, 102, 241, 0.42);
  --accent-contrast: #ffffff;

  /* Semantic Verdicts / Warnings / Destructive ONLY */
  --verdict-pass: #34d399;
  --verdict-pass-bg: rgba(52, 211, 153, 0.12);
  --verdict-pass-border: rgba(52, 211, 153, 0.35);

  --verdict-warn: #fbbf24;
  --verdict-warn-bg: rgba(251, 191, 36, 0.12);
  --verdict-warn-border: rgba(251, 191, 36, 0.38);

  --verdict-fail: #f87171;
  --verdict-fail-bg: rgba(248, 113, 113, 0.12);
  --verdict-fail-border: rgba(248, 113, 113, 0.38);

  /* Focus Ring */
  --focus-ring: #818cf8;

  /* Scrollbars */
  --scrollbar-track: transparent;
  --scrollbar-thumb: #32323a;
  --scrollbar-thumb-hover: #464652;
}
```

### Theme B — Hybrid Studio (`data-theme="hybrid-studio"`)
Crisp light-mode surfaces for **Login, Dashboard, Problem Bank, and Executive Report** (built for recruiter demos, high readability, and clean `@media print`), paired with the focused dark-mode **Interview Room** (`[data-surface="workspace"]`).

```css
/* Light Studio Shell (Login, Dashboard, Problem Bank, Report) */
[data-theme="hybrid-studio"] {
  color-scheme: light;

  /* Surfaces */
  --bg-canvas: #f7f7f8;
  --bg-surface: #ffffff;
  --bg-elevated: #f1f1f4;

  /* Borders */
  --border-subtle: #e4e4e7;
  --border-strong: #d4d4d8;

  /* Text (WCAG AA >= 4.5:1 verified on #ffffff / #f1f1f4) */
  --text-primary: #18181b;   /* ~17.8:1 on #ffffff */
  --text-secondary: #52525b; /* ~7.5:1 on #ffffff, ~6.6:1 on #f1f1f4 */

  /* Restrained Single Primary Accent */
  --accent: #4338ca;
  --accent-hover: #3730a3;
  --accent-text: #4338ca;    /* ~7.8:1 on #ffffff */
  --accent-subtle: rgba(67, 56, 202, 0.08);
  --accent-border: rgba(67, 56, 202, 0.28);
  --accent-contrast: #ffffff;

  /* Semantic Verdicts / Warnings / Destructive ONLY */
  --verdict-pass: #047857;
  --verdict-pass-bg: #ecfdf5;
  --verdict-pass-border: #a7f3d0;

  --verdict-warn: #b45309;
  --verdict-warn-bg: #fffbeb;
  --verdict-warn-border: #fde68a;

  --verdict-fail: #b91c1c;
  --verdict-fail-bg: #fef2f2;
  --verdict-fail-border: #fecaca;

  /* Focus Ring */
  --focus-ring: #4338ca;

  /* Scrollbars */
  --scrollbar-track: transparent;
  --scrollbar-thumb: #d4d4d8;
  --scrollbar-thumb-hover: #a1a1aa;
}

/* Focused Dark Interview Room inside Theme B */
[data-theme="hybrid-studio"] [data-surface="workspace"] {
  color-scheme: dark;
  --bg-canvas: #0e0e10;
  --bg-surface: #161619;
  --bg-elevated: #1e1e22;
  --border-subtle: #2a2a30;
  --border-strong: #3a3a42;
  --text-primary: #f4f4f5;
  --text-secondary: #a1a1aa;
  --accent: #6366f1;
  --accent-hover: #5254e0;
  --accent-text: #a5b4fc;
  --accent-subtle: rgba(99, 102, 241, 0.14);
  --accent-border: rgba(99, 102, 241, 0.42);
  --accent-contrast: #ffffff;
  --verdict-pass: #34d399;
  --verdict-pass-bg: rgba(52, 211, 153, 0.12);
  --verdict-pass-border: rgba(52, 211, 153, 0.35);
  --verdict-warn: #fbbf24;
  --verdict-warn-bg: rgba(251, 191, 36, 0.12);
  --verdict-warn-border: rgba(251, 191, 36, 0.38);
  --verdict-fail: #f87171;
  --verdict-fail-bg: rgba(248, 113, 113, 0.12);
  --verdict-fail-border: rgba(248, 113, 113, 0.38);
  --focus-ring: #818cf8;
  --scrollbar-thumb: #32323a;
  --scrollbar-thumb-hover: #464652;
}
```

### Custom Slim Scrollbar Rule
```css
.slim-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
}
.slim-scroll::-webkit-scrollbar {
  width: var(--scrollbar-size);
  height: var(--scrollbar-size);
}
.slim-scroll::-webkit-scrollbar-track {
  background: var(--scrollbar-track);
}
.slim-scroll::-webkit-scrollbar-thumb {
  background-color: var(--scrollbar-thumb);
  border-radius: var(--scrollbar-radius);
}
.slim-scroll::-webkit-scrollbar-thumb:hover {
  background-color: var(--scrollbar-thumb-hover);
}
```

---

## 6. Theme Comparison Summary

| Aspect | Theme A — Graphite DevTools Dark | Theme B — Hybrid Studio |
| --- | --- | --- |
| Best for | Engineering-first consistency; low-light coding marathons | Recruiter demos, hiring-committee PDF exports, day-lit offices |
| Auth / Dashboard / Problem Bank | Neutral graphite (`#0e0e10` / `#161619`) | Crisp light (`#f7f7f8` / `#ffffff`) |
| Interview Room IDE | Neutral graphite (`#0e0e10` / `#161619`) | Neutral graphite (`#0e0e10` / `#161619`) |
| Executive Report & `@media print` | Dark on screen, overridden to white on print | Near-1:1 match between screen and print |
| Visual risk | Slightly darker feel on recruiter-facing reports | Context switch when entering/exiting the Interview Room |

---

## 7. Component Redesign Blueprint

| Screen / Component | Planned Redesign |
| --- | --- |
| **Login / Register** | Split or compact centered card using `--bg-surface` + `1px solid var(--border-subtle)`. Solid `--accent` Sign In button; outlined secondary "Try Live Demo" button (remove loud gradient). |
| **Dashboard** | Remove heavy Account Details box from primary viewport (move to header menu/avatar). Compact filter bar with search input + underline/pill status tabs and crisp interview cards showing status, candidate, and semantic hire badge. |
| **ProblemBank & Edit Modal** | Consistent card grid with subtle difficulty pills (`EASY` pass, `MEDIUM` warn, `HARD` fail). Edit Modal uses `max-width: 800px`, slim scrollbars, 5-language tabs (`JS`, `Python`, `Java`, `C++`, `C`) with SVG dot/check status indicators, amber missing-driver warning banner (`AlertTriangle` icon), and structured stdin/expected-output test case rows. |
| **Interview Room (`WorkspaceHeader` + `.interviewer-controls-bar`)** | Compact `46px` top bar with subtle `1px` bottom border, clean Code/Whiteboard segmented toggle, tabular-nums countdown timer, and concise socket status dot. `.interviewer-controls-bar` sits neatly below as a `36px` toolbar strip using ghost/outlined buttons. |
| **ProblemPanel & MarkdownRenderer** | Comfortable reading measure (`65ch`), crisp `JetBrains Mono` inline code chips using `--bg-elevated` and `--border-subtle`, fenced code blocks styled identically to editor surfaces, and subtle Constraints callout. |
| **CodeEditor & ExecutionPanel** | Toolbar clearly separates **`Run`** (secondary outlined button with `Play` icon) from **`Submit`** (primary solid `--accent` button with `Send`/`CheckCircle2` icon). Tabbed Execution Console (`Test Cases`, `Results`, `Output`) with compact `Case N` verdict pills using SVG `Check`/`X`/`Clock` icons and tabular metrics bar (`ms`, `KB`). |
| **InterviewerNotesDrawer** | Crisp `400px` slide-over using `--bg-surface`, subtle left border, 1–5 segmented score selectors, recommendation pills, and autosave indicator (`Saved` / `Saving...`). |
| **InterviewReport & `AiRubricDraftPanel`** | Screen layout mirrors `@media print` card structure (no blur/glow). `AiRubricDraftPanel` displays advisory pill, `openai/gpt-oss-20b` monospace chip, confidence pill, amber stale notice when session changed, 4 structured criterion score rows with `evidence_refs` chips, and a distinct **Apply Draft to Scorecard** action. |

---

## 8. Final Polish Tweaks Applied (Theme B Rollout)

1. **Dark-workspace primary button contrast**: Inside `[data-surface="workspace"]`, `--accent` stays `#6366f1` for links/focus/subtle badges while solid primary buttons (`--accent-btn`) use `#4f46e5` (hover `#4338ca`) for comfortable WCAG AA contrast with white text.
2. **Consistent primary CTA hierarchy**: `Submit` (Execution Console), `Save Changes` (Problem Bank Modal), and `Apply Draft to Scorecard` (`AiRubricDraftPanel`) share the solid `--accent-btn` primary style; `Run Code` and `Regenerate Draft` are secondary outlined buttons. Green/amber/red are reserved strictly for verdicts, warnings, and destructive actions.
3. **Distinct criterion scores vs. evidence chips**: `X / 5` rubric scores render as tabular monospace inside neutral elevated badges (`--bg-elevated` / `--border-subtle`), keeping tinted `--accent-subtle` chips strictly for `evidence_refs`.
4. **Light-mode modal depth & native control polish**: Light shell modals use `.modal-scrim` + `.modal-panel` with soft elevation shadows; `color-scheme: light` on `:root` and `color-scheme: dark` on `[data-surface="workspace"]`; global slim custom scrollbars apply across panes, modals, and textareas.
5. **Neutral live timer pill**: `.workspace-timer-pill.timer-live` renders neutrally (`--bg-elevated` / `--text-primary`), shifting to amber/red only on the existing low-time warning and expired states.

## 9. Rollout Status

- **Complete**: `frontend/index.html`, `frontend/src/styles/tokens.css`, `frontend/src/main.jsx`, `frontend/src/index.css`, `MainLayout.jsx`, `Login.jsx`, `Register.jsx`, `Dashboard.jsx`, `ProblemBank.jsx`, `InterviewWorkspace.jsx` (`data-surface="workspace"`), `WorkspaceHeader.jsx`, `MarkdownRenderer.jsx`, `ProblemPanel.jsx`, `ExecutionPanel.jsx`, `InterviewReport.jsx`, `AiRubricDraftPanel.jsx`, and `AppRoutes.jsx`.
- **Removed**: Temporary `DesignLab.jsx`, `DesignLab.css`, and `/design-lab` dev route.
