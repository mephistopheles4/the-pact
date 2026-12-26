# Any of the owner's apps edits what another posted

PACT-493. With an agent app pinned, the poster edits an item that any app in `~/.pact/github.json` wrote, not only the one it posts as. Amends [ADR 0120](0120-the-poster-edits-signed-posts.md), [ADR 0144](0144-the-status-comment-and-pull-request-bodies-are-signed-by-item.md) and [ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md).

## Decision

- **`edit/author` takes the owner's other pinned apps,** on all four edit surfaces, matched by login and account id. An item by the owner, by anyone else or by an app that isn't pinned is refused, and read no further.
- **Every other check of an edit stays:** the target, the signature, the time it was read, the decision mark, the owner's quoted words and the content scan.
- **The read-back expects the author the item had,** since an edit doesn't change it.
- **A session puts a missing signature line on itself,** through `gh app-auth exec`, when one of the owner's apps posted the item. The fix still goes through the poster. It moves text someone added by hand below the owner's words the same way. No `NEXT:` line hands the owner an edit a session can make.

## Why

- Codex opened a pull request and reached its usage limit. The Antigravity session that took over was refused one line of its body, and the poster sent the work to the owner. The owner: "nothing is safer about this right now", "can we fix it please?"
- `posting.md` signs a pull request and a status comment by item so that any session can edit them ([ADR 0144](0144-the-status-comment-and-pull-request-bodies-are-signed-by-item.md)). The author check broke that promise as soon as each harness had its own app.
- No app's text counts as the owner's word ([ADR 0163](0163-an-agent-apps-text-is-data-and-its-prs-count.md)), so an edit by a second app moves nothing that counted.

## What it costs

- **A steered session in one harness can change what another harness's app posted,** where before it could change only its own app's posts through the poster. It could already do so through `gh app-auth exec`, since GitHub lets an app with write access edit others' text. GitHub's edit history shows which app edited. Such an edit can also move a read-back, on a decision the editing app posted.
- **Nothing holds the body during a step outside the poster.** While a session adds the signature line or moves hand-added text, no check compares the owner's quoted words or the time the item was read, and the poster then takes the item as it stands. So `posting.md` has the session read the body right before it sends it, and change nothing else. The owner typed these before.

## Not taken

- **Dropping `edit/unsigned` for an item an app wrote.** The signature is still what tells one session's post from another's.
- **Another app's decision as the ground for a read-back.** `edit/confirm` still takes only the editing app's own decision, or the owner's.
- **A setting for it.** The owner asked for less work, not a choice to make.

## How this was decided

- **2026-12-26.** On the owner's word in the lead's chat, relayed by the lead.
