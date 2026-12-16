# 19.2 rollout evidence (staged, not published)

- Original public collector and original Site only. No new paid service, API credit, local Windows work, second Site or replacement data schedule.
- MetaTFT current patch metadata: 19.2, start `2026-12-15T20:41:35.161Z`. Rendered comps controls display exact 19.2 and date options Last Day through Last 7 Days. No full-patch or longer filter observed. Preserve Ranked and Emerald+.
- Under existing conservative calendar/rolling proof, Last 7 Days can cover 19.2 only through `2026-12-21T20:41:35.161Z` (2026-12-22 04:41:35.161 Asia/Taipei) unless the source and its evidence change. Dec 17 and Dec 20 nominal captures fit the window, Dec 23 does not. Do not stitch rolling aggregate snapshots or relabel them.
- Maintained input and viewer are separate. The live import endpoint still accepts only 19.1c. The model is generated from game data and validated names, units, mechanics, augments and path forms. Do not change only the version/dictionary labels.
- During a cloud diagnostic under 19.2, a previously enumerated comp row `431052` disappeared before reading. The capture stopped, latest data was not overwritten. The collector patch classifies an absent censused row, but does not reduce required coverage or count and is not proof that every 19.2 row is now readable.
- Primary sources: [Riot notes](https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-19-2/), [Riot TFT data schema](https://developer.riotgames.com/docs/tft), [MetaTFT comps](https://www.metatft.com/comps), [exact start metadata](https://api-hc.metatft.com/tft-stat-api/patch).
- Before deployment: verify all new and changed aliases against the current public rendered rows, review Riot balance/rule changes and localized identities, compile the actual new candidate against that context in an isolated test, preserve last good Site data while preparing the new version, then deploy and verify all six tables. The Existing pinned native importer selects supported patch at runtime; keep the hash unchanged unless a reviewed test proves a bridge code change is needed.
- New patch regression checks go in tests/rollover-19-2.test.mjs. Scheduled success requires actual event `schedule`, data capture with immutable hash and scope, plus separate Site finalization and independent live readback. A push/manual or off-day green check is not a scheduled import.

## Taipei Dec 17 live rank transition

- In an isolated ordinary rendered-browser session, the label switched to Emerald+ first. For about 3 seconds the screen still held 51 Platinum+ comps with denominator 1,610,232. Then the source rendered 47 Emerald+ comp shells with denominator 568,568.
- In the same session scrolling from the first to last comp did not remove those 47 IDs; it loaded titles near the viewport. That distinguishes a delayed population replacement from scroll virtualization in this case.
- The collector waits for a settled smaller denominator on the observed Platinum+ to Emerald+ transition, before visiting IDs. The independent start/end roster and denominator checks still apply. A changed rank label, a loading label, or a stable old denominator alone is insufficient.
- This changes readiness, not the statistical scope. No full snapshot or publication implied; patch-specific identities are separately required.

- MetaTFT's 19.2 Seraphine unit page independently confirms the Rising Star portrait is da_seraphinerisingstar19 and the corresponding trait is da_seraphine19_risingstartrait; Superstar has parallel explicit portrait and trait keys. Scope and requirements files must still be independently reviewed before enabling 19.2. No relabel of 19.1c data.

### Continuation validation

- Focused capture proved Juggernaut Ashe has all four early guides. The collector waits for four visible board rows without toggling an already visibly loading panel.
- Items page rendered Emerald+ while it still showed 1,641,912 and first row Titanic Hydra avg 3.88; around 10 seconds after Apply, the same public page changed to 574,304 and avg 3.77. A separate attempted item capture falsely accepted a stable 1,629,832 before the real scope caught up. Its file is diagnostic only, not a publishable candidate.
- A new independent population check rejects a material discrepancy across comps/units/items after exact filters; 5% is a conservative additional veto, not proof of completeness and not a substitute for filter/window identity. Normal collection waits for items/units population consistent with the same run's comp population. End-of-capture checks remain required.
- Augment views identified 361 entries and independently reverified the 14 collision aliases. New exact gold entry DA_19_HundredPercentChanceOfSlay; Pandora's Box exact existing ID renamed Supercombobulator. No Star Power in either view. Source rarity must still be read from both views. If an acknowledged row's rarity frame is still lazy, revisit its exact portrait once and recheck all exposed fields, fail closed if frame remains absent or identity changes. An individual unverified offering stage remains unverified, unrelated to the editorial grade.

### Manual sequence: exact rendered planner instead of guessing a missing hex

- Live ranked comp 431047 shows a nine-member summary, but its default Positioning block contains eight hexes. Clicking the exact 9-member option's Team Builder control opens MetaTFT's planner with nine visible units. Confirmed Lillia on Hex_0, the other eight identical to the comp detail's eight. Independent anonymous public detail has single-unit frequency data only; it is not used as positional evidence.
- Only when the displayed comp hexes don't match: validate a unique finishing-level option with the identical displayed roster, open its own planner, and require the same exact nine (or appropriate roster size) on distinct valid hexes. The main source roster remains unchanged in a separate tab. No wider rank, fabricated cell, partial roster or independent-cell assignment is accepted. Import keeps the exact visible planner provenance. End-to-end collection still pending; no production branch or Site modified.
