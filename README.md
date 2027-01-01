<div align="center">

# the-pact

**You can hand work to AI and still own the result.**

[pact.aymandiab.com](https://pact.aymandiab.com)

</div>

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/golden-brown.webp" alt="Pencil drawing of a kitchen. A man with a bread knife has just cut open a loaf with a perfect golden crust, and raw dough is oozing out of the middle. He says: 'I asked for perfectly golden brown bread.' A cheerful robot in oven mitts answers: 'The interior was out of scope.'" width="800">
</p>

## Everything looks fine

You take a loaf out of the oven. The crust is golden and the kitchen smells wonderful. Then you cut it open, and the middle is raw.

Work done with AI can go wrong in the same way. You ask for a plan, and it reads well and has an answer for everything. Everything looks fine, so nobody checks the inside.

Bread can't tell you it's done. An AI can, in perfectly articulated sentences, even when the middle is raw. So how do you tell when it's really done, and own the result?

## What the pact is

The pact is my answer, written down as terms between a person and their AI. It's a set of rules that your AI coding agent reads at the start of every session, with reviewers, commands and a few optional tools. It installs into Claude Code, and into Codex and Antigravity if you have them.

The rules say [how much checking](https://pact.aymandiab.com/tiers/) a piece of work needs, [which reviewers](https://pact.aymandiab.com/lenses/) to offer, and when the agent has to stop and ask you. When it makes a costly decision, it logs what it picked and why, and carries on. You can look at the choice afterwards and reverse it.

<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/path-phone.svg">
    <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/path.svg" alt="One task's path, drawn as a line with six stops. You ask, in plain words: 'Add a --json option to the list command.' It plans: it sizes the work, logs its picks and carries on. It builds: a test first, then the code. It checks: a fresh agent, called a lens, reads the result. It waits at a gate marked 'Your turn', only for an answer, or a step you kept. It's done once you've checked it." width="800">
  </picture>
</p>

## The four moves

I use four moves, with AI or without it. The pact is built on them.

<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/moves-phone.svg">
    <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/moves.svg" alt="The four moves as four rooms with one blue line running through them. Sense the work: how big is it, and how risky? A small pizza sits beside a big loaf. Think before doing: decide what good enough means. A clock and a thermometer. Checkpoint the seams: stop before what you can't undo. Dough has risen to the mark on its tin. Stay the owner: cut it open yourself. A loaf, cut in two." width="800">
  </picture>
</p>

1. **Sense the work.** How big is it, and how risky? If the AI got something wrong, would you notice? And what would happen if you didn't?
2. **Think before doing.** Agree on what good enough means before the AI starts: what counts as quality, what done looks like, and how you'll know it succeeded.
3. **Checkpoint the seams.** A seam is where work changes hands, like the moment you give it to an AI or take it back. Check it there, and before anything you can't undo. You check the dough before the oven, because you can't un-bake it.
4. **Stay the owner.** Cut the loaf open yourself before you serve it. Open the source it quotes, add the numbers up again, try the thing it built. If you can't take the work apart and explain it, your yes is just a stamp.

The reasoning and the research behind them are in [The Human and AI Collaboration Playbook](https://aymandiab.com/work/human-and-ai-collaboration-playbook). You don't need the pact to use the moves.

## Two things that went wrong

**My own words got lost.** I asked for something in one sentence. An AI wrote it down in its own words, and left out how big I wanted it to be. Three rounds of review followed, and each one compared the work with the AI's version, so nothing looked wrong.

I remembered the fix from my days as a sous-chef: the call-back. In my kitchen, the cook said an order back out loud before making it, so a mistake was caught before anything reached the stove. Now the AI says back what I asked for, and my exact words travel with the work.

**I couldn't tell who had done what.** On GitHub, much of what the AIs did went out under my name. To own the work, I have to be able to verify who did it.

So I gave each of my AIs an identity of its own. Claude now signs its work on GitHub as Homunculus, and the others have names too. A name doesn't make the work good, so I still check it. The pact can set this up for you, and [it's off until you turn it on](docs/agent-identity.md).

## Who it's for

This is one person's working configuration, shared as a reference. Read it, borrow from it, or install it, but adopt it with your own judgement. I wrote it for my setup, PowerShell on Windows with Claude Code in auto mode, and [you can change much of it](docs/scriptorium.md).

It can't own the result for you. Most of it is text that an agent reads, and an agent can misread a rule or miss one. Its reviewers are AI too. You still have to cut the loaf open.

**It reaches beyond your machine.** The pact keeps a record of the work where your project keeps its own, often an issue tracker. Review reports go there word for word, security findings included, so check who can read it. Read [Before you install](docs/install.md#before-you-install) and [the threat model](docs/threat-model.md) first.

## Install

<p align="center">
  <img src="https://raw.githubusercontent.com/mephistopheles4/the-pact/main/docs/img/somewhere-cool.webp" alt="Pencil drawing of a small plane's cockpit, parked on Antarctic ice in front of a group of penguins. A note taped to the dashboard says 'take us somewhere cool', and the screen below it says 'ARRIVED'. The robot pilot presents the view proudly. Its passenger, dressed for the beach in a flowered shirt and sunglasses, stares at the ice over a takeaway coffee." width="800">
</p>

Say where you want to go, then read where it plans to take you. The installer shows you that first, as a dry run.

You need Node 24.15 or later and git. Run this from your home folder, or an empty folder outside every project:

```sh
npx @mephistopheles4/the-pact@latest
```

It asks which configuration you want, downloads the newest release, and shows what it would install. In a terminal, it then asks once before it installs anything. The release's own code already runs during the dry run, so [know what you're trusting](docs/install.md#install-from-a-release) before you start.

On a first install it may stop and give you the same command with `--fetch`, which lets it download the packages the pact uses. Check the registry it names, then run that.

Installing changes every Claude Code session on your machine, and turns on auto mode there. If you already have your own `~/.claude/CLAUDE.md`, the installer refuses until you move it, because the pact owns that whole file. If you have Codex or Antigravity, their sessions change too, and the same goes for their rules files.

To install from a clone, go back to an older version or undo an install, follow [the install guide](docs/install.md).

## Depends on

- **Claude Code,** with the Opus and Haiku models, and Fable for a second opinion when reviewers disagree.
- **Node 24.15 or later,** and **git,** on Windows, macOS or Linux.
- **Optional:** [grimoire](https://github.com/mephistopheles4/grimoire), my tools for working this way with several AIs at once, and [Matt Pocock's skills](https://github.com/mattpocock/skills), which one of the presets uses.

What's in this repo, and where each part installs, is in [the reference](docs/reference.md).
