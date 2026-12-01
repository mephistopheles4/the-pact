------------------------------- MODULE clef --------------------------------
EXTENDS Naturals, FiniteSets

CONSTANT WaitForExit

VARIABLES phase, lock, previous, recorded, replacement, published
vars == <<phase, lock, previous, recorded, replacement, published>>
Callers == 1..2

Init ==
    /\ phase = [c \in Callers |-> "check"]
    /\ lock = 0
    /\ previous = "loading"
    /\ recorded = TRUE
    /\ replacement = {}
    /\ published = {}

Check(c) ==
    /\ phase[c] = "check"
    /\ phase' = [phase EXCEPT ![c] = IF published = {} THEN "take lock" ELSE "done"]
    /\ UNCHANGED <<lock, previous, recorded, replacement, published>>

TakeLock(c) ==
    /\ phase[c] = "take lock"
    /\ IF lock = 0
       THEN /\ lock' = c
            /\ phase' = [phase EXCEPT ![c] = "recheck"]
       ELSE /\ UNCHANGED lock
            /\ phase' = [phase EXCEPT ![c] = "done"]
    /\ UNCHANGED <<previous, recorded, replacement, published>>

Recheck(c) ==
    /\ phase[c] = "recheck"
    /\ IF published = {}
       THEN /\ phase' = [phase EXCEPT ![c] = "sweep"]
            /\ UNCHANGED lock
       ELSE /\ phase' = [phase EXCEPT ![c] = "done"]
            /\ lock' = 0
    /\ UNCHANGED <<previous, recorded, replacement, published>>

PreviousReady ==
    /\ previous = "loading"
    /\ previous' = "ready"
    /\ UNCHANGED <<phase, lock, recorded, replacement, published>>

StopRequested(c) ==
    /\ phase[c] = "sweep"
    /\ recorded
    /\ previous = "ready"
    /\ previous' = "stopping"
    /\ recorded' = WaitForExit
    /\ phase' = [phase EXCEPT ![c] = IF WaitForExit THEN "confirm exit" ELSE "launch"]
    /\ UNCHANGED <<lock, replacement, published>>

PreviousExited ==
    /\ previous = "stopping"
    /\ previous' = "gone"
    /\ UNCHANGED <<phase, lock, recorded, replacement, published>>

CautiousTimeout(c) ==
    /\ CASE phase[c] = "sweep" -> previous = "loading" \/ (recorded /\ previous = "stopping")
          [] phase[c] = "confirm exit" -> previous = "stopping"
          [] OTHER -> FALSE
    /\ phase' = [phase EXCEPT ![c] = "done"]
    /\ lock' = 0
    /\ UNCHANGED <<previous, recorded, replacement, published>>

ClearRecord(c) ==
    /\ phase[c] \in {"sweep", "confirm exit"}
    /\ previous = "gone"
    /\ recorded' = FALSE
    /\ phase' = [phase EXCEPT ![c] = "launch"]
    /\ UNCHANGED <<lock, previous, replacement, published>>

Launch(c) ==
    /\ phase[c] = "launch"
    /\ replacement' = replacement \cup {c}
    /\ phase' = [phase EXCEPT ![c] = "publish"]
    /\ UNCHANGED <<lock, previous, recorded, published>>

Publish(c) ==
    /\ phase[c] = "publish"
    /\ published' = published \cup {c}
    /\ phase' = [phase EXCEPT ![c] = "done"]
    /\ lock' = 0
    /\ UNCHANGED <<previous, recorded, replacement>>

Next ==
    \/ PreviousReady \/ PreviousExited
    \/ \E c \in Callers :
          Check(c) \/ TakeLock(c) \/ Recheck(c) \/ StopRequested(c)
          \/ CautiousTimeout(c) \/ ClearRecord(c) \/ Launch(c) \/ Publish(c)

Spec == Init /\ [][Next]_vars

NoOverlappingServers ==
    Cardinality(replacement) + (IF previous = "gone" THEN 0 ELSE 1) <= 1

NoReplacement == replacement = {}

=============================================================================
