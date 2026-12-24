# A slow folder grant can be run again

PACT-444. On Windows, an install with Antigravity gives its sandbox read access to the Node folder with `icacls`, which had 15 seconds. One CI run was cut off there, most likely by that limit, and the install ended by telling the person to stop.

- **Measured** on six of CI's Windows runners, with 1,995 files in the Node folder: 0.17 to 0.66 s when idle. While the suite ran, 1,520 grants on a copy of the folder took 0.76 s at most. So the limit wasn't close to normal use, and what held up that one grant is not known. Of 37 recent Windows jobs, one was cut off.
- **The limit is 60 seconds now,** which leaves room for a stall and for a Node folder that holds many global packages. The other `icacls` call only reads one folder and keeps its 15.
- **The refusal says the time ran out,** and its `NEXT` line sends the person to a second run. Every other refusal after the first write still says to stop and tell the owner. A second cut-off is for the owner too.
- **A second run finishes the work.** `icacls` marks the files first and the folder last, so a folder it didn't finish still counts as one to grant. Three grants stopped partway, on a folder of 6,000 files, left it that way each time.

## Record

- PACT-444: the review rounds and the Test record.
