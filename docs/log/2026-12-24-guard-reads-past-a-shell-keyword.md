# The guard reads a command's program after a shell keyword

PACT-433. The guard finds the program a command runs before it matches the rows that name one. It now steps past a shell keyword that a command follows, such as `if`, `then` or `do`, and reads the program after it, in all three apps.

- **Only the words a command follows.** After `for`, `case`, `select` and `function` comes a name, so the guard doesn't step past those: a loop variable named like a guarded program passes.
- **Signet's name rows keep their own, wider step.** They pass over every shell keyword, as before, so they refuse what they refused.

## Record

- PACT-433: the plan, the review rounds and the Test record.
