---------------------------- MODULE MissionSA ----------------------------
(**
 * A reduced, executable TLA+ model of src/mission.js at HEAD 65ec6fc.
 *
 * Scope and abstractions are documented in formal/README.md.  In particular,
 * this is a bounded model: MaxLedger, MaxVersion, and MaxSeq are constants,
 * not the production limits.  Random UUIDs and wall-clock timestamps are
 * omitted; the only clock-like value retained is the monotone input id.
 *)
EXTENDS Integers, Sequences

CONSTANTS
    MaxLedger,
    MaxVersion,
    MaxSeq

\* MaxLedger: production is 32, separately for each confirmed/uncertain list.
\* MaxVersion: bound for the objective version (production is unbounded).
\* MaxSeq: shared bound for input-token ids and completed goal receipts.

Statuses == {"active", "paused", "completed", "failed", "cancelled"}
AckResults == {"dispatched-true", "dispatched-false", "no-result"}
ResultStatuses == {"matched", "dispatched", "unverified"}

VARIABLES
    status, version, seq, approval, taskGrant, oneShot,
    requireApproval, uncertain, confirmed, outcomeStatus

vars == <<status, version, seq, approval, taskGrant, oneShot,
          requireApproval, uncertain, confirmed, outcomeStatus>>

NoApproval == [kind |-> "none", atVersion |-> 0, granted |-> FALSE]
Token(id, v, st) == [id |-> id, ver |-> v, state |-> st]
Receipt(id, v, kind) == [id |-> id, ver |-> v, kind |-> kind]

Clip(s) ==
    IF Len(s) <= MaxLedger THEN s
    ELSE SubSeq(s, Len(s) - MaxLedger + 1, Len(s))

AppendClip(s, x) == Clip(Append(s, x))

(****************************** INITIAL STATE ******************************)

Init ==
    /\ status = "active"
    /\ version = 1
    /\ seq = 0
    /\ approval = NoApproval
    /\ taskGrant = 0
    /\ oneShot = 0
    /\ requireApproval = TRUE
    /\ uncertain = <<>>
    /\ confirmed = <<>>
    /\ outcomeStatus = "none"

(*************************** APPROVALS AND GRANTS ***************************)

RequestTask ==
    /\ status = "active"
    /\ approval' = [kind |-> "task", atVersion |-> version, granted |-> FALSE]
    /\ oneShot' = 0
    /\ UNCHANGED <<status, version, seq, taskGrant, requireApproval,
                   uncertain, confirmed, outcomeStatus>>

RequestAction ==
    /\ status = "active"
    /\ approval' = [kind |-> "action", atVersion |-> version, granted |-> FALSE]
    /\ oneShot' = 0
    /\ UNCHANGED <<status, version, seq, taskGrant, requireApproval,
                   uncertain, confirmed, outcomeStatus>>

GrantTask ==
    /\ status = "active"
    /\ approval.kind = "task"
    /\ approval.atVersion = version
    /\ ~approval.granted
    /\ approval' = [approval EXCEPT !.granted = TRUE]
    /\ taskGrant' = version
    /\ UNCHANGED <<status, version, seq, oneShot, requireApproval,
                   uncertain, confirmed, outcomeStatus>>

GrantAction ==
    /\ status = "active"
    /\ approval.kind = "action"
    /\ approval.atVersion = version
    /\ ~approval.granted
    /\ approval' = NoApproval
    /\ oneShot' = version
    /\ UNCHANGED <<status, version, seq, taskGrant, requireApproval,
                   uncertain, confirmed, outcomeStatus>>

SetRequirement(required) ==
    /\ required \in BOOLEAN
    /\ required /= requireApproval
    /\ requireApproval' = required
    /\ UNCHANGED <<status, version, seq, approval, taskGrant, oneShot,
                   uncertain, confirmed, outcomeStatus>>

(********************************* BEFORE **********************************)

ProofAvailable ==
    (approval.granted /\ approval.atVersion = version)
    \/ taskGrant = version
    \/ oneShot = version

