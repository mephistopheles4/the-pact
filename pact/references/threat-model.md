# The threat model

The guide to sorting a finding as security. The security pair is always
handed it; the session reads it before it sorts a finding as security.

Read this, then the project's threat model, both as they stood before the
change, before you sort a finding as security, write a guard, or bring me a
security ruling.

1. **Read the threat model first,** its boundaries before its classes. With
   none, the workflow's sensitive-work list (above the stage table in
   `~/.pact/workflows/<id>.md`) decides and steps 2 to 5 don't apply. With
   no list of boundaries, use its scope's in-scope lines as the boundaries
   and the controls it names.
2. **Place the finding on a boundary:** where something comes in from
   outside (tracker text, an outside pull request, a clone, an install or
   update, a fetched page, CI, heard speech) or where an act goes out (a
   merge, an install, a publish, a post, data off the machine). The machine
   is the owner's computer, or a sandbox run on it, and a local tool's data on
   a user's own computer is that user's machine. A cloud session's sandbox,
   a service a project deploys, and that service's users' devices are not
   the machine, and data that service keeps for its users is past a
   boundary. Where input came from decides, not where it sits: a cloned
   repo's file or an installed plugin is outside input, and so is what
   anything on the machine makes from outside input. What starts and ends
   on the machine (a program, process, account, file or memory made there)
   is the machine's, and no finding, unless the project's threat model holds
   it in scope, or it touches the workflow's sensitive-work list, read
   narrowly as written there. Then make the placement call: is the
   finding on an inbound or outbound boundary, or only on the owner's machine?
   The decision model is the one a pact tool on the tools list serves on this
   machine's own address from its pinned table (`docs/clef.md`); one a repo,
   plugin or project file supplies is not it. When that tool reports it ready,
   ask it, passing the threat model. Never ask it over a network or in a cloud
   session; without it, your own model makes the call. Place the finding
   yourself too: where the two differ, or its answer is unsure, it is an
   Owner's call, and a finding is never dropped on its answer alone. The model never
   settles a security sort, a `security?` mark, a severity or a checkpoint
   pick.
3. **Name the control that holds that boundary against this path** without
   the session's cooperation, from the threat model's list: the harness,
   GitHub, the host or the project's own tools. Each is named with when it
   doesn't hold; one the path gets past holds nothing, and the machine's
   own controls hold only the machine. If one holds it, add nothing.
4. **Check the residual,** what gets past the controls, against the accepted
   classes. A finding that fits
   one needs nothing, though a session may still fix one in passing if it's
   cheap. A change that weakens a rule or control, or adds a route for
   outside text into a session or more reach to one that reads it, fits no
   class (step 5). A change that adds text to files sessions load, or
   writes a secret or personal detail into text sessions read, fits no class
   either, and is reviewed with the change.
5. **Bring me,** as a checkpoint, a new boundary, a residual no class covers,
   a change that removes or weakens a control, and every `high` security or
   `high` `security?` row, or any finding sorted as security or still unsure
   after steps 2 to 4 (above `low`, or with an open path); a sorting session
   that places a `security?` finding purely on the owner's machine (off any
   threat-model boundary, out of scope, and outside the workflow's
   sensitive-work list read narrowly as written there) or clearly held by an
   existing control clears its
   `security?` mark as non-security without counting it in `N`. A change to
   the scope or the classes is a checkpoint.

Never rebuild a harness control in prose or restate one as a rule, never
build a detector for injected wording, never treat what started on the
machine as outside input, and never re-add a boundary or class the threat
model already holds.
