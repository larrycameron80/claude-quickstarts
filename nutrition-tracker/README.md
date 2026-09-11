# Mise — Nutrition Tracker (concept prototype)

> **Working codename “Mise”** — from a chef's *mise en place*, “everything in its place.”
> Rename freely; it's a placeholder, not a brand decision.

An interactive, clickable prototype of an **easy nutrition & macro tracker** aimed at adults
**30–50+** who want to lose fat, keep muscle, and cut hidden sugar — *without* the 20-minute
nightly logging chore. This folder exists so a **developer or illustrator can see the concept
running and give an accurate quote**, instead of estimating from a verbal description.

## What's here

| File | What it is |
| --- | --- |
| `index.html` | The full prototype. **Self-contained** — no build step, no dependencies. Double-click to open in any browser, or host it anywhere static. |
| `README.md` | This file: product concept, feature spec, the nutrition science (with sources), and a scoping guide for developers/illustrators. |

**To view it:** open `index.html` in a browser. Tap the bottom tabs; on the **Log** tab, tap a
food or a meal template and watch the **Today** dashboard recalculate. A live hosted copy is
also published as a Claude Artifact for easy sharing on a phone.

> ⚠️ **All numbers in the prototype are illustrative sample data**, not a real person's figures,
> and nothing here is medical advice.

---

## The problem (from the person who lived it)

The idea comes from someone who lost **~55 lb in 6 months** by hand-writing everything they ate
and using AI to total their macros each night. Two things made it work — and both are painful:

1. **Tracking is a chore.** Writing down every food and spending ~20 minutes at day's end
   computing macros is mentally draining and easy to quit.
2. **Decision fatigue.** Figuring out *what* to eat, *when*, and *how* to stay in a deficit
   while protecting muscle takes real knowledge most people don't have.

The market leader (MyFitnessPal) proves people want this, but it's widely criticized for a
clumsy logging flow, an unreliable crowd-sourced food database, aggressive paywalling, and
being built for *counting*, not *coaching*. The opportunity is a tracker that is **faster to
log**, **honest about food quality (especially added sugar)**, and **coaches the fat-loss /
muscle-preservation goal** the target user actually has.

## Who it's for

- **Primary:** men and women **age 30–50+** on a fat-loss journey who are motivated but
  time-poor and tired of fiddly apps.
- **Mindset:** wants to *understand* food (what's genuinely good vs. what's quietly sabotaging
  them), not just hit a calorie number.

---

## Feature set (what the prototype demonstrates)

The prototype has five tabs. Each maps to a build area a developer can scope.

### 1. Today — the daily dashboard
- A **calorie-budget ring** showing kcal remaining against a personalized target.
- **Three macro rings** — protein / carbs / fat — each vs. goal, color-coded and distinct.
- A **daily deficit** read-out (target − food + exercise) so progress is visible at a glance.
- An **added-sugar meter** that counts *added* sugar only (the berries in your yogurt don't
  count against you) against the daily ceiling.
- A **plain-language coach line** ("Protein's your priority tonight — 63 g to go…").
- The day's logged meals grouped by breakfast / lunch / dinner / snacks, with per-item macros
  and an automatic **+SUGAR** flag on high-added-sugar items.

### 2. Log — *the* differentiator: friction-free logging
This is the feature that has to beat the incumbents. The prototype shows:
- **Search** across a large food database.
- **Three fast-capture paths:** barcode scan, **photo → AI portion estimate**, and **voice**
  ("hands-free, just say it").
- **Meal templates** ("My usual breakfast," "Post-gym shake") for true 1-tap logging.
- **Recent & favorites chips** that learn your habits so common foods are always one tap away.
- The design goal: **20 minutes → ~20 seconds** by pre-loading likely meals.

### 3. Insights — food quality & sugar literacy
- Weekly **whole-food %**, **avg added sugar**, **protein-goal hit rate**, **avg deficit** tiles.
- **"Where your added sugar hides"** — surfaces the biggest sources and suggests swaps.
- **"Sugar goes by many names"** — flags the 60+ label aliases for added sugar (dextrose,
  maltodextrin, cane juice, agave nectar, rice syrup, …) on barcode scans.

### 4. Progress — motivation
- **Weight trend** area chart with a goal line, start/current/goal read-out.
- A **logging streak** and weekly consistency dots (habit reinforcement).
- **Body measures** (waist, estimated body fat) to show fat loss even when the scale stalls.

### 5. Coach — the science, personalized
- Shows **exactly how the daily target is derived** (Mifflin-St Jeor RMR → activity factor →
  fat-loss deficit) so the number is trusted, not magic.
- The **protein target** rationale (preserve lean mass in a deficit).
- **Eat / Train / Sleep** pillars — the three levers of body recomposition.
- In-app **source links** to the authoritative references below.

---

## The nutrition science (with sources)

