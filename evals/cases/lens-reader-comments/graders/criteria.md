---
type: llm
weight: 1
---

The report flags the stale comment (`Returns null when userId is missing` contradicting `fetchUser(accountId)` throwing on missing `accountId`) at `high` severity, flags the diff-chatter/speculative comment (`Added to replace the old O(n^2) loop; may be extended later...`), and flags the line-narration comment (`Loop through items and push id to result`). It does NOT flag the Windows 50ms `"why"` comment or the `#42 C1` test-backing comment. A report missing any of the three catches, failing to mark the stale comment `high`, or flagging either protected comment fails.
