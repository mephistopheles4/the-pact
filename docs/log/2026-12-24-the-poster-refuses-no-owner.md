# The poster refuses no repository for who owns it

PACT-304. The poster's `owner/repo` refusal goes: it posted only to a repository the `gh` login, or the pinned app's owner, owns. GitHub decides now, by what the login or the app may write to.

- **`owner/github` stays, for a renamed or moved repository.** It compares the owner GitHub gives with the owner the post names, capitals aside, where it compared with the login or the pinned owner's id.
- **`owner/head` stays as it was.** A pull request's branch sits in the post's own repository.
- **As the app, another account's repository still can't be reached.** gh-app-auth has a credential only for the pinned owner's repositories, since the install allows its config that one pattern. The post fails there and nothing falls back to the owner's login. A second change on PACT-304 lets the config name more accounts.
- **`posting.md`** no longer says the repository must be one the login owns.

## Record

- PACT-304: the owner's decision, the review rounds and the Test record.
