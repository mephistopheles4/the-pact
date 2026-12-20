# Threat-modelling references for the security pair

PACT-333, ticket T3 of PACT-330. The owner said "the adversarial and the data lens could also use threat modelling references". The security pair now has three lens references, each an outside standard quoted as a short list with its version, licence and link, read after the project's threat model and `threat-model.md`, never in their place.

- **`pact/references/stride.md`** quotes the six STRIDE category names and the first clause of each description from Microsoft Learn's "Microsoft Threat Modeling Tool threats" page (CC BY 4.0). adversarial-lens reads it once it has found an attack path.
- **`pact/references/linddun.md`** names LINDDUN's seven threat types as linddun.org writes them and links each one. The site states no licence, so it quotes no definition. data-lens reads it when the inventory holds personal data.
- **`pact/references/asvs.md`** holds the 17 chapter titles of OWASP ASVS 5.0.0 (CC BY-SA 4.0) and no requirement text. adversarial-lens reads it when the change touches a chapter's surface; data-lens when its inventory holds a secret, or an item stored or sent past a boundary.
- **The lens files** keep the short names they walk, now spelled as the pages spell them, so a lens that was not handed a page walks a list it holds rather than one rebuilt from memory (PACT-76). Each checklist step points to its pages, and each References line gives the pages' conditions.

## Record

- PACT-333 (Linear): the spec is the document on the item; its comments hold the spec pair's two Design rounds and the lead's approval (decisions 557 and 558).
