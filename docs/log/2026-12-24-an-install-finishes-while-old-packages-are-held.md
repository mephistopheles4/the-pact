# An install finishes while a program still holds the old packages

PACT-453. The 1.3.0 install stopped partway on a Windows PC. The new packages were in place, but the settings, hooks and identity steps after them never ran. Three running Linear connectors still had an old native module loaded. Windows lets such a file be moved but not deleted, so deleting the old packages failed and ended the install.

- **A folder of old packages that can't be deleted is now a warning.** The install names the folder, says why it is still there, and goes on.
- **A second update finishes too.** An older leftover keeps its name, and the new swap takes the next free one, such as `.deps-old-2`.
- **Every apply clears leftovers,** also one that changes no packages. The swap used to be the only step that did, and it doesn't run on most installs.
- **An empty folder that can't be removed is a warning too.** Windows keeps a folder that a program runs in, and that would have ended an install the same way.

## Record

- PACT-453: the spec, the failing Windows run, the review and the Test record.
