# Experience and design language (exploratory)

## Primary experience
Always answer three questions: What is happening? What is ahead? What are my options? A quiet context can have very little content. Use a single dominant decision when one exists, not a dashboard of equally important cards. Never equate quiet with safe. Provide a stable route to specialist views and normal instruments. The hierarchy is semantic, not a mandate for three permanent sections on every screen.

## Common components
- **Context header:** physical state, location, active/selected intention where relevant, visible simulation/degraded status; compact and stable.
- **Decision brief:** plain-language headline, what changed, why it matters, when review is needed (or unknown), meaningful choices and material evidence limitations. Acknowledging a concern does not resolve it.
- **Upcoming event:** time/range and relevant event; distinguish forecast from observed; no made-up deadline.
- **Opportunity:** optional, visually secondary, dismissible or revisitable. No fake precision or automatic recommendation of an unassessed destination.
- **Evidence limitation:** persistent near affected decision, consequence in plain language. Unknown never looks like calm or a successful check.
- **Evidence disclosure:** a consistent action (e.g. "Weather details and reasoning"). Level 2 shows comparable relevant inputs and explanation; level 3 provides full qualified inputs, units, timestamps, coverage and algorithms. Collapse does not reset or hide a material warning.
- **Mission form:** ask only for changes to known context; from/to/time and purpose when needed; explicitly distinguish hard constraints and preferences. Natural language later may propose structured intent, never commit it.
- **Options:** distinguish explore, save, select, activate, revise and finish; previewing alternatives has no side effects. Preserve prior plan when returning.

## Visual hypotheses
Start from a responsive, quiet typographic hierarchy; high contrast and restrained semantic accents. Neutral normal status, amber review, red reserved for genuine urgent alarms in the real app. Use words/icons as well as color. Minimum 44px touch targets, visible focus, no horizontal overflow at 320px, accessible disclosure state, reduced motion support, no auto-scroll on context changes. Primary content should be usable on a phone; on wide displays use space for optional evidence without duplicating unrelated sections. Respect actual app day/night conventions in later implementation. Current reference palette and typography are exploratory, not fixed design tokens.

## Experience acceptance
For the agreed reference scenario, use the same inputs and verify:
- At a glance, user can state context, current concern and next meaningful choice.
- Material limitations remain visible without expansion; deeper evidence reachable in one/two deliberate actions.
- Routine case doesn't demand action; urgent/degraded case doesn't bury concern below optional content.
- Preview, back, reload and context changes do not silently commit or erase decisions. Verify explicit transitions.
- On phone and desktop: no clipping/overflow; focus and interaction predictable; text readable; no reliance on color.
- Compare screenshots/behavior with reference commit; explain meaningful deviations. Code tests + real existing app experience. Targets (not measured): <30 s to orient or compare normal passage, almost no repeated inputs.

## Flexible content within a stable experience
An approved interaction pattern can permit several valid optional proposals or no proposal for the same context. Preserve stable navigation, visible material concerns, evidence access, factual consistency and authority boundaries; do not make exact optional AI wording or ranking an acceptance criterion unless the specific behavior is explicitly required. UX examples are exploration probes until a slice is explicitly chosen for implementation. See [integrated anchor exploration](scenarios/anchor-synthesis.md).

## Integrated cruising-cycle exploration (UX-06C)
See [coherent experience](COHERENT-EXPERIENCE.md) and [offline reference](reference-designs/cruising-cycle.html). Glance, notice, discuss and investigate are complementary interaction patterns, not four required screens. Essential context, evidence, alarms and unresolved concerns persist without optional synthesis; authored alternatives are research stimuli, not a selected layout or AI implementation.
