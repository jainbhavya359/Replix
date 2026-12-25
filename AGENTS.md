# Replix • Instructions for Codex

Read [Progress](PROGRESS.md) first, then [Product](PRODUCT.md), [Architecture](ARCHITECTURE.md), [Roadmap](ROADMAP.md) and [Teaching guide](LEARNING.md). For Phase 1, follow the [implementation brief](phases/phase-01.md). These files carry the project context across sessions. No prior conversation is needed.

## Working agreement

- For a question, explain first. For a request to begin or continue, inspect the working tree, compare actual code against progress, state a short plan and implement within the authorized phase. Preserve user edits. Make routine engineering decisions independently.
- “Begin Phase 1” means implement the entire brief, verify it and teach it. Stop at the phase boundary. For later phases without a brief, derive the scope from the roadmap and actual code, write a brief with acceptance tests, then implement when asked. Ask only about consequential ambiguity.
- Explain each milestone in plain English while working. Maintain the lessons alongside the code. Include one runnable experiment for every major concept. Keep optional student exercises separate from the implementation.
- Use strict TypeScript, clear package boundaries and portable Windows-friendly commands. Prefer simple tested code. Avoid speculative abstractions, hidden global state, silent data loss and fake features. Document breaking changes and preserve existing data.
- Run the checks specified in the active brief. Fix failures within scope. Record actual commands, results, skipped checks, known limitations and the next step in PROGRESS.md. Update affected docs and examples together. Never infer success from a scaffold or a simulated test.
- Keep this root document and the linked handoff files as the source of project instructions. Link to them from the future README. Keep detailed decisions in docs/decisions/. Never store real customer data or credentials in examples.
- Do not publish packages, push commits, deploy, or select a distribution license without explicit permission. Replix and @replix are working names.

Finish each phase with a runnable demo guide, a concrete source walkthrough, verification evidence and a short self-assessment. Never mark a future capability as shipped.
