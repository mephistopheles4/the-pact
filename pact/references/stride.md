# STRIDE

Source: Microsoft Learn, "Microsoft Threat Modeling Tool threats", the STRIDE
model table, fetched 2026-12-20:
<https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats>.
Licence: CC BY 4.0, as the MicrosoftDocs/azure-docs repository states
(<https://github.com/MicrosoftDocs/azure-docs/blob/main/LICENSE>). The names
and excerpts below are quoted from that page, © Microsoft; "…" after a quote
marks that the page's description goes on past it.

Read it after the project's threat model and `threat-model.md`, never in
their place, to tag each attack path with its STRIDE kind. It adds a kind to
ask about; it never clears a path.

| Category | The page's description, its first sentence or first clause |
| --- | --- |
| Spoofing | "Involves illegally accessing and then using another user's authentication information, such as username and password" |
| Tampering | "Involves the malicious modification of data." … |
| Repudiation | "Associated with users who deny performing an action without other parties having any way to prove otherwise" … |
| Information Disclosure | "Involves the exposure of information to individuals who are not supposed to have access to it" … |
| Denial of Service | "Denial of service (DoS) attacks deny service to valid users" … |
| Elevation of Privilege | "An unprivileged user gains privileged access and thereby has sufficient access to compromise or destroy the entire system." … |