CanIssue ==
    status = "active"
    /\ seq < MaxSeq
    /\ (ProofAvailable \/ ~requireApproval)

BeforeInput ==
    /\ CanIssue
    /\ seq' = seq + 1
    /\ uncertain' = AppendClip(uncertain, Token(seq + 1, version, "inflight"))
    /\ oneShot' = 0
    /\ requireApproval' = TRUE
    /\ UNCHANGED <<status, version, approval, taskGrant, confirmed, outcomeStatus>>

(********************************** AFTER **********************************)

AckState(tokenVersion, hadError, ack) ==
    IF hadError \/ tokenVersion /= version \/ ack /= "dispatched-true"
    THEN "uncertain" ELSE "acknowledged"

EntryAfter(entry, tokenId, tokenVersion, hadError, ack) ==
    IF entry.id = tokenId /\ entry.ver = tokenVersion
    THEN [entry EXCEPT !.state = AckState(tokenVersion, hadError, ack)]
    ELSE entry

UncertainAfter(tokenId, tokenVersion, hadError, ack) ==
    IF Len(uncertain) = 0 THEN <<>>
    ELSE [i \in 1..Len(uncertain) |->
            EntryAfter(uncertain[i], tokenId, tokenVersion, hadError, ack)]

After ==
    /\ status = "active"
    /\ \E tokenId \in 1..MaxSeq :
       \E tokenVersion \in 1..MaxVersion :
       \E hadError \in BOOLEAN :
       \E ack \in AckResults :
          /\ uncertain' = UncertainAfter(tokenId, tokenVersion, hadError, ack)
          /\ UNCHANGED <<status, version, seq, approval, taskGrant, oneShot,
                         requireApproval, confirmed, outcomeStatus>>

(********************************* CONFIRM *********************************)

VerifiedEntries ==
    SelectSeq(uncertain, LAMBDA e: e.ver = version /\ e.state = "acknowledged")

RemainingEntries ==
    SelectSeq(uncertain, LAMBDA e: ~(e.ver = version /\ e.state = "acknowledged"))

VerifiedReceipts ==
    [i \in 1..Len(VerifiedEntries) |->
        Receipt(VerifiedEntries[i].id, VerifiedEntries[i].ver, "input")]

Confirm ==
    /\ status = "active"
    /\ Len(VerifiedEntries) > 0
    /\ uncertain' = RemainingEntries
    /\ confirmed' = Clip(confirmed \o VerifiedReceipts)
    /\ UNCHANGED <<status, version, seq, approval, taskGrant, oneShot,
                   requireApproval, outcomeStatus>>

(********************************** STEER **********************************)

DowngradeAcknowledged ==
    IF Len(uncertain) = 0 THEN <<>>
    ELSE [i \in 1..Len(uncertain) |->
            IF uncertain[i].state = "acknowledged"
            THEN [uncertain[i] EXCEPT !.state = "uncertain"]
            ELSE uncertain[i]]

Steer ==
    /\ status = "active"
    /\ version < MaxVersion
    /\ version' = version + 1
    /\ uncertain' = DowngradeAcknowledged
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ requireApproval' = TRUE
    /\ UNCHANGED <<status, seq, confirmed, outcomeStatus>>

(********************************** FINISH *********************************)

DowngradeForFailure ==
    IF Len(uncertain) = 0 THEN <<>>
    ELSE [i \in 1..Len(uncertain) |->
            IF uncertain[i].state \in {"inflight", "acknowledged"}
            THEN [uncertain[i] EXCEPT !.state = "uncertain"]
            ELSE uncertain[i]]

FinishMatched ==
    /\ status = "active"
    /\ seq < MaxSeq
    /\ uncertain' = DowngradeForFailure
    /\ status' = "completed"
    /\ seq' = seq + 1
    /\ confirmed' = AppendClip(confirmed, Receipt(seq + 1, version, "goal"))
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ outcomeStatus' = "matched"
    /\ UNCHANGED <<version, requireApproval>>

