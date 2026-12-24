# A reset time that moves by seconds is the same window

PACT-442. Past the pause line, the usage hook tells a session once per window. It knew a window by its exact reset time, and Codex moves that time by a few seconds between replies. So a Codex session could hear the same note after one tool call and the next.

- **Seen in real sessions.** On one PC, 46 Codex session files held reset times. In 18 of them the time moved, each time by 1 to 5 seconds.
- **The hook now allows ten minutes.** A reset time within ten minutes of the one the session heard is the same window. Two windows are hours apart, so the next one is still heard.

## Record

- PACT-442: the counts, the review and the Test record.
