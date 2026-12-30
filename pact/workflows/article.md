# Article

When to use: An article, essay or longer blog post under its writer's name, new or reworked; not social posts, sales pages or documentation.

> Read `~/.pact/work.md` first: its rules hold in every workflow.

## Stages

- **Listen**: What the writer wants to say, to whom, what someone who disagrees would tell them, and the sources they start from. How they sound comes from their own words.
- **Outline**: The point, one idea per section, the example that carries it, the source for each claim, and where a picture helps. One phone screen, and the writer sees it before the draft. For a piece that exists: what stays, and what would go.
- **Draft**: The whole text in the writer's voice. Check its structure, then its sentences, then its claims against their sources, then the page, all before the writer reads it.
- **React**: The writer reads the whole page and says what bothers them. Fix it here, as "When the writer has comments" says, until they say it is right.
- **Publish**: Once the text is settled: title, description, sharing picture, then any translation, then any recording. Check again for private details. Ask the writer before this article goes live.

**Sensitive work:** auth, crypto and data migrations, and any label under "Sensitive work" in the project's instructions. It means work directly on them, not work that only touches them. When the work matches, say which label and why in the tier proposal, and recommend the sensitive route, at the Thorough tier.

| Stage | Quick | Standard | Thorough | Sensitive route | Lenses offered, and when | Skills, and when | Other ways out |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Listen | what they already said | the questions below that they have not answered | as Standard, plus what they have said on it before | use Software Delivery for that part | none | `cw-interview`: offered, when the writer has an idea but hasn't talked it through | |
| Outline | skipped | one phone screen, each claim with a source you read | as Standard, plus what each source can't show | use Software Delivery for that part | none | `cw-outline`: offered, when the order is unclear; `impeccable`'s `shape` command: offered, when it isn't clear where a picture or pull quote goes | back to Listen when the point or the example doesn't hold |
| Draft | the passage, and its claims checked | the article, each claim checked by a fresh agent | as Standard, for a long piece or one with many sources | use Software Delivery for that part | `reader-lens`: every full draft, after its last edit; `adversarial-lens`, `data-lens`: once, when the change matches the list and the sensitive route wasn't taken | `cw-draft`: offered, when there is no draft yet; `cw-dev-edit`: used, on every full draft, before its sentences; `humanizer`: used, on the text you wrote, never on the writer's own sentences; `impeccable`'s `polish` command: used, on the first real page, once the words are checked; `impeccable`'s `layout` command: offered, when order or spacing looks wrong; `impeccable`'s `typeset` command: offered, when type size or line length looks wrong; `impeccable`'s `adapt` command: offered, when something breaks on a phone | back to Outline when a source doesn't hold and the point rests on it |
| React | the passage, in its place on the page | the real page, phone and desktop | as Standard | use Software Delivery for that part | `reader-lens`: several comments fixed at once, after the last edit | `cw-dev-edit`: used, on several comments: the whole page, before the fix; `cw-line-edit`: used, on several comments: the passages that changed; `cw-ai-check`: used, on several comments, last: the text against its sources; `humanizer`: used, on several comments, when `cw-line-edit` isn't installed: the passages that changed; `cw-final-pass`: offered, when the writer says it is right; what it finds goes to them, not into the text | back to Outline when the writer says the point itself has changed |
| Publish | you prepare it; it goes live on the writer's yes | you prepare it; it goes live on the writer's yes | you prepare it; it goes live on the writer's yes, each language read by someone who speaks it | use Software Delivery for that part | none | `seo-audit`: offered, for the title and description; `pr`: used, when the site ships by pull request | back to React when the text changes after this; then redo its translations and recordings; back to Listen when the next article starts |

## Start from what the article says

"The writer" is the person whose name goes on the article; "you" are the agent.
Start from their point, in their voice. A guide, a skill or the layout file
(`~/.pact/references/article-layout.md`) is for looking up what to do when
something isn't working, never a reason to change what works. The failure this
prevents: an agent swapped an opening that made the writer's point for a story,
because guides like stories.

## Listen: the questions

Ask one at a time, all before the outline, and skip any they have answered:

1. What are you starting from: sources, notes, an older piece?
2. What do you want to say, and to whom?
3. What would someone who disagrees tell you?
4. What should a reader do or feel at the end?
5. What must stay private?

Learn how they sound from what they said or wrote themselves; a text an agent
drafted is no sample. If they want a page on their voice, keep it private and
out of the article's repository.

## Whose words win

- **The writer's own sentence stays,** even when a lens or a skill would change
  it. Offer the change, and say what it does for the reader.
- **A fact is the exception.** When a source doesn't support their line, say so
  and offer one it does.
- **Their life, work and opinions** go in only if they said it.
- **Keep one list,** outside the article: their sentences, the points they
  settled, and each thought you added. Give it to every skill and agent that
  edits, check it after every edit, and show the writer what you added.
- **Cut your own line** when this reader doesn't need it. When it is theirs,
  offer the cut.
- **Examples** are everyday things, from the writer where you can.

## A piece that already exists

- Name what isn't working for the reader, change that, and leave the rest.
- Before you cut a part, ask the writer: "These parts would go. Do you want to
  keep any?" A list of cuts in a report is not asking.
- Use the pictures they have before you make one.

## Claims

- Read the whole source, not its abstract or a summary. When you can't open it,
  or a correction to it, leave the claim out and tell the writer. When the line is
  theirs, offer the cut.
- Before you write that nobody has covered an idea, search for it by its general
  name too, the one people outside this field use.
- A fresh agent that didn't write the text checks each claim against its source.
  Where the app has no subagents, a new session does it. After comments, it
  checks the claims that changed.

## Before the writer reads it

- Give a fresh agent only the opening, and ask what the piece will say. If it
  can't tell, fix the opening.
- Look at the real page on a phone and a desktop. One browser is enough: a page's
  design has its own checks, in the Website playbook. With no page, use a preview,
  or the document they will send.
- When a part isn't working (the opening, a long section, a picture, a pull
  quote, the ending), look it up in `~/.pact/references/article-layout.md`.

## When the writer has comments

Once they have read a full draft, a comment is a correction: the stages don't
start again, unless the writer says the point itself has changed.

- **Several comments,** one that needs more than a few agreed words, or a new
  passage in a finished piece: this is what the table calls several comments.
  Read all of them, then the whole page, before you change anything. Fix them as
  one piece, with the joins around each change. Edit the sentences that changed,
  check their claims, and read the whole page again. Then answer each comment:
  what changed, or why it didn't.
- **A small fix:** agree the exact words with the writer first and put them in as
  agreed. Check the claim if there is one, and look for leftovers of the old
  wording. A skill may report on agreed words, never change them.
- **They needn't know the technical word.** The layout file's last table goes
  from what they say, such as "I got lost", to what to look for.

## With the skills

- **Used means run it.** Reading its rules doesn't count. When one isn't
  installed, do that step yourself, in the same place, and say so in one line.
- Pass on the answers you have, so the writer isn't asked twice, and show them
  what a skill changed.
- Words come first, then the look. Keep `impeccable`'s `clarify` and `distill`
  commands off the article: they rewrite its text.
- The page's own design goes through the Website playbook, and a post about the
  article through Social Media Post.

## Optional skill packs

- EveryInc/compound-writing (`cw-interview`, `cw-outline`, `cw-draft`, `cw-dev-edit`, `cw-line-edit`, `cw-ai-check`, `cw-final-pass`, optional)
- `humanizer` (optional)
- pbakaus/impeccable (`impeccable`, optional)
- coreyhaines31/marketingskills (`seo-audit`, optional)
