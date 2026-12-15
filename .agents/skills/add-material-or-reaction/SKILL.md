---
name: add-material-or-reaction
description: Use when adding, changing or retiring a Hitumote material, palette tier or reaction rule/effect. Not for UI-only controls, motion styles or quantizer algorithms.
---

# Material and reaction changes

Read AGENTS.md, types.ts, utils/materialRegistry.ts, constants.ts, utils/settingsSchema.ts and utils/reactionEngine.ts. Inspect the relevant material tests before editing.

1. Add/change the MaterialType and registry definition together. Check density, phase transitions, acid/combustion behavior and declarative reaction metadata against nearby definitions. Prefer replaceOther/replaceBoth helpers; use chanceForElapsed for elapsed-time probabilities.
2. Add the reference color and every theme entry if the material is new. The ordered PALETTE_TIERS are cumulative; preserve the image-first low-tier colors and tested exclusions (not a blanket ban on every reactive material). The tier keyed 42 currently has 40 entries. Do not reintroduce retired flesh/blood. Settings material IDs derive from the registry.
3. For a new effect ID, reconcile ReactionEffectType, lifetime/color/count/spawn/update in utils/reactionEffects.ts, validation in utils/materialCustomization.ts, the effect selector in components/settings/hooks/useSettingsPanelState.ts and optional tuning in utils/renderingUtils.ts. Prefer registry rules; inspect the reactionEngine fast-path guard before adding procedural rules.
4. Preserve presentation-only assembly/sustain, animated color ownership and backwards-compatible customization parsing. If a material affects destruct motion, also invoke physics-worker-change.
5. Add deterministic regression cases for the new behavior and run:

```sh
pnpm type-check
pnpm lint
pnpm exec vitest run tests/materialRegistry.test.ts tests/paletteTiers.test.ts tests/reactionEffects.test.ts tests/physicsEngine.test.ts tests/materialTiming.test.ts
```

Run the broader suite for cross-cutting changes. Verify actual effect or material behavior, not just registration.

Selection examples: new obsidian or oil/acid chemistry → use; spiral destruct style or settings-only layout → do not use.