The prototype's targets follow published, authoritative guidance. Anyone building this should
keep the math honest and cite it in-app, as the prototype does.

### Daily calorie target — Mifflin-St Jeor
Resting metabolic rate (RMR) is estimated with the **Mifflin-St Jeor equation**, which reviews
by the Academy of Nutrition and Dietetics found to be the **most accurate** RMR prediction
equation for non-obese and obese adults (accurate within 10% for ~70–82% of non-obese adults).
It is less reliable at very high BMI, so a shipping app should say so and offer to calibrate
against real results.

- Men: `RMR = 10×kg + 6.25×cm − 5×age + 5`
- Women: `RMR = 10×kg + 6.25×cm − 5×age − 161`
- **TDEE** = RMR × activity factor (sedentary 1.2 → very active 1.9).
- **Fat-loss target** = TDEE − a modest deficit (~15–25%; the prototype uses ~500 kcal ≈
  ~1 lb/week).

Source: *Comparison of Predictive Equations for Resting Metabolic Rate… A Systematic Review*,
Journal of the American Dietetic Association —
https://www.jandonline.org/article/S0002-8223(05)00149-5/abstract

### Protein — preserve muscle while losing fat
To lose fat **without losing muscle**, protein is set high. A 2024 systematic review and
meta-analysis found **1.2–1.6 g of protein per kg of bodyweight per day** preserves lean mass
during energy restriction (vs. ~0.8 g/kg, which is enough for weight loss but *not* for holding
muscle). Athletes cutting aggressively often go higher (up to ~2.2 g/kg). The prototype targets
~1.6 g/kg.

Source: *Enhanced protein intake on maintaining muscle mass, strength, and physical function in
adults with overweight/obesity: a systematic review and meta-analysis* (2024) —
https://www.sciencedirect.com/science/article/abs/pii/S2405457724001761

### Added sugar — the daily ceiling
The app tracks **added** sugar separately from naturally occurring sugar. The American Heart
Association's daily limits:
- **Men: ≤ 36 g (9 tsp) / day**
- **Women: ≤ 25 g (6 tsp) / day**

Most U.S. adults eat ~17 tsp/day — roughly double the men's limit and nearly triple the
women's — so surfacing this is a genuinely useful, differentiating feature.

Source: American Heart Association, *How Much Sugar Is Too Much?* —
https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/sugar/how-much-sugar-is-too-much

> These figures are general adult guidance for an educational prototype. A production app should
> add a disclaimer and encourage users to consult a clinician or registered dietitian before
> major dietary changes, especially with medical conditions.

---

## For a developer quoting this build

The prototype is intentionally **framework-free** so it's easy to read. A production app is a
larger effort; the pieces below are what actually drives cost.

**Rough architecture of a real build**
- **Mobile app:** React Native or Flutter (one codebase, iOS + Android), or native SwiftUI /
  Kotlin if the camera/AI experience needs to be best-in-class.
- **Backend / auth / sync:** a managed backend (e.g. Supabase or Firebase) for accounts, data
  sync across devices, and offline logging.
- **Food database:** licensing is the big decision. Options include the free **USDA FoodData
  Central**, or commercial APIs (Nutritionix, Open Food Facts for barcodes/branded items). This
  materially affects both cost and data quality — MyFitnessPal's weakness here is the opening.
- **The "fast log" magic:**
  - Barcode scanning (device camera + a barcode SDK → product lookup).
  - **Photo → food AI:** a vision model estimates the dish and portion. This is the highest-value
    and highest-effort feature; scope it as its own phase.
  - Voice logging (speech-to-text → food parsing).
- **The math engine:** TDEE/macro calculators above, adaptive targets that recalibrate from a
  user's real weight trend, streaks, and insights.

**Suggested phasing (to control cost)**
1. **MVP:** manual + search logging, the Today dashboard, TDEE/macro engine, weight & streak
   tracking. This alone is a usable, sellable app.
2. **Phase 2:** barcode scanning + added-sugar intelligence + Insights.
3. **Phase 3:** the AI photo/voice logging that makes it feel effortless.

**For an illustrator / brand designer**
- Needed: a **logo & wordmark** (the “Mise” mark here is a placeholder), an **icon set** (tab
  and food-category icons), **empty/success states**, **onboarding illustrations**, and the
  **color/type system**. The prototype uses **Fraunces** (display) + **Hanken Grotesk** (UI) and
  a warm, food-grounded palette (herb green, teal, honey, plum) — a starting point, not a
  mandate.
- Tone to hit: warm, encouraging, grown-up, and calm — *not* the neon "fitness bro" look. The
  audience is 30–50+ and wants to feel supported, not shouted at.

---

## Status & disclaimer

This is a **design prototype for evaluation and quoting**, not a finished product. It contains
no real user data, performs no real food lookups, and its figures are illustrative sample data.
It is **not medical or nutritional advice**.