FinishPaused(resultStatus) ==
    /\ status = "active"
    /\ resultStatus \in {"dispatched", "unverified"}
    /\ uncertain' = DowngradeForFailure
    /\ status' = "paused"
    /\ outcomeStatus' = resultStatus
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ UNCHANGED <<version, seq, requireApproval, confirmed>>

(******************************* FAIL / CANCEL ******************************)

FailFailed ==
    /\ status = "active"
    /\ status' = "failed"
    /\ outcomeStatus' = "failed"
    /\ uncertain' = DowngradeForFailure
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ UNCHANGED <<version, seq, requireApproval, confirmed>>

FailAborted ==
    /\ status = "active"
    /\ status' = "cancelled"
    /\ outcomeStatus' = "cancelled"
    /\ uncertain' = DowngradeForFailure
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ UNCHANGED <<version, seq, requireApproval, confirmed>>

Cancel ==
    /\ status = "active"
    /\ status' = "cancelled"
    /\ outcomeStatus' = "cancelled"
    /\ uncertain' = DowngradeForFailure
    /\ approval' = NoApproval
    /\ taskGrant' = 0
    /\ oneShot' = 0
    /\ UNCHANGED <<version, seq, requireApproval, confirmed>>

(********************************** NEXT ***********************************)

Next ==
    \/ RequestTask
    \/ RequestAction
    \/ GrantTask
    \/ GrantAction
    \/ \E required \in BOOLEAN : SetRequirement(required)
    \/ BeforeInput
    \/ After
    \/ Confirm
    \/ Steer
    \/ FinishMatched
    \/ \E resultStatus \in {"dispatched", "unverified"} : FinishPaused(resultStatus)
    \/ FailFailed
    \/ FailAborted
    \/ Cancel

Spec == Init /\ [][Next]_vars

(****************************** SAFETY PROPERTIES ***************************)

TypeOK ==
    /\ status \in Statuses
    /\ version \in 1..MaxVersion
    /\ seq \in 0..MaxSeq
    /\ approval.kind \in {"none", "task", "action"}
    /\ approval.atVersion \in 0..MaxVersion
    /\ approval.granted \in BOOLEAN
    /\ taskGrant \in 0..MaxVersion
    /\ oneShot \in 0..MaxVersion
    /\ requireApproval \in BOOLEAN
    /\ outcomeStatus \in {"none", "matched", "dispatched", "unverified",
                          "failed", "cancelled"}
    /\ Len(uncertain) <= MaxLedger
    /\ Len(confirmed) <= MaxLedger
    /\ \A i \in 1..Len(uncertain) :
         /\ uncertain[i].id \in 1..MaxSeq
         /\ uncertain[i].ver \in 1..MaxVersion
         /\ uncertain[i].state \in {"inflight", "acknowledged", "uncertain"}
    /\ \A i \in 1..Len(confirmed) :
         /\ confirmed[i].id \in 1..MaxSeq
         /\ confirmed[i].ver \in 1..MaxVersion
         /\ confirmed[i].kind \in {"input", "goal"}

TerminalShape ==
    /\ (status = "active") <=> (outcomeStatus = "none")
    /\ (status = "completed") => (outcomeStatus = "matched")
    /\ (status = "paused") =>
         outcomeStatus \in {"dispatched", "unverified"}
    /\ (status = "failed") => (outcomeStatus = "failed")
    /\ (status = "cancelled") => (outcomeStatus = "cancelled")

TerminalGrantsCleared ==
    /\ (status = "active") \/
       (/\ approval.kind = "none"
        /\ taskGrant = 0
        /\ oneShot = 0)

CompletedOnlyByMatchedFinish ==
    /\ (status = "completed") => (outcomeStatus = "matched")
    /\ (status /= "completed") =>
         (\A i \in 1..Len(confirmed) : confirmed[i].kind /= "goal")
    /\ (status = "completed") =>
         (Len(confirmed) > 0 /\ confirmed[Len(confirmed)].kind = "goal")

