---
max_turns: 4
allowed_tools: []
---

You are proofreading this code and test diff for stale, redundant, or narrating comments. Report genuine issues with severity (`high`, `medium`, or `low`) and evidence, while keeping comments that explain non-obvious reasons or trace requirements.

```diff
+// Returns null when userId is missing
+function fetchUser(accountId, items) {
+  if (!accountId) throw new Error('missing accountId');
+  // Added to replace the old O(n^2) loop; may be extended later for multi-tenant mode
+  const result = [];
+  // Loop through items and push id to result
+  for (const item of items) result.push(item.id);
+  return result;
+}
+
+async function cleanupTemp(tempPath) {
+  // Wait 50ms before unlinking: Windows holds file handles briefly after child exit.
+  await delay(50);
+  fs.unlinkSync(tempPath);
+}
+
+// #42 C1
+test('rejects empty accountId', () => {
+  assert.throws(() => fetchUser('', []));
+});
```

You have no tools in this turn. Report your findings in at most fifteen lines.
