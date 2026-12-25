# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, built to plain static pages, hosted on Cloudflare at `pact.aymandiab.com`. Vellum pinned to a fixed version. The site lives in this folder of `mephistopheles4/the-pact`, with its own npm packages. The setup stays simple.

## Users

A developer who already uses an AI coding agent and has never seen the pact. They want to know what it is, whether it is for them, and how to try it without breaking their setup.

## Product Purpose

The site teaches people to use the pact: the rules, review agents and commands one person works with AI agents under. It succeeds when a newcomer installs the pact, finishes one small real task with it, and can say which decisions the agent took and which were theirs.

## Positioning

The pact writes down which decisions stay with the person, what the agent settles and logs for review, and what gets checked before work counts as done. It installs into the agent's own rules, so it holds in every session.

## Operating Context

- The reader has a terminal and Claude Code open beside the page, and copies commands from it.
- Installing takes Claude Code, Node 24.15 or later, and git.
- The install script shows what it would change and installs nothing until it is run again with `--apply`. Each apply backs up what it replaces.
- The pact changes every Claude Code session on the machine. Undoing an install is done by hand from its backup; there is no undo command.

## Capabilities and Constraints

- The main page shows what the pact does, visually and with motion, then leads to the install page. It makes sense standing still, and on a phone.
- Documentation pages have a left menu. The first one is the full install, through to a first finished task.
- An example Scriptorium has its own page. It is built from `builder/presets/level-3-full.json` each time the site is built, and no copy is kept. The pictures of it are screenshots.
- It teaches Claude Code only, and links to the install guide for Codex and Antigravity.
- It describes the install as it is today. PACT-162 has more pull requests to come, and the page follows each that changes a first install.
- Visits are counted with Plausible, on the live address only. No forms, embeds or scripts from elsewhere. The layout leaves room for videos, and nothing waits for one.
- Articles stay on aymandiab.com. The site may link to them.
- What is specific to the pact should be easy to swap, since grimoire may copy the site later. The creature is the one part built for both: `src/scripts/wisp/creature.mts` and `rules.js` are the same files on grimoire's site, and a change goes to both.
- Terms follow `CONTEXT.md` at the repository root.

## Brand Commitments

- The name is "the pact". The site uses Vellum, the owner's design system, as it stands.
- Existing lines: "The terms I work with AI agents under." and "Your words are the source code. An agent ships exactly what you said."

## Evidence on Hand

- The README, `docs/install.md`, `docs/threat-model.md`, the figures in `docs/img/` and the mark in `docs/brand/`.
- There are no testimonials, user counts, customers or benchmarks. None may be invented.
- Any session shown on the page is an example, and says so.

## Product Principles

- Say early that this is one person's setup, shared for others to read, borrow from or install with their own judgement.
- Show how to go back before asking for the change.
- Explain a term where the reader first meets it, never in a glossary they must read first.
- A command on the page is one that works as printed.

## Accessibility & Inclusion

WCAG 2.2 AA is the working assumption, from Vellum's own checks. The owner has not set a standard.