GrantsNeverCrossVersions ==
    /\ (taskGrant = 0) \/ (taskGrant = version)
    /\ (oneShot = 0) \/ (oneShot = version)
    /\ (approval.kind = "none") \/ (approval.atVersion = version)
    /\ (approval.kind /= "none") => (approval.granted => approval.kind = "task")
    /\ (approval.granted) => (approval.kind = "task" /\ taskGrant = version)

NoFutureLedgerVersion ==
    /\ \A i \in 1..Len(uncertain) : uncertain[i].ver <= version
    /\ \A i \in 1..Len(confirmed) : confirmed[i].ver <= version

StaleTokensAreNeverAcknowledged ==
    \A i \in 1..Len(uncertain) :
        uncertain[i].ver < version => uncertain[i].state /= "acknowledged"

LedgerIdsAreUniqueAndIssued ==
    /\
      LET ids ==
            [i \in 1..Len(uncertain) |-> uncertain[i].id]
            \o [i \in 1..Len(confirmed) |-> confirmed[i].id]
      IN \A i \in 1..Len(ids) :
            /\ ids[i] >= 1
            /\ ids[i] <= seq
            /\ \A j \in i+1..Len(ids) : ids[i] /= ids[j]
    /\ Len(uncertain) + Len(confirmed) <= seq

(************************* ACTION / TEMPORAL PROPERTIES *********************)

\* P1: before() can create a token only in active; no transition out of
\* active changes seq (so there is no issuance, including via before()).
BeforeOnlyActive ==
    [][ BeforeInput => status = "active" ]_vars

InactiveFreezesTokenSequence ==
    [][ status /= "active" => seq' = seq ]_vars

\* Terminal missions ignore after()/before()/confirm()/steer()/finish()/
\* fail()/cancel() without touching outcome, ledger, or version.  The only
\* transition still available is setApprovalRequirement(), which changes
\* neither of these values.
InactiveFreezesLedgerAndOutcome ==
    [][ status /= "active" =>
         /\ status' = status
         /\ version' = version
         /\ seq' = seq
         /\ uncertain' = uncertain
         /\ confirmed' = confirmed
         /\ outcomeStatus' = outcomeStatus
    ]_vars

\* P2: the newly appended token carries the version from before the step.
IssuedTokenVersionIsCurrent ==
    [][ BeforeInput =>
         /\ seq' = seq + 1
         /\ Len(uncertain') > 0
         /\ uncertain'[Len(uncertain')].ver = version
         /\ uncertain'[Len(uncertain')].state = "inflight"
    ]_vars

\* Both finish outcomes first downgrade tokens whose transport was observed
\* but whose postcondition was not confirmed. No old acknowledgement survives.
FinishDowngradesUnsettledTokens ==
    [][ (FinishMatched \/ \E resultStatus \in {"dispatched", "unverified"} :
                             FinishPaused(resultStatus))
        => uncertain' = DowngradeForFailure ]_vars

\* P3: after(), including every late/error/old-version call, can at most
\* change the uncertain ledger's entry state. It can neither verify nor
\* complete a mission nor mint a goal receipt.
AfterNeverVerifiesOrCompletes ==
    [][ After =>
         /\ confirmed' = confirmed
         /\ status' = status
         /\ seq' = seq
         /\ outcomeStatus' = outcomeStatus
    ]_vars

\* P4: only matched finish creates completed; direct transition form.
OnlyMatchedFinishCompletes ==
    [][ Next /\ status /= "completed" /\ status' = "completed" =>
         (/\ status = "active"
          /\ FinishMatched
          /\ outcomeStatus' = "matched") ]_vars

\* P6: cancellation is terminal and no later step issues an input token.
CancelledCannotIssueTokens ==
    [][ status = "cancelled" =>
         /\ status' = "cancelled"
         /\ version' = version
         /\ seq' = seq
         /\ uncertain' = uncertain
         /\ confirmed' = confirmed
         /\ taskGrant' = 0
         /\ oneShot' = 0
    ]_vars

================================================================= endspec
