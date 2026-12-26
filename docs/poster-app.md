# The poster as an agent app

With the agent-identity switch on and an app pinned in `~/.pact/github.json`
([agent-identity](agent-identity.md)), the poster is in **app mode**: every post
and edit goes out as the bot of the pinned app whose bot login is the post's
`as`, through gh-app-auth's `exec` ([its rights](#what-changes-in-app-mode)); a
post that names no pinned bot is refused. With no pin, or no app in it, the
poster is as [poster.md](poster.md) says, posting as your `gh` login, and none
of this applies: a checkout's copy, with the switch off, stays yours. A
`github.json` that isn't the pinned shape stops the run (`pin/check`) and never
reads as owner mode.

The poster reads the pin in the `.pact` folder it is installed in, the one the
install wrote, never a folder a variable names. A pin found only under another
home folder the account goes by stops the run (`pin/check`, `pin/elsewhere`).

## What changes in app mode

- **`as` is required** and must be a pinned bot's login, matched exactly (`as/not-app`, told with the
  other content refusals, so a dry run shows it).
- **The app's config is checked on every run,** before anything is sent: the
  provider's gh-app-auth config must exist, and `list` under it must show
  exactly one app, the pin's by app id. A check that fails or can't run ends
  `REFUSED pin/check pin`. The app is checked against GitHub by the install; the
  poster doesn't call GitHub for that.
- **The programs are the install's.** The poster runs gh-app-auth and gh by
  the absolute paths the install recorded under `programs` in
  `~/.pact/identity.json`, never by name, and only as regular files. A record
  that is missing, or names anything else, ends `REFUSED pin/programs pin`.
- Each stop carries one `NOTE:` line naming only the check's fixed id, then a
  `NEXT:` line saying what to do instead. Nothing is sent, and nothing falls
  back to your login.
- **The write runs as the app.** The POST or PATCH runs as
  `<gh-app-auth> exec --repo github.com/<owner>/<repo> -- <gh> …`, with the
  provider's config named (Antigravity's is gh-app-auth's default), the pact's
  placeholder gh config folder and the four token keys empty, so a gh run with
  no token finds no login. On a repo the app isn't installed on, it fails.
- **Reads stay yours.** The repo read, the item an edit reads, a tracker comment
  and every read-back run on your `gh` login, through the recorded gh, with the
  token variables stripped.
- **An edit takes any pinned app's item.** `edit/author` passes an item the bot
  wrote, or one whose author has the login and the account id of another app in
  the pin. An item by the owner, by anyone else, or by an app that isn't pinned
  is refused. The read-back expects the item's own author, which an edit doesn't
  change ([ADR 0244](adr/0244-any-of-the-owners-apps-edits-what-another-posted.md)).
- **Which login each check compares.** `as` and a new post's read-back author are
  the bot. `post/tracker` compares with the pin's person, else its owner, so
  a tracker comment the app wrote is refused when quoted as the owner's.
- **With a person pinned,** where [an organization owns the
  app](agent-identity.md#an-organizations-app), `post/tracker` and
  `edit/confirm` also ask that the comment's author id is the person's and that
  GitHub doesn't show the comment as edited, since colleagues can edit it. The way out of an
  edited one is a new comment.
- **Whose repo.** The poster refuses no owner; `owner/github` only notices a
  repo whose owner changed. GitHub decides where the app works: gh-app-auth asks
  it for the repo's installation on every call, so a post to a repo the app isn't
  installed on fails and nothing is posted. The poster can't tell that failure
  from an unclear answer, so its `NEXT:` line says the post may have landed.
- **The token's rights** are the app's: every permission it holds, on every
  repo its installation covers. The poster never sees the token.
- **A dry run** still checks `as`, reads nothing, and says
  `dry-run: the app's config check did not run`.

## Decisions from chat

A `decision` whose passages are all `chat` opens `Heard in chat by <signer>.`,
never `Owner decision, from chat.`, so the record never shows the owner's mark
under the bot. That line is an owned line in either mode (a `body_file` can't
hold it: `post/owned-line`), and an item that holds one isn't edited
(`edit/decision`).

`edit/confirm` accepts a decision by the pin's owner with the owner's mark, or by
the bot with a `Heard in chat by <label>.` line naming its own signature label;
a mark under the other author, or naming another label, is refused. With a
person pinned, only that person's own unedited comment moves a read-back from
`pending`, since the organization's owners can write as the bot. A read-back
confirmed only in chat then stays `pending`, which holds up no work. `where` is
then `intent.comment (person)` for another author, `intent.comment (edited)` for
an edited comment and `intent.comment (form)` for one that isn't a whole
decision on the item; an edited quote is `post/tracker` at
`quote[n].comment (edited)`.

## Rule ids

| Rule | Refused when |
| --- | --- |
| `as/not-app` | `as` is missing or isn't the app's bot login |
| `pin/check` | `github.json` isn't the pinned shape, sits only under another home, or the app's gh-app-auth config is missing or doesn't match the pin |
| `pin/programs` | the install's record of gh and gh-app-auth is missing, or names a path that isn't a regular file |

Every one ends exit 2 with nothing sent, as in [poster.md](poster.md).
