------------------------------ MODULE cleaner ------------------------------
EXTENDS Naturals

CONSTANTS SecondRead, WaitForExit

VARIABLES trees, target, firstRead, cleaner
vars == <<trees, target, firstRead, cleaner>>
Worktrees == 1..2
SessionLock(t) == IF t = 1 THEN "session-1" ELSE "session-2"

\* Session t has fixed cwd t. A changed pair represents a changed observed
\* job or pid. pidAlive still tracks the pid from the first read.
InitialTree(t) ==
    [phase |-> "finished", pair |-> "original", statusFile |-> TRUE,
     pidAlive |-> TRUE, dirty |-> FALSE, lock |-> SessionLock(t), folder |-> TRUE]

Init ==
    /\ trees \in { [t \in Worktrees |-> InitialTree(t)],
                   [t \in Worktrees |-> [InitialTree(t) EXCEPT !.lock = "none"]],
                   [t \in Worktrees |-> [InitialTree(t) EXCEPT !.lock = "other"]],
                   [t \in Worktrees |-> [InitialTree(t) EXCEPT !.dirty = TRUE]] }
    /\ target \in Worktrees
    /\ firstRead = trees[target]
    /\ cleaner = [step |-> "yes", secondPhase |-> "unread", secondPair |-> "unread",
                   stopSent |-> FALSE, stopReachedLive |-> FALSE, lifted |-> FALSE,
                   gitResult |-> "untried", relock |-> "untried",
                   reportedRelockFailure |-> FALSE, branchDeleted |-> FALSE]

Tree == trees[target]

Update(t, newTree, newCleaner) ==
    /\ trees' = [trees EXCEPT ![t] = newTree]
    /\ cleaner' = newCleaner
    /\ UNCHANGED <<target, firstRead>>

Advance(step) == Update(target, Tree, [cleaner EXCEPT !.step = step])

Resume(t) ==
    /\ trees[t].phase = "finished"
    /\ Update(t, [trees[t] EXCEPT !.phase = "live"], cleaner)

Finish(t) ==
    /\ trees[t].phase = "live"
    /\ Update(t, [trees[t] EXCEPT !.phase = "finished"], cleaner)

ChangePair(t) ==
    /\ trees[t].phase \in {"live", "finished"}
    /\ trees[t].pair = "original"
    /\ Update(t, [trees[t] EXCEPT !.pair = "changed"], cleaner)

WriteFiles(t) ==
    /\ trees[t].phase = "live"
    /\ ~trees[t].dirty
    /\ Update(t, [trees[t] EXCEPT !.dirty = TRUE], cleaner)

OtherLock(t) ==
    /\ trees[t].folder
    /\ trees[t].lock = "none"
    /\ Update(t, [trees[t] EXCEPT !.lock = "other"], cleaner)

\* The status file and process may disappear in either order.
ClearStatus(t) ==
    /\ trees[t].phase = "stopping"
    /\ trees[t].statusFile
    /\ Update(t, [trees[t] EXCEPT !.statusFile = FALSE,
                   !.phase = IF trees[t].pidAlive THEN "stopping" ELSE "gone"], cleaner)

ExitPid(t) ==
    /\ trees[t].phase = "stopping"
    /\ trees[t].pidAlive
    /\ Update(t, [trees[t] EXCEPT !.pidAlive = FALSE,
                   !.phase = IF trees[t].statusFile THEN "stopping" ELSE "gone"], cleaner)

YesCheck ==
    /\ cleaner.step = "yes"
    /\ Advance(IF firstRead.dirty \/ firstRead.lock = "other" THEN "done"
                ELSE IF SecondRead THEN "reread" ELSE "stop")

ReadAgain ==
    /\ cleaner.step = "reread"
    /\ IF Tree.phase = "finished" /\ Tree.pair = firstRead.pair
       THEN Update(target, Tree,
                   [cleaner EXCEPT !.step = "stop", !.secondPhase = Tree.phase,
                                    !.secondPair = Tree.pair])
       ELSE Advance("done")

Stop(returned) ==
    /\ cleaner.step = "stop"
    /\ Update(target,
              IF returned THEN [Tree EXCEPT !.phase = "stopping"] ELSE Tree,
              [cleaner EXCEPT !.stopSent = TRUE, !.stopReachedLive = (Tree.phase = "live"),
                               !.step = IF ~returned THEN "done"
                                        ELSE IF WaitForExit THEN "wait" ELSE "unlock"])

Wait ==
    /\ cleaner.step = "wait"
    /\ IF ~Tree.statusFile /\ ~Tree.pidAlive THEN Advance("unlock")
       ELSE Advance("done") \* Wait timed out, keeping the folder and lock.

Unlock ==
    /\ cleaner.step = "unlock"
    /\ IF firstRead.lock = SessionLock(target)
       THEN \/ Update(target, [Tree EXCEPT !.lock = "none"],
                        [cleaner EXCEPT !.step = "remove", !.lifted = TRUE])
            \/ Advance("done") \* Git refused to unlock.
       ELSE Advance("remove")

Remove ==
    /\ cleaner.step = "remove"
    /\ \/ Update(target, Tree,
                 [cleaner EXCEPT !.gitResult = "refused",
                                  !.step = IF cleaner.lifted THEN "relock" ELSE "done"])
       \/ /\ Tree.lock = "none" /\ ~Tree.dirty
          /\ \/ Update(target, [Tree EXCEPT !.folder = FALSE],
                        [cleaner EXCEPT !.gitResult = "ok", !.step = "branch"])
             \/ Update(target, Tree,
                        [cleaner EXCEPT !.gitResult = "ok", !.step = "done"])

Relock ==
    /\ cleaner.step = "relock"
    /\ \/ /\ Tree.lock = "none"
          /\ Update(target, [Tree EXCEPT !.lock = firstRead.lock],
                    [cleaner EXCEPT !.step = "done", !.relock = "restored"])
       \/ Update(target, Tree,
                 [cleaner EXCEPT !.step = "done", !.relock = "failed",
                                  !.reportedRelockFailure = TRUE])

DeleteBranch(deleted) ==
    /\ cleaner.step = "branch"
    /\ Update(target, Tree,
              [cleaner EXCEPT !.step = "done", !.branchDeleted = deleted])

Next ==
    \/ \E t \in Worktrees :
          Resume(t) \/ Finish(t) \/ ChangePair(t) \/ WriteFiles(t) \/ OtherLock(t)
          \/ ClearStatus(t) \/ ExitPid(t)
    \/ YesCheck \/ ReadAgain \/ Stop(TRUE) \/ Stop(FALSE) \/ Wait
    \/ Unlock \/ Remove \/ Relock \/ DeleteBranch(TRUE) \/ DeleteBranch(FALSE)

Spec == Init /\ [][Next]_vars

NoRemoveWhileHeld ==
    \A t \in Worktrees : ~trees[t].folder => trees[t].phase \notin {"live", "stopping"}

StopAfterSameRead ==
    cleaner.stopSent =>
        cleaner.secondPhase = "finished" /\ cleaner.secondPair = firstRead.pair

BranchAfterFolder ==
    cleaner.branchDeleted => ~Tree.folder /\ cleaner.gitResult = "ok"

LockPutBack ==
    (cleaner.step = "done" /\ cleaner.gitResult = "refused" /\ cleaner.lifted) =>
        \/ (cleaner.relock = "restored" /\ Tree.lock = firstRead.lock)
        \/ (cleaner.relock = "failed" /\ cleaner.reportedRelockFailure)

NoStopOfLive == ~cleaner.stopReachedLive
NoneRemoved == \A t \in Worktrees : trees[t].folder

=============================================================================
