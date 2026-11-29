# Infinity Blade (2010) — World Structure, Castle Map, Story Script & Progression Specification

**Document ID:** `03_world_story_and_progression.md`  
**Target Title:** *Infinity Blade* (Chair Entertainment / Epic Games, iOS, December 9, 2010 — Version 1.0 through Version 1.4)  
**Scope:** Complete 1:1 architectural node graph of the Dark Citadel (Temple of Lantimor), spline-rail exploration & pickup systems, pre-combat inspection state machine, Bloodline / Negative Bloodline / New Game+ mathematical scaling, Update 1.3 Arena (Survivor & Knight-vs-Titan Multiplayer) modes, Pangean linguistic specification, and complete verbatim cutscene & dialogue screenplay.

---

## 0. Version History & Canonical IB1 Scope Boundaries

To ensure a 100% authentic recreation of the original 2010 *Infinity Blade* (`IB1`) without accidental feature bleed from *Infinity Blade II* (`IB2`, 2011) or *Infinity Blade III* (`IB3`, 2013), engineers must adhere strictly to the official `IB1` release timeline and boundary rules below.

### 0.1 Official `IB1` Patch & Content Pack Matrix

| Version | Official Title | Release Date | World, Story & Progression Additions |
| :--- | :--- | :--- | :--- |
| **v1.0** | *Infinity Blade* (Launch) | Dec 9, 2010 | Complete Upper & Lower Well/Dungeon loop of the Dark Citadel (14 encounter nodes), Prologue (*"The Sacrifice"*), Bloodline generational loop, Negative Bloodlines (`-1` to `-10`), Ending A (*"Join Me"*) & Ending B (Slaying the God King + Throne Hologram). |
| **v1.1** | *Content Pack #1* (Holiday Update) | Dec 21, 2010 | Added new equipment sets, the **Marrow Fiend** enemy into castle rotation, sound/balance refinements, and ability to purchase Gold via IAP (omitted in our $0 recreation; all gold earned purely in-game). |
| **v1.2** | *Content Pack #2: The Deathless Kings* | Mar 2, 2011 | Unlocked the **Infinity Blade Obelisk Pedestal** in the Dungeon Hub; added **3 Soul Cells** (**Kuero**, **Gortoel**, **Ealoseum**) + **The Rebirth Chamber** (**Zero Mech** & **Archarin**), **Ending C (True Ending: Earth & Shattered Moon Hologram)**, **New Game+ (`NewGame+`)** with item re-mastery (`Item^2`), and multiple Character Save Slots. |
| **v1.3** | *Content Pack #3: The Arena* | May 19, 2011 | Added standalone **Survivor Mode** (endless single-player wave gauntlet) and **Multiplayer Arena Mode** (1v1 Knight vs. Titan first-to-4 round matches), new equipment, and Game Center leaderboards. |
| **v1.4** | *Content Pack #4* (*Awakening* Tie-In) | Oct 4, 2011 | Final `IB1` content update bridging into Brandon Sanderson's novella *Infinity Blade: Awakening* and *Infinity Blade II*; added the **RookBane** Titan encounter variant and final wave of rings, swords, shields, and helmets. |

### 0.2 Strict `IB1` vs. `IB2`/`IB3` Separation Rules

1. **NO Consumable Chest Keys (`Small`, `Medium`, `Large/Black` Keys):** Consumable keys and key-locked triangular chests were introduced in `IB2`. In `IB1`, **all standard world treasure chests open immediately for free** when tapped (or automatically upon defeating the Titan guarding that chest). The **only** physical lock in `IB1` is the **Infinity Blade Stone Obelisk Pedestal** in the Dungeon Hub, which uses **The Infinity Blade** sword itself as a physical master key.
2. **NO Gem Crafting / Gem Forging / Treasure Maps / Prize Wheels:** Gem slots, gem fusion, treasure maps, and prize wheels are `IB2`/`IB3` systems and do not exist in `IB1`.
3. **Sword-and-Shield Player Stance Only:** In `IB1`, the player knight (The Sacrifice / Siris) always fights in the classic one-handed Sword + Left-Arm Shield stance (Dual-Wield and Heavy Two-Handed player stances were introduced in `IB2`), though **enemy Titans** in `IB1` use Sword & Shield, Dual Swords, Heavy Two-Handed / Polearms, Giant Clubs/Shields, and Exo-Mech rigs.
4. **The Infinity Blade Store Acquisition Rule:** Defeating Raidriar (The God King) in `IB1` plays a cutscene where Siris slays Raidriar with the Infinity Blade, but **does not grant the weapon into inventory for free**. Instead, **The Infinity Blade** is purchased in the in-game Store for **`514,900 Gold`** (`15,000 XP` to Master) and must be owned in the player's inventory to activate the Dungeon Obelisk Pedestal.

---

## 1. Complete Node-by-Node Castle Map (The Dark Citadel / Temple of Lantimor)

The entire campaign of *Infinity Blade* takes place at and within a single monumental fortress: **The Dark Citadel**, canonically named **The Temple of Lantimor**, perched atop sheer coastal cliffs overlooking a river gorge in the Plains of Koroth.

Beneath its sun-bleached medieval limestone arches, flying buttresses, and iron portcullises lies an ancient, hermetically sealed **Deathless technological facility** (quantum-identity rebirth chambers, stasis pods, and planetary holographic telemetry).

### 1.1 Master Castle Directed Graph (Every Room, Battle, Cutscene & Blue Arrow Fork)

Every playable Bloodline begins at `NODE_01_CLIFF_APPROACH` (following the one-time Prologue in `NODE_00_PROLOGUE` on a fresh save) and traverses a directed acyclic graph (with an optional Elevator farming loop and Soul Cell hub spokes) culminating in the Throne Room (`NODE_11_THRONE_ROOM`) or the subterranean Rebirth Chamber (`NODE_18_REBIRTH_CHAMBER`).

```mermaid
flowchart TD
    %% Prologue & Generational Entry
    START(["New Save Slot Start"]) --> N00["NODE_00: Throne Room Prologue<br/>('20 Years Earlier' — The First Sacrifice)<br/>Tutorial Fight: The Dark Knight"]
    N00 -->|"Win Tutorial -> Scripted Execution<br/>by God King Raidriar"| CUT_20YR["CUTSCENE: '20 Years Later'<br/>Cliffside Vow ('Padre, vego vonzé')"]
    N00 -.->|"Secret: Lose to Dark Knight in Tutorial<br/>+ Select 'Restart Castle'"| NEG_BL["NEGATIVE BLOODLINE LOOP<br/>(Bloodline -1 to -10, Dark Mech Equipped,<br/>All Titans Lv 50+)"]
    NEG_BL --> N01

    CUT_20YR --> N01["NODE_01: The River & Cobblestone Bridge<br/>[ENEMY 1: Opening Gate Guard]<br/>Pickups: Riverbank Gold Bags / Potion"]
    N01 -->|"Auto-Advance Spline"| N02["NODE_02: Outer Gate & Castle Drawbridge<br/>[ENEMY 2: Drawbridge Sentinel]<br/>Pickups: Hanging Tree Gold Bags + Chest #1"]

    %% Fork A: Courtyard vs Well
    N02 --> FORK_A{"FORK A: Base of Hanging Tree<br/>(Blue Path Selection Circles)"}
    FORK_A -->|"Blue Arrow Straight:<br/>Enter Main Castle Gate<br/>(Mandatory on Bloodline 1)"| N03_HUB["NODE_03A: Courtyard Entry Archway<br/>(Pre-Engagement Inspection Hub)"]
    FORK_A -->|"Blue Arrow Down Right:<br/>Jump Down Stone Well<br/>(Unlocked Bloodline 2+)"| N12["NODE_12: The Prison / Well Landing<br/>[ENEMY 12: Subterranean Golem]<br/>Pickups: Cell Gold Bags"]

    %% Upper Route: Courtyard & Balcony 1
    N03_HUB -->|"Blue Circle Right Archway:<br/>Optional Loot Detour"| N03B["NODE_03B: Courtyard Balcony 1<br/>[ENEMY 3: Balcony Chest Guard]<br/>Reward: Guarded Chest #2 + Ledge Gold"]
    N03B -->|"Auto-Return to Main Courtyard"| N04["NODE_04: Statue Courtyard<br/>[ENEMY 4: Courtyard Titan]<br/>Pickups: Pillar Gold + Far-Right Chest #3"]
    N03_HUB -->|"Tap Red Sword Icon:<br/>Engage Main Courtyard Titan Directly<br/>(Skips Balcony 1)"| N04

    %% Long Bridge & Fork B
    N04 -->|"Blue Circle Forward:<br/>Stone Bridge Archway"| N05["NODE_05: The Long Bridge<br/>[ENEMY 5: Bridge Warden]<br/>Pickups: Parapet Gold Bags / Potion"]
    N05 --> FORK_B{"FORK B: Central Keep Entrance<br/>(Staircase vs. Massive Iron Door)"}

    FORK_B -->|"Blue Arrow Right:<br/>Massive Central Gate Door"| N06["NODE_06: Central Gate / Lower Hall<br/>[ENEMY 6: Heavy Troll or Iron Golem]<br/>Pickups: Far-Left Chest #4 + Hall Gold"]
    FORK_B -->|"Blue Arrow Left:<br/>Exterior/Interior Staircase<br/>(Skips Enemy 6 & Chest #4)"| N07["NODE_07: Central Stairway<br/>[ENEMY 7: Stairway Duelist]<br/>Pickups: Step Gold Bag"]

    %% Fork C: Post-Big-Door
    N06 --> FORK_C{"FORK C: Lower Hall Exit<br/>(Staircase vs. Inner Shortcut Door)"}
    FORK_C -->|"Blue Arrow Up-Left:<br/>Take Staircase (Max-Loot Route)"| N07
    FORK_C -->|"Blue Arrow Forward:<br/>Inner Hall Door<br/>(Skips Enemy 7 & Balcony 2)"| N09["NODE_09: The Atrium & Elevator Pit<br/>[ENEMY 9: Elevator Pit Brute / Golem]<br/>Pickups: Pit Corner Chest #6 + Gold"]

    N07 -->|"Blue Circle Top-Right:<br/>Step onto Upper Balcony"| N08["NODE_08: Central Balcony (Balcony 2)<br/>[ENEMY 8: Upper Balcony Guard]<br/>Reward: Guarded Chest #5 + Ledge Gold"]
    N08 -->|"Blue Circle Big Door"| N09

    %% Lower Well / Dungeon Route Convergence
    N12 -->|"Auto-Advance Deeper Underground"| N13["NODE_13: Dungeon Corridor<br/>[ENEMY 13: Dual-Sword Assassin]<br/>Pickups: Pre-Fight Right Chest #7 + Gold"]
    N13 -->|"Blue Circle Ancient Door"| N14_HUB["NODE_14A: Dungeon Obelisk Chamber<br/>(Central Stone Pedestal with<br/>Infinity Blade Keyhole Slot)"]

    %% Elevator <-> Dungeon Bidirectional Connection
    N09 --> FORK_D{"FORK D: Atrium / Elevator Split"}
    FORK_D -->|"Tap Center Elevator Mechanism:<br/>Ride Lift Up to Peak"| N10["NODE_10: Throne Room Antechamber<br/>[ENEMY 10: The Dark Knight]<br/>Pickups: Antechamber Column Gold"]
    FORK_D -->|"Blue Arrow Down Stairwell:<br/>Descend into Dungeon Obelisk Hub"| N14_HUB

    N14_HUB -->|"No Infinity Blade OR Choose Ascent:<br/>Blue Arrow Up Dungeon Stairs"| N14B["NODE_14B: Dungeon Ascent Stairwell<br/>[ENEMY 14: Stairwell Guardian]<br/>Pickups: Wall Torch Gold Bag"]
    N14B -->|"Emerges into Atrium Elevator Pit"| N09

    %% Secret Deathless Kings Endgame (v1.2+)
    N14_HUB -->|"Possess 'The Infinity Blade':<br/>Tap Stone Obelisk -> Insert Blade<br/>(Unlocks 3 Soul Cell Gates)"| CELLS{"SOUL CELLS UNLOCKED<br/>(Clear All 3 in Any Order)"}
    CELLS --> N15["NODE_15: Soul Cell Center<br/>[ENEMY 15: KUERO — Lv 50+]<br/>Unique Drop: 'Dragoor Scale' (Magic Ring)<br/>+ Soul Cell Chest #8"]
    CELLS --> N16["NODE_16: Soul Cell Right<br/>[ENEMY 16: GORTOEL — Lv 100+]<br/>Unique Drop: 'Dragoor Bone' (Shield)<br/>+ Soul Cell Chest #9"]
    CELLS --> N17["NODE_17: Soul Cell Left<br/>[ENEMY 17: EALOSEUM — Lv 150+]<br/>Unique Drop: 'Dragoor Blade' (Sword)<br/>+ Soul Cell Chest #10"]

    N15 --> CHECK_3{"All 3 Deathless Kings<br/>Permanently Slain?"}
    N16 --> CHECK_3
    N17 --> CHECK_3
    CHECK_3 -->|"No (1 or 2 Remaining)"| CELLS
    CHECK_3 -->|"Yes -> Sci-Fi Blast Door Opens"| N18["NODE_18: The Rebirth Chamber<br/>[ENEMY 18A: ZERO MECH — Lv 200+]<br/>-> Immediate Zero-Heal Phase 2:<br/>[ENEMY 18B: ARCHARIN — Lv 250+]"]

    N18 -->|"Victory over Archarin"| END_C(["ENDING C (TRUE ENDING):<br/>Earth & Shattered Moon Hologram<br/>Achievement: 'All Good Things...'<br/>Unlocks New Game+ OR Next Bloodline"])

    %% Throne Room Climax & Endings A / B
    N10 -->|"Auto-Advance Up Grand Steps"| N11["NODE_11: The God King's Throne Room<br/>[ENEMY 11: RAIDRIAR, THE GOD KING — Lv 50+]<br/>Pickups: Pre-Throne Side Gold Bag"]
    N11 -->|"At ~33% God King HP:<br/>Scripted Disarm & 'Join Me' Prompt"| CHOICE_GK{"INTERACTIVE CHOICE:<br/>Tap Raidriar vs. Tap Fallen Sword"}
    CHOICE_GK -->|"Tap Raidriar<br/>('Join Me')"| END_A(["ENDING A (DARK / COMPLIANCE):<br/>Kneel Beside Raidriar's Throne<br/>Achievement: 'Not In Kansas'<br/>Advances to Bloodline B + 1"])
    CHOICE_GK -->|"Tap Fallen Sword<br/>(Refuse & Resume Enraged Phase 2)"| GK_P2["God King Phase 2 (Enraged Speed)<br/>Deplete Remaining 33% HP"]
    GK_P2 -->|"Victory -> Impale Raidriar<br/>with Infinity Blade"| END_B(["ENDING B (USURPER VICTORY):<br/>Touch Throne Console Hologram<br/>Achievement: 'Now Stay Down!'<br/>Continue to Bloodline B + 1"])
    N11 -.->|"Player HP Reaches 0<br/>(Any Castle Node or God King)"| CUT_20YR
```

> [!IMPORTANT]
> **The Elevator Infinite Grind Loop (`NODE_09 <-> NODE_14B`):** As documented in classic `IB1` walkthroughs, descending from `NODE_09` (The Elevator) to `NODE_14A` (Dungeon Obelisk) and climbing back up `NODE_14B` (Dungeon Ascent Stairwell) respawns the stairwell/elevator Titans, allowing players to loop between the Elevator Pit and Dungeon Stairwell if desired before riding the lift up to the Dark Knight (`NODE_10`). Our state machine must support both standard single-pass traversal and this faithful loop transition.

---

### 1.2 Architectural, Lighting & Encounter Specification Table (All 19 Castle Nodes)

Every node below specifies exact architectural composition, Unreal Engine 3 lighting palette, encounter archetype, fixed chest ID, RNG pickup anchors, and outgoing blue navigation targets.

| Node ID | Canonical Room Name | Architectural & Visual Description (3D Modeling Spec) | Encounter ID & Archetype | Fixed Chests | RNG Gold / Potion Anchors | Outgoing Navigation Targets |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_00` | **Throne Room (Prologue)** | Identical geometry to `NODE_11`, lit in cold stormy twilight with dramatic god-rays slicing through tall lancet windows onto a circular stone dais. | **Tutorial Boss:** *The Dark Knight* (`Aeternum` + `Aegis`); followed by scripted execution by *Raidriar*. | None | None | Auto-cutscene -> `NODE_01` (or `Bloodline -1` if killed in tutorial + `"Restart Castle"`). |
| `NODE_01` | **The River & Cobblestone Bridge** | Rugged coastal cliffside path beside a rushing mountain creek; mossy medieval cobblestone arch bridge leading toward towering outer curtain walls; crows circling overhead. Warm golden-hour sunlight. | **Enemy 1:** *Horned Guardian* (`Lv 1` fixed on BL1) or *Hedge Knight* / *Rogue Knight*. | None | **2 Anchors:** (1) Left creek bank rocks during opening camera pan; (2) Right bridge parapet base. | Auto-spline advance to `NODE_02` after post-fight XP modal. |
| `NODE_02` | **Outer Gate & Castle Drawbridge** | Heavy timber-and-iron chains drawbridge spanning a dry moat in front of a portcullis gatehouse; gnarled dead **Hanging Tree** with suspended iron cages to the right; stone **Well** beside the tree roots. | **Enemy 2:** *Hedge Knight*, *Brute*, *Rookbane* (v1.4), or *Wood Jester* (`Lv 1–2` in BL1). | **Chest #1** (Iron-bound wooden chest tucked left of gatehouse pillar). | **3 Anchors:** (1) Hanging cage in tree (pan up-right); (2) Base of tree roots; (3) Left drawbridge chain post. | **Fork A:** Blue circle Straight (`NODE_03A` Main Courtyard) OR Blue circle Down-Right into Stone Well (`NODE_12`, unlocked `BL >= 2`). |
| `NODE_03A` | **Courtyard Entry Archway** | Shaded vaulted gatehouse tunnel opening onto a sun-drenched central cloister courtyard framed by two-story Romanesque arcades and dry fountains. | Pre-engagement hub overlooking `Enemy 4` in center courtyard. | None | **1 Anchor:** Just inside right archway shadow. | (1) Tap **Red Sword Icon** to fight `Enemy 4` (`NODE_04`); OR (2) Pan right & tap **Blue Circle** inside side archway -> `NODE_03B` (Balcony 1). |
| `NODE_03B` | **Courtyard Balcony 1** | Elevated sunlit stone loggia/terrace jutting out over the outer cliffside drop; crumbling stone balustrade, ivy-draped columns, sweeping vista of river valley below. | **Enemy 3:** *Assassin*, *Cavalier*, or *Hedge Knight* (`Lv 2–3` in BL1) standing directly in front of Chest #2. | **Chest #2** (Guarded wooden/iron chest behind Enemy 3; auto-opens on win). | **2 Anchors:** (1) Left balustrade corner during entry pan; (2) Behind column right of chest. | Auto-returns camera spline back to `NODE_04` (Statue Courtyard). |
| `NODE_04` | **Statue Courtyard** | Grand open-air central courtyard dominated by a weathered 6-meter stone statue of an armored Deathless sovereign; flagstones cracked with weeds, ringed by colonnades. | **Enemy 4:** *Storm/Inferno Paladin*, *Knight Templar*, or *Feral Troll* (`Lv 3` in BL1). | **Chest #3** (Hidden behind colonnade pillar — pan camera **all the way far right** after battle). | **3 Anchors:** (1) Base of central statue pedestal; (2) High window ledge left arcade; (3) Bushes left of exit arch. | **Blue Circle** forward-left on stone bridge archway -> `NODE_05`. |
| `NODE_05` | **The Long Bridge** | Monumental narrow stone viaduct spanning a dizzying abyss between the outer keep and the central citadel spire; gothic flying buttresses, whipping wind banners, distant waterfalls. | **Enemy 5:** *Plated Sorok*, *Marrow Fiend* (v1.1), or *Inferno/Venom Paladin* (`Lv 4` in BL1). | None | **3 Anchors:** (1) Mid-span left gargoyle plinth (pan during bridge walk); (2) Right broken crenelation; (3) Left torch sconce at bridge end. | **Fork B:** Blue circle Left (`NODE_07` Exterior/Central Stairway) OR Blue circle Right (`NODE_06` Massive Iron-Bound Doors). |
| `NODE_06` | **Central Gate / Lower Hall** | Cavernous dim interior hall behind massive bronze-studded oak doors; towering rib-vaulted ceiling, dusty shafts of teal-tinted light, shattered stone brazier pedestals. | **Enemy 6:** *Feral Troll*, *Warden*, or *Iron Golem* (`Lv 5` in BL1). | **Chest #4** (Ornate iron chest tucked in far-left alcove after victory — pan full left). | **2 Anchors:** (1) Right rubble pile; (2) Base of rear torch column. | **Fork C:** Blue circle Up-Left (`NODE_07` Central Stairway — **recommended max-loot route**) OR Blue circle Forward (`NODE_09` Inner Shortcut Door to Elevator, skipping `NODE_07` & `NODE_08`). |
| `NODE_07` | **Central Stairway** | Broad spiraling stone grand staircase hugging the inner keep wall with tall open-air gothic lancet cutouts looking out across cloud level; warm rim-light vs cool interior shadows. | **Enemy 7:** *Horned Guardian*, *Iron Guard*, or *Marrow Fiend* (`Lv 5–6` in BL1). | None | **2 Anchors:** (1) Half-landing balustrade during upward pan; (2) Top-left window sill (pan up-right toward balcony arch). | **Blue Circle** up-right archway -> `NODE_08` (Balcony 2). |
| `NODE_08` | **Central Balcony (Balcony 2)** | High-altitude semicircular stone battlement terrace high up the tower facade; dramatic cloudscape, iron braziers, ornate carved portal leading into the upper core. | **Enemy 8:** *Frozen/Storm Paladin*, *Iron Guard*, or *Executioner* (`Lv 6–7` in BL1) guarding Chest #5. | **Chest #5** (Guarded ornate chest beside parapet; opens upon defeating Enemy 8). | **2 Anchors:** (1) Near cliffside ledge left; (2) Right of massive exit door frame. | **Blue Circle** on massive upper keep door -> `NODE_09` (The Atrium & Elevator). |
| `NODE_09` | **The Atrium & Elevator Pit** | Soaring vertical cylindrical shaft at the heart of the tower; octagonal mechanical chain-and-counterweight **Elevator Platform** recessed in center floor; dark spiral stone stairwell descending downward at rear edge. | **Enemy 9:** *Iron Golem*, *Plated Golem*, *Warden*, or *Feral Troll* (`Lv 8` in BL1) triggered upon approaching/summoning the pit lift. | **Chest #6** (Ornate chest against stonework right of the elevator shaft). | **2 Anchors:** (1) Left gear-pillar base; (2) Shadows beside downward stairwell mouth. | **Fork D:** (1) Tap **Elevator Platform** center -> Ride lift up to `NODE_10` (Throne Room Antechamber); OR (2) Tap **Downward Stairwell** blue circle -> Descend to `NODE_14A` (Dungeon Obelisk). |
| `NODE_10` | **Throne Room Antechamber** | Regal white-and-grey marble processional gallery leading directly to the open Throne Room dais; flanking rows of monolithic knight statues, fluttering crimson-and-gold Raidriar banners, blinding white sky beyond. | **Enemy 10 (Mini-Boss):** **The Dark Knight** (`Lv 12` in BL1), God King's personal bodyguard wielding `Aeternum` & `Aegis`. | None | **2 Anchors:** (1) Base of second left statue during elevator arrival pan; (2) Right column base before dais steps. | Auto-spline walk up grand steps into `NODE_11` immediately after Dark Knight defeat. |
| `NODE_11` | **The God King's Throne Room** | Iconic circular apex chamber open to the sky through shattered gothic ribs; giant rose-window motifs, monolithic stepped stone **Throne** at rear with a hidden glowing cyan **Hologram Touch Console** built into its armrest/pedestal. | **Enemy 11 (Campaign Boss):** **Raidriar, The God King** (`Lv 50` on first kill; `+50` per subsequent kill), wielding **The Infinity Blade** & `Sunstorm`. | None | **1 Notorious Anchor:** Tucked right beside the steps of the God King's Throne (collectable during pre-fight pan!). | Defeat -> Ending B; Accept `"Join Me"` at 33% HP -> Ending A; Death -> `CUT_20YR` (`Bloodline B + 1`). |
| `NODE_12` | **The Prison / Well Landing** | Damp, torch-lit subterranean sewer-cistern and medieval iron-barred cellblock at the bottom of the courtyard well shaft; dripping water, shackles, green-teal ambient fog. | **Enemy 12:** *Iron Golem*, *Executioner*, or *Warden* (`Lv 6–8` on `BL2+`). | None | **2 Anchors:** Inside left and right iron prison cell bars during walk-in pan. | Auto-advance forward into `NODE_13`. |
| `NODE_13` | **Dungeon Corridor** | Narrow, oppressive vaulted catacomb hallway lined with skull niches, iron grates, and flickering amber wall sconces; leads to a heavy stone archway sealed with ancient Deathless geometric reliefs. | **Enemy 13:** *Wood Jester* or *Plated Sorok* (`RIG_C_DUAL` dual-wielder, `Lv 8–10` on `BL2+`). | **Chest #7** (Iron-bound chest tucked in dark alcove to the **right** *before* engaging Enemy 13). | **2 Anchors:** (1) Floor grate foreground left; (2) Torch bracket left of ancient door. | **Blue Circle** on ancient stone doorway -> `NODE_14A` (Dungeon Obelisk Chamber). |
| `NODE_14A` | **Dungeon Obelisk Chamber** | Circular subterranean rotunda blending carved medieval bedrock with mysterious smooth white/grey **monolithic Deathless stone panels**; at dead center stands a waist-high **Stone Obelisk Pedestal** with a recessed sword-shaped keyhole slot; surrounded by **3 sealed Soul Cell blast-stone doors** (Left, Center, Right) and a rear **Inner Sanctum blast door**, plus stone stairs ascending (`NODE_14B`). | Hub Room (No enemy inside rotunda itself). | None | **1 Anchor:** Behind right pillar flanking rear blast door. | (1) Tap **Upward Staircase** -> `NODE_14B` (`Enemy 14` -> `NODE_09` Elevator); (2) If player owns **The Infinity Blade**, tap **Central Obelisk** -> Inserts blade, unlocking `NODE_15`, `NODE_16`, `NODE_17`. |
| `NODE_14B` | **Dungeon Ascent Stairwell** | Steep, claustrophobic stone steps climbing from the Dungeon Obelisk rotunda back up into the base of the Atrium Elevator Pit (`NODE_09`). | **Enemy 14:** *Executioner*, *Venom Paladin*, or *Knight Templar* (`Lv 9–11` on `BL2+`). | None | **1 Anchor:** Mid-stair wall niche. | Auto-emerges into `NODE_09` (The Atrium & Elevator Pit). |
| `NODE_15` | **Kuero's Soul Cell (Center)** | Cylindrical containment chamber where medieval stone falls away to reveal glowing cyan **QIP-suppression energy conduits** embedded in dark metallic walls, preventing Deathless soul transfer. | **Enemy 15 (Deathless King #1):** **Kuero** (`Lv 50` in OG; `+100` per NG+), hooded `RIG_C_DUAL` Deathless blademaster. | **Chest #8** (Ornate gilded chest unlocked on Kuero's death). | Guaranteed Unique Item Drop: **`Dragoor Scale`** (Magic Ring) on first kill. | Returns to `NODE_14A` (Dungeon Obelisk Chamber); marks Center Seal cleared. |
| `NODE_16` | **Gortoel's Soul Cell (Right)** | Massive reinforced containment vault with heavy chains, scorched containment emitters, and cracked megalithic floor slabs built to hold a giant-class Deathless. | **Enemy 16 (Deathless King #2):** **Gortoel** (`Lv 100` in OG; `+100` per NG+), feral `RIG_D_GIANT` Deathless King wielding skeleton-bound pillar. | **Chest #9** (Ornate gilded chest unlocked on Gortoel's death). | Guaranteed Unique Item Drop: **`Dragoor Bone`** (Shield: Fire, Shock & Drain Immunity) on first kill. | Returns to `NODE_14A` (Dungeon Obelisk Chamber); marks Right Seal cleared. |
| `NODE_17` | **Ealoseum's Soul Cell (Left)** | High-ceilinged golden-and-obsidian QIP prison bathed in eerie violet/blue containment arcs; grandest of the three Soul Cells. | **Enemy 17 (Deathless King #3):** **Ealoseum** (`Lv 150` in OG; `+100` per NG+), towering golden-armored `RIG_B_BRUTE` warlord (*The Enslaver* + *Vulcanis*). | **Chest #10** (Ornate gilded chest unlocked on Ealoseum's death). | Guaranteed Unique Item Drop: **`Dragoor Blade`** (Sword: massive Fire attack) on first kill. | Returns to `NODE_14A`; if Kuero, Gortoel & Ealoseum are all slain, opens `NODE_18`. |
| `NODE_18` | **The Rebirth Chamber** | **Pure Sci-Fi Architectural Twist:** Sleek white-and-gunmetal futuristic laboratory hidden beneath the medieval citadel; rows of glowing vertical **glass Deathless clone stasis pods** filled with bioluminescent fluid, pulsing server monoliths, cables, and a central **holo-emitter table**. | **Enemy 18A:** **Zero Mech** (`Lv 200` in OG) -> **Immediate Phase 2 (Zero HP/Shield Refill):** **Enemy 18B:** **Archarin** (Mirrors Player Max HP/Stats, floor `Lv 150` / `Lv 250` tier), Blood Slave pilot. | None | Massive Gold & XP Boss Payout. | Triggers **Ending C (True Ending)** -> Hologram of Earth & Shattered Moon -> Prompt: Continue Bloodlines OR Enter **New Game+**. |

---

### 1.3 Canonical Route Permutations & Encounter Counts

Engineers implementing path validation and achievement tracking (*"Waste Not, Want Not"*) must support all four canonical castle route permutations:

1. **Bloodline 1 Mandatory Tutorialized Upper Route (9–10 Fights, 5–6 Chests):**
   - `NODE_01` (E1) -> `NODE_02` (E2, Chest #1; Well arrow hidden on BL1) -> `NODE_03A` -> [Optional `NODE_03B` (E3, Chest #2)] -> `NODE_04` (E4, Chest #3) -> `NODE_05` (E5) -> `NODE_06` (E6, Chest #4) -> `NODE_07` (E7) -> `NODE_08` (E8, Chest #5) -> `NODE_09` (E9, Chest #6) -> `NODE_10` (E10 Dark Knight) -> `NODE_11` (E11 God King).
   - *Note:* Taking every upper-castle branch (`NODE_03B`, `NODE_06`, `NODE_07`, `NODE_08`) yields **11 total fights** and **6 chests (`Chest #1`–`Chest #6`)** — this exact **Max-Loot Upper Route** is the required path for the *"Waste Not, Want Not"* achievement!
2. **Upper Speed-Run Route (8 Fights):**
   - Skips `NODE_03B` (engages `Enemy 4` straight from `NODE_03A`), takes `NODE_06` (Big Door) at `Fork B`, and takes the **Inner Shortcut Door** at `Fork C` straight to `NODE_09` (skipping `Enemy 7` & `Enemy 8`): `E1 -> E2 -> E4 -> E5 -> E6 -> E9 -> E10 -> E11` (**8 fights total** — fastest path to farm God King kills!).
3. **Lower Well / Dungeon Shortcut Route (`BL >= 2`, 8 Fights):**
   - `NODE_01` (E1) -> `NODE_02` (E2, Chest #1) -> Jump Down Well (`Fork A`) -> `NODE_12` (E12) -> `NODE_13` (E13, Chest #7) -> `NODE_14A` -> Ascend Stairs `NODE_14B` (E14) -> `NODE_09` (E9, Chest #6) -> `NODE_10` (E10 Dark Knight) -> `NODE_11` (E11 God King).
4. **Endgame Deathless Kings & Rebirth Chamber Route (`v1.2+`, requires owning `The Infinity Blade`):**
   - Reach `NODE_14A` either via the Well (`NODE_02 -> NODE_12 -> NODE_13 -> NODE_14A`) OR via the Upper Castle down the Elevator stairwell (`... -> NODE_09 -> NODE_14A`).
   - Tap Central Obelisk -> Insert `The Infinity Blade` -> Clear `NODE_15` (Kuero), `NODE_16` (Gortoel), and `NODE_17` (Ealoseum) in any order (note: Soul Cell clear state persists across Bloodlines within the same OG/NG+ cycle if the player dies mid-gauntlet, though the Infinity Blade remains locked in the pedestal or re-insertable!) -> Enter `NODE_18` -> Defeat `Zero Mech` + `Archarin` back-to-back -> **True Ending**.

---

## 2. Interactive Exploration Mechanics Between Fights

*Infinity Blade* does **not** use a virtual joystick or free-walk locomotion. Instead, all non-combat exploration runs on a polished **Spline-Rail Cinematic Camera + Free-Look Pan State Machine**.

### 2.1 On-Rails Camera Movement & Free-Look Panning Physics

```mermaid
stateDiagram-v2
    [*] --> SplineWalkTransition
    SplineWalkTransition: Camera moves along authored Catmull-Rom spline<br/>Footstep cadence + subtle head-bob (0.8 Hz, ±3cm)<br/>Player CAN pan within narrow cone & tap pickups!
    SplineWalkTransition --> PostMoveLookNode: Reaches Waypoint / Fork / Pre-Combat Spot
    PostMoveLookNode: Stationary pivot camera<br/>Player drags finger to pan around room<br/>Blue Path Circles + Chests + Pickups + Character Menu active
    PostMoveLookNode --> PreCombatInspection: Enemy present at node (Enemy walks into arena)
    PreCombatInspection: Camera frames Titan across arena<br/>Enemy Info Card + Red Sword Icon + Character Menu active<br/>Player can still pan & tap visible Gold Bags / Chests!
    PostMoveLookNode --> SplineWalkTransition: Player taps Blue Navigation Circle
    PreCombatInspection --> ActiveCombat: Player taps Red Crossed-Swords Icon
    ActiveCombat --> PostVictoryLookNode: Titan Defeated (XP/Mastery Modal Closed)
    PostVictoryLookNode --> SplineWalkTransition: Player taps Blue Navigation Circle
```

#### Camera Spline & Pan Parameters (Exact Implementation Spec)
- **Spline Interpolation:** Cubic Catmull-Rom position spline paired with slerped quaternion look-at keyframes (`60 FPS` update, typical transition duration `3.5s – 7.0s` between nodes).
- **Simulated Walking Motion:** Sinusoidal vertical bob `y_offset = 0.028m * sin(2 * pi * 1.65 * t)` and roll sway `±0.6°` synchronized with heavy plate-armor clink + boot footstep SFX.
- **Touch Look/Pan Input:** Single-finger touch-drag anywhere outside HUD buttons rotates camera offset around the authored spline look-at vector:
  - **During Active Spline Walk (`SplineWalkTransition`):**
    - Yaw clamp: **`±22°`** left/right from authored forward tangent.
    - Pitch clamp: **`±12°`** up/down.
    - Spring-back: Smoothly decays offset back toward `0°` (`half-life = 0.65s`) once finger lifts so camera arrives cleanly framed on the upcoming Titan or doorway.
  - **At Stationary Waypoint / Post-Fight Look State (`PostMoveLookNode` / `PostVictoryLookNode`):**
    - Yaw clamp: **`±55°`** standard rooms; **`±75°`** wide panoramic rooms (`NODE_02` Drawbridge/Hanging Tree, `NODE_04` Statue Courtyard far-right chest, `NODE_06` Lower Hall far-left chest, `NODE_14A` Rotunda).
    - Pitch clamp: **`-18°` (down)** to **`+28°` (up)** (allows spotting high window/cage gold bags in `NODE_02`, `NODE_04`, `NODE_07`).
    - Inertia & Edge Resistance: Angular velocity damping `0.88/frame` at 60fps; soft rubber-band overscroll `4°` at yaw/pitch boundary.
  - **During Pre-Combat Inspection (`PreCombatInspection`):**
    - Yaw clamp: **`±35°`**; Pitch clamp: **`±15°`**.

---

### 2.2 Tappable World Pickups & Exact Spawn / Reward Formulas

All world interactables project a 3D bounding sphere into screen space (`min touch radius = 44 pt` on iOS Retina so small distant bags remain reliably tappable during camera pans) and emit a subtle **periodic white-gold lens-flare sparkle** every `1.8s` accompanied by a faint crystalline shimmer audio cue when within camera frustum.

#### 1. Gold Bags (`WorldPickup_GoldBag`)
- **Visual Model:** Burlap/leather coin sack tied with cord, spilled gold coins glinting around base.
- **Spawn Determination (Executed once at Bloodline generation):**
  Each of the **31 authored Gold/Potion anchor points** across the castle rolls independently at the start of each Bloodline:
  $$\text{P(Spawn at Anchor)} = \min\Big(0.95,\; P_{\text{base}} + 0.08 \times \text{GoldDropStat}\Big)$$
  where $P_{\text{base}} = 0.45$ for standard anchors (`0.30` for hidden/pan-only anchors) and $\text{GoldDropStat}$ is the sum of `+Gold Drop` (`Gold+`) modifiers on currently equipped Helmet/Armor/Ring when entering the node.
- **Gold Payout Formula:**
  $$\text{GoldBagValue}(B) = \text{round\_to\_5}\Big(\text{Uniform}(25, 65) \times \big(1 + 0.35 \times (B_{\text{eff}} - 1)\big) \times (1 + 0.10 \times \text{GoldPlusRating})\Big)$$
  - In **Bloodline 1** ($B_{\text{eff}} = 1$): Bags yield **`25 – 65 Gold`** (occasionally a "Large Gold Pile" roll `10%` chance = `2.5x` multiplier -> **`75 – 150 Gold`**).
  - In **Bloodline 5**: Bags yield **`60 – 160 Gold`** (`150 – 400 Gold` large roll).
  - In **New Game+ Cycle $C$**: $B_{\text{eff}} = B + 10 \times C$, scaling world gold bags into **`500 – 3,500+ Gold`**.
- **Collection Feedback:** Tapping plays coin-jingle SFX, spawns upward floating gold text `+75 GOLD` at tap point, and increments player Gold immediately (auto-saved).

#### 2. Health Potions (`WorldPickup_Potion`)
- **Visual Model:** Glowing crimson-magenta glass alchemical flask with ornate silver stopper.
- **Spawn Determination:** Approximately `20%` of successful world anchor spawns (boosted by `+Life Drop` / `Potion+` gear modifiers: $P_{\text{potion}} = 0.20 + 0.07 \times \text{LifeDropStat}$) spawn a **Health Potion** instead of a Gold Bag.
- **Effect & Storage:**
  - Tapping a Potion in the world adds **`+1 Health Potion`** directly to the player's **Potion Inventory** (`99` stack cap; consumed **strictly between battles** via the Character / Inventory Menu during Exploration or Pre-Combat Inspection — `IB1` has **no** in-combat potion quick-use button, unlike `IB2`/`IB3`, making mid-fight survival purely dependent on Shield, Dodge, Parry, Drain blades, and Heal rings).
  - Restores **full or fixed % Player Max HP** (`Small Potion` = restores `250 HP` / `50% Max HP` in early game; `Large/Full Heal Potion` in Store restores `100% Max HP`).
  - **Store Potion Pricing & Inflation:** In the Store tab, Potions can also be purchased directly, starting at **`150 Gold`** (Small Heal) / **`500 Gold`** (Full Heal) in Bloodline 1 and scaling upward by `+25%` per Bloodline tier in NG+.

#### 3. Treasure Chests (`WorldChest`) & The Infinity Blade Obelisk Lock
As established in Section 0.2, `IB1` features **10 fixed Treasure Chests** across the Dark Citadel plus the **1 Infinity Blade Stone Obelisk Pedestal** in the Dungeon Hub:

| Container Category | Locations (`Node ID` & `Chest #`) | Unlock / Trigger Condition | Loot Roll Table & Scaling |
| :--- | :--- | :--- | :--- |
| **Unprotected Wooden / Iron-Bound Chests** | `Chest #1` (`NODE_02` Drawbridge left), `Chest #3` (`NODE_04` Statue Courtyard pan far-right), `Chest #4` (`NODE_06` Lower Hall pan far-left), `Chest #7` (`NODE_13` Dungeon Corridor pan right pre-fight). | **Tap directly** during look-around phase (**no key required**). Camera zooms smoothly onto chest lid creaking open with golden light burst. | **Roll (`100%` total):**<br/>• `72%` Gold Cache (`3.0x – 5.0x` standard Gold Bag value for current Bloodline: e.g., `100 – 300 Gold` on BL1)<br/>• `20%` `+1` or `+2` Health Potions<br/>• `8% + (3% * ItemDropStat)` **Random Unowned Equipment Piece** (up to current Bloodline tier cap, excluding `The Infinity Blade` and `Dragoor` boss exclusives). |
| **Guarded Ornate / Gilded Chests** | `Chest #2` (`NODE_03B` Balcony 1), `Chest #5` (`NODE_08` Balcony 2), `Chest #6` (`NODE_09` Elevator Pit), `Chest #8` (`NODE_15` Kuero Cell), `Chest #9` (`NODE_16` Gortoel Cell), `Chest #10` (`NODE_17` Ealoseum Cell). | Guarded by that room's Titan (`Chest #2` & `#5` auto-open in victory sequence; `Chest #6` & `#8–#10` open upon tap right after defeating room boss). | **Higher-Tier Roll (`100%` total):**<br/>• `60%` Large Gold Cache (`5.0x – 8.0x` Gold Bag value: e.g., `200 – 500 Gold` on BL1; `2,000 – 15,000 Gold` in Soul Cells/NG+)<br/>• `22%` Full Restore Health Potion<br/>• `18% + (4% * ItemDropStat)` **Random Unowned Equipment Piece** (Soul Cell chests `#8–#10` weight heavily toward high-tier rings/shields/armors). |
| **Infinity Blade Pedestal / Obelisk Slot** | `NODE_14A` (Center of Dungeon Obelisk Rotunda). | Tapping when **NOT** owning `The Infinity Blade` displays inspection subtitle: *"An ancient stone mechanism with a blade-shaped recess."*<br/>Tapping while **owning `The Infinity Blade`** triggers cutscene: Siris plunges `The Infinity Blade` vertically into the stone slot; cyan energy veins surge across the floor and unlock `NODE_15`, `NODE_16`, and `NODE_17`. | Unlocks all **3 Deathless King Soul Cells** (which award `Dragoor Scale`, `Dragoor Bone`, `Dragoor Blade`, and `Chests #8–#10`) and leads to `NODE_18` (`Zero Mech` + `Archarin`). *Note: Siris retains `The Infinity Blade` in his usable inventory for the ensuing Soul Cell & Rebirth Chamber fights!* |

> [!TIP]
> **"Waste Not, Want Not" Achievement Implementation Rule:** Track `spawnedWorldTreasuresCount` (every chest + every RNG-spawned gold bag & potion along the chosen Upper Castle path from `NODE_01` to `NODE_11`) and `collectedWorldTreasuresCount`. If the player takes the full **Max-Loot Upper Route** (`NODE_01 -> NODE_02 -> NODE_03B -> NODE_04 -> NODE_05 -> NODE_06 -> NODE_07 -> NODE_08 -> NODE_09 -> NODE_10 -> NODE_11`), collects **100%** of spawned bags, potions, and all 6 upper chests (`Chest #1`–`#6`), and defeats the God King in that single unbroken Bloodline, award **"Waste Not, Want Not"**.

---

### 2.3 Pre-Combat Enemy Inspection Phase

Whenever the player arrives at an encounter node, combat **never** starts unannounced (except Phase 2 transitions inside an already active boss fight). Instead, the game enters **Pre-Combat Inspection**:

1. **Titan Entrance Vignette (`1.5s – 2.5s`):** The Titan strides out from a doorway, drops from an overhang, or rises from a crouch, performing a weapon flourish/taunt in Pangean or monstrous roar (skippable via double-tap).
2. **Enemy Preview HUD Card (Top-Left / Side Overlay):**
   Displays exact tactical intelligence so the player can counter-equip before engaging:
   - **Generated Titan Name & Title:** e.g., *" Terrovax — Level 4 "* or *" Raidriar, The God King — Level 50 "* (regular Titans draw procedural Deathless-style names like *Terrovax, Malkor, Vengar, Xylos, Korbane, Vorak, Dregan, Sarvik* paired with their visual class).
   - **Enemy Level (`LEVEL X`)** and **Max Health (`HP` numerical readout)**.
   - **Offensive Elemental Icon(s) (if any):** Flame (Fire), Snowflake (Ice), Bolt (Shock/Lightning), Skull/Drop (Poison), Sunburst (Light), Eclipse (Dark), Leech (Drain) — warns the player which **Elemental Resistance Shield** to equip!
   - **Defensive Elemental Resistance / Immunity Badge(s) (if any):** Shows which elemental weapon/spell damage the Titan resists (`50%` reduction) or is **Immune** to (`0` elemental damage, prints `"IMMUNE"` in combat), prompting the player to swap swords/rings!
3. **Full Pre-Fight Loadout Hot-Swapping:**
   - The **Top-Right Character / Inventory Button** (helmet icon showing current Character Level & unspent Skill Point badge `!`) remains **fully active** during Pre-Combat Inspection.
   - Opening it lets the player freely:
     - Swap equipped **Weapon, Shield, Helmet, Armor, or Magic Ring** from owned gear.
     - Browse the **Store** to buy new equipment, buy Potions, sell old gear (if desired, though keeping gear for Mastery is optimal), or **spend Gold to Master** an item early.
     - Allocate **Skill Points** into `Health`, `Attack`, `Shield`, or `Magic`.
     - Drink **Health Potions** to top off HP before the duel ( note: **Shield HP automatically regenerates to 100% full** between every single battle at zero cost!).
4. **Engaging Combat:**
   - Center-screen over/below the Titan pulses a circular **Red Crossed-Swords Engage Button**.
   - Tapping the Red Crossed-Swords button hides the exploration UI, locks the Character Menu, smoothly dollies the camera into the over-the-left-shoulder combat framing (`1.1s` blend), plays the metallic sword-draw ring SFX, and begins `ActiveCombat`.

---

## 3. Bloodline Cycle, Negative Bloodlines, Endings, New Game+ & Arena Modes

### 3.1 Master Progression & Bloodline State Machine

```mermaid
stateDiagram-v2
    [*] --> FreshSave_Prologue
    FreshSave_Prologue: Prologue ('20 Years Earlier')<br/>Play as The First Sacrifice vs. Dark Knight

    FreshSave_Prologue --> Bloodline_1: Beat Dark Knight -> Slain by God King
    FreshSave_Prologue --> NegativeBloodline_Loop: Lose to Dark Knight + Tap 'Restart Castle'

    state NegativeBloodline_Loop {
        [*] --> BL_Minus1
        BL_Minus1: Bloodline -1 (Auto-equip Dark Mech Set, Titans Lv 50+)
        BL_Minus1 --> BL_MinusN: Die or Beat God King -> Decrements (BL -2 ... -10)
        BL_MinusN --> UnlockDarkMech: Reach Bloodline -10 ('Delved Too Deeply' Achievement)
    }
    NegativeBloodline_Loop --> Bloodline_1: Select 'Restart Bloodline 1' in Options

    Bloodline_1: Bloodline 1 (Level 1 Starter Gear, Castle Titans Lv 1–15, God King Lv 50)
    Bloodline_1 --> NextBloodline: Player Dies OR Accepts 'Join Me' (Ending A)<br/>OR Beats God King (Ending B) -> Choose 'Continue'

    state "Positive Bloodline Loop (BL 2, 3, ... B)" as NextBloodline {
        [*] --> CastleRun
        CastleRun: Keep 100% Level, XP, Skill Points, Gold & Gear<br/>Bloodline Counter B = B + 1<br/>Cutscene: '20 Years Later' ('Padre, vego vonzé')
        CastleRun --> CastleRun: Die / Ending A / Ending B ('Next Bloodline')
        CastleRun --> RestartBL1: Options -> 'Restart Bloodline 1'<br/>(Resets Castle Titans to BL1 Levels; Keeps All Gear/Stats!)
        RestartBL1 --> CastleRun
        CastleRun --> DungeonSoulCells: Own 'The Infinity Blade' + Tap Dungeon Obelisk
        DungeonSoulCells --> RebirthChamber: Slay Kuero + Gortoel + Ealoseum
        RebirthChamber --> TrueEnding_Choice: Slay Zero Mech + Archarin (Ending C)
    }

    TrueEnding_Choice --> NextBloodline: Select 'Continue Current Game' (Keep All Gear & Gold)
    TrueEnding_Choice --> NewGamePlus: Select 'Start New Game+'

    state "New Game+ Cycle (NG+ 1, 2, ... C)" as NewGamePlus {
        [*] --> NGPlus_Reset
        NGPlus_Reset: Wipe Gold -> 0 & Wipe Inventory -> Starter Loadout<br/>KEEP Character Level & Allocated Skill Points!<br/>Unlock Item Re-Mastery (Item^2, Item^3...)<br/>Unlock NG+ Exclusive Gear & Dark Mech (if BL -10 done)<br/>Baseline Castle Titans Start at Lv 50 * C!
        NGPlus_Reset --> NGPlus_Bloodlines: Run NG+ Bloodlines & Defeat Archarin Again for NG+(C+1)
    }
```

---

### 3.2 Prologue, Death, "Restart Bloodline 1" & Negative Bloodlines

#### 1. The Prologue (*"The Sacrifice"* — 20 Years Earlier)
- On a brand-new save slot, the player immediately enters `NODE_00` in the Throne Room wearing gleaming ancestral plate armor (`Level 20` preset stats: `HP 1000`, `Attack 25`, `Shield 30`, `Magic 1`).
- Guided on-screen prompts teach **Hold Center Block**, **Swipe Slash**, **Left/Right Dodge**, **Counter-Swipe Parry**, **Tap Blue Stab Circle**, and **Super Slash** against **The Dark Knight**.
- **Standard Path:** Upon landing 1–2 counter-hits / completing the Dark Knight tutorial, a non-interactive cutscene plays: the exhausted Sacrifice charges Raidriar on his throne, gets effortlessly disarmed, and is impaled through the chest by Raidriar wielding **The Infinity Blade**. Raidriar whispers over the corpse, and the screen fades to black -> **`20 YEARS LATER`** -> **Bloodline 1** begins at `Character Level 1` (`600 HP`, `14 Attack`, `19 Shield`, `0 Gold`) with the canonical 4-slot starter equipment (`Steel Sword`, `Wooden Shield`, `Leather Armor`, `Steel Helm`, and **no** Magic Ring until purchased in the Store).

#### 2. Secret Easter Egg: Negative Bloodlines (`Bloodline -1` to `Bloodline -10`)
- **Exact Trigger:** During the `NODE_00` Prologue tutorial against the Dark Knight (fresh save or *Options -> Restart Bloodline 1*), when prompted **"Hold Center to Block"**, rapidly tap and release Block without holding it—and **do NOT land counter-hits** on the Dark Knight (landing 1–2 counter-hits triggers Raidriar's scripted cutscene execution). Let the Dark Knight reduce your HP to `0`, and on the Death Modal tap **`"Restart the Castle"`**.
- **Mechanics:**
  - The Bloodline counter decrements into negative integers: **`Bloodline -1`**, **`Bloodline -2`**, ..., **`Bloodline -10`**.
  - The game **temporarily outfits the player with the hidden futuristic `Dark Mech` equipment set** (*Dark X-SC2* sword, *Dark Tempest* shield, *Dark Omega XOS-7* armor, *Dark Halo* helm, *Dark Fusion Ring*).
  - **All regular castle Titans scale immediately to `Level 50+`**, dropping massive endgame Gold and XP!
  - Dying or completing a castle run in Negative Bloodlines decrements `BL` further (`-1 -> -2 -> -3 ...`).
  - **Unlock Reward (*"How'd You Do That?"* / *"Delved Too Deeply"* Achievements):** Entering `Bloodline -1` awards *"How'd You Do That?"*, and reaching **`Bloodline -10`** awards *"Delved Too Deeply"* and permanently unlocks the **`Dark Mech` Set** for purchase in standard positive-Bloodline / **New Game+** Stores. Selecting `"Restart Bloodline 1"` from the Options menu exits Negative Bloodlines into normal `Bloodline 1` (removing the loaned `Dark Mech` pieces while retaining any other Store items purchased and Character XP/Levels earned!).

#### 3. Player Death vs. Replaying `Bloodline 1`
- **On Player Death (Any Regular Titan or Boss):**
  - Whenever Player HP hits `0` against any castle Titan or Boss, an archetype-specific execution animation plays, followed by the Post-Death Summary Modal displaying `XP Earned` and `Gold Retained`.
  - Confirming advances the campaign to **`Bloodline B + 1`** (`SCENE 2`: *"20 Years Later"*), **retaining 100% of Character Level, XP, Skill Points, Gold, and Owned/Mastered Equipment** while resetting the player's castle position to `NODE_01`.
- **"Restart Bloodline 1" (Options Menu Feature):**
  - Accessible at any time from `Character Sheet -> Options -> Restart Bloodline 1`.
  - **Effect:** Resets your active castle position to `NODE_01` and sets the Bloodline counter display & **regular castle Titan levels** back to **`Bloodline 1` (`Lv 1 – 15`)**, while **preserving 100% of your Character Level, Skill Points, Gold, Owned Equipment, Item Mastery XP, and cumulative God King Kill Count (`K`)**!
  - **Design Purpose:** Prevents players from ever getting "soft-locked" if they advance Bloodlines faster than they upgrade their gear, and enables low-level chest/gold speed-farming.

---

### 3.3 Exact Mathematical Enemy Level & Stat Scaling Formulas

#### 1. Bloodline 1 Baseline Node Levels (`Original Game`, `B = 1`, `K = 0` God King Kills)

| Encounter Node | Bloodline 1 Enemy Level | Base HP (`BL1`) | Base Gold Drop (`BL1`) | Base Battle XP (`BL1`) |
| :--- | :---: | :---: | :---: | :---: |
| `Enemy 1` (`NODE_01` River Bridge) | **Lv 1** | `150 HP` | `40 Gold` | `50 XP` |
| `Enemy 2` (`NODE_02` Drawbridge) | **Lv 2** | `210 HP` | `55 Gold` | `70 XP` |
| `Enemy 3` (`NODE_03B` Balcony 1) | **Lv 3** | `275 HP` | `75 Gold` | `95 XP` |
| `Enemy 4` (`NODE_04` Statue Courtyard) | **Lv 3** | `300 HP` | `80 Gold` | `100 XP` |
| `Enemy 5` (`NODE_05` Long Bridge) | **Lv 4** | `380 HP` | `100 Gold` | `130 XP` |
| `Enemy 6` (`NODE_06` Lower Hall Brute/Golem) | **Lv 5** | `520 HP` | `135 Gold` | `175 XP` |
| `Enemy 7` (`NODE_07` Central Stairway) | **Lv 6** | `490 HP` | `140 Gold` | `190 XP` |
| `Enemy 8` (`NODE_08` Balcony 2) | **Lv 7** | `580 HP` | `165 Gold` | `220 XP` |
| `Enemy 9` (`NODE_09` Elevator Brute/Golem) | **Lv 8** | `750 HP` | `210 Gold` | `275 XP` |
| `Enemy 10` (`NODE_10` **The Dark Knight**) | **Lv 12** | `1,150 HP` | `350 Gold` | `450 XP` |
| `Enemy 11` (`NODE_11` **Raidriar, The God King**) | **Lv 50** | `3,500 HP` | `2,500 Gold` | `2,000 XP` |

*(Well/Dungeon shortcut nodes on `BL >= 2`: `Enemy 12` has base offset `+5`, `Enemy 13` has `+7`, `Enemy 14` has `+8` relative to `Enemy 1`.)*

#### 2. Regular Castle Titan Level Scaling Across Bloodlines (`B >= 1`) & NG+ (`C >= 0`)
Let:
- $B \ge 1$ = Current Bloodline number within the current game cycle (`1, 2, 3, ...`).
- $C \ge 0$ = New Game+ Cycle count (`0` = Original Game, `1` = NG+1, `2` = NG+2, ...).
- $L_{\text{node}, 1}$ = The node's Bloodline 1 base level from the table above (`1` through `12`).

Then the exact Titan level at any regular castle node (`Enemy 1`–`Enemy 10`, `Enemy 12`–`Enemy 14`) is:
$$\text{Level}_{\text{Titan}}(B, C) = L_{\text{node}, 1} + 8 \times (B - 1) + 50 \times C + \text{irand}(0, 2)$$

**Concrete Progression Verification:**
- **Bloodline 1 (`B=1, C=0`):** Titans span **`Lv 1` -> `Lv 12`** (Dark Knight), preparing a `Lv 1 -> Lv 6` player to meet the overwhelming `Lv 50` God King.
- **Bloodline 2 (`B=2, C=0`):** Titans span **`Lv 9` -> `Lv 20`** (Dark Knight).
- **Bloodline 3 (`B=3, C=0`):** Titans span **`Lv 17` -> `Lv 28`** (Dark Knight).
- **Bloodline 4 (`B=4, C=0`):** Titans span **`Lv 25` -> `Lv 36`** (Dark Knight) — player typically reaches `Character Lv 20–30` here and slays the `Lv 50` God King for the first time!
- **Bloodline 5 (`B=5, C=0`):** Titans span **`Lv 33` -> `Lv 44`** (Dark Knight), leading up to the `Lv 100` God King (if slain on BL4).
- **New Game+ 1, Bloodline 1 (`B=1, C=1`):** Titans immediately start at **`Lv 51` -> `Lv 62`**!

#### 3. Boss Level Scaling Formulas (Raidriar, Deathless Kings, Zero Mech & Archarin)
Unlike regular castle guards (which scale with Bloodline $B$ and reset if `"Restart Bloodline 1"` is used), **Bosses scale strictly by cumulative defeats ($K$) and New Game+ Cycle ($C$)**:

1. **Raidriar, The God King (`NODE_11`):**
   $$\text{Level}_{\text{GodKing}}(K, C) = 50 + 50 \times K + 50 \times C$$
   where $K \ge 0$ is the number of times Raidriar has been killed in the current cycle:
   - 1st Victory Target ($K=0, C=0$): **Level 50** (stays Lv 50 across BL1, BL2, BL3... until you actually kill him!)
   - 2nd Victory Target ($K=1, C=0$): **Level 100**
   - 3rd Victory Target ($K=2, C=0$): **Level 150**
   - $N$-th Victory Target: **Level $50 \times N$** (scales infinitely: `Lv 200, 250, 300 ... 10,000+`).

2. **The Dungeon Deathless Kings & Rebirth Chamber Bosses (`NODE_15` – `NODE_18`):**
   $$\text{Level}_{\text{Kuero}}(C) = 50 + 100 \times C$$
   $$\text{Level}_{\text{Gortoel}}(C) = 100 + 100 \times C$$
   $$\text{Level}_{\text{Ealoseum}}(C) = 150 + 100 \times C$$
   $$\text{Level}_{\text{ZeroMech}}(C) = 200 + 100 \times C$$
   $$\text{Level}_{\text{Archarin}}(C) = 250 + 100 \times C$$
   *(If re-fought within the same cycle via subsequent Bloodlines without entering NG+, each boss also gains `+50` levels per prior kill in that cycle.)*

#### 4. Enemy Combat Stat & Reward Scaling by Enemy Level ($L$)
Given any enemy's computed $\text{Level} = L$ and archetype multipliers ($M_{\text{HP}}, M_{\text{ATK}}, M_{\text{SHD}}$ — e.g., Assassin `0.85x HP / 1.15x Speed`, Sword & Shield `1.0x`, Brute/Golem `1.35x HP / 1.25x ATK`, Boss `1.8x HP`):
$$\text{EnemyMaxHP}(L) = \text{round}\Big((110 + 48 \times L + 0.65 \times L^2) \times M_{\text{HP}}\Big)$$
$$\text{EnemySlashDamage}(L) = \text{round}\Big((12 + 4.2 \times L + 0.04 \times L^2) \times M_{\text{ATK}}\Big)$$
$$\text{EnemyShieldDrain}(L) = \max\Big(3,\; \text{round}\big((4 + 0.55 \times L) \times M_{\text{ATK}}\big)\Big)$$
$$\text{GoldReward}(L) = \text{round\_to\_5}\Big((32 + 18 \times L + 0.35 \times L^2) \times M_{\text{BossGold}}\Big)$$
$$\text{XPReward}(L) = \text{round\_to\_5}\Big(42 + 22 \times L + 0.20 \times L^2\Big)$$
- In addition, enemy animation playback speed (`AnimRate`) scales smoothly from `1.00x` at `Lv 1` up to `1.38x` cap at `Lv 250+`:
  $$\text{AnimRate}(L) = \min\Big(1.38,\; 1.00 + 0.38 \times \frac{\ln(1 + L / 25)}{\ln(11)}\Big)$$

---

### 3.4 All Three Campaign Endings & Post-Credit Transitions

| Ending ID | Trigger Condition | Interactive Sequence & Narrative Outcome | Game Center Achievement | Post-Credits Progression Effect |
| :--- | :--- | :--- | :--- | :--- |
| **Ending A: Compliance ("Join Me")** | Reduce Raidriar's HP to **`<= 33%`** in `NODE_11`. Raidriar triggers a scripted clash, knocks Siris's sword across the floor, steps back, and extends his hand (*"Join me"*). **Tap Raidriar** instead of your fallen sword within the choice prompt. | Siris lowers his guard, walks to the throne dais, and kneels as Raidriar's new immortal champion/enforcer (mirroring the fate Archarin chose generations ago!). Camera pulls back from the Throne Room as ominous music swells; credits roll. | **`Not In Kansas`** | Keeps 100% Level, Gold & Gear; increments `Bloodline B -> B + 1` (does **not** increment Raidriar kill count $K$, so Raidriar remains at his current level next run). |
| **Ending B: Usurper Victory (Slay the God King)** | At the `<= 33%` HP prompt, **tap your fallen Sword** on the floor. Siris dives, rolls, snatches his blade, and defeats Raidriar's enraged Phase 2 (`33% -> 0% HP`). | Final interactive slash QTE: Siris wrests **The Infinity Blade** from Raidriar and drives it through Raidriar's chest (*"To the victor go the spoils. We will meet again."*). Siris approaches the Throne, touches the glowing armrest console, and a shimmering **3D Hologram of the Citadel & Global Deathless Strongholds** projects into the air, shocking Siris. Credits roll. | **`Now Stay Down!`** | Increments Raidriar kill count $K \leftarrow K + 1$ (next Throne Room visit Raidriar is `Lv +50`), awards Boss Gold/XP, and advances to `Bloodline B + 1` keeping all gear & gold. *(Reminder: Purchase `The Infinity Blade` in Store for `514,900 Gold` to unlock Dungeon Soul Cells!)* |
| **Ending C: True Ending (Rebirth Chamber)** | Own `The Infinity Blade`, insert it into `NODE_14A` Dungeon Obelisk, slay **Kuero**, **Gortoel**, and **Ealoseum**, enter `NODE_18` Rebirth Chamber, and defeat **Zero Mech** + **Archarin** back-to-back with **zero healing pause** between them. | Siris slays Archarin (*"My Master... will avenge me..."* / *"Tell him I'll be waiting."*). Post-credits cutscene in the Rebirth Chamber: Siris activates the central holo-console / tablet, projecting a **rotating 3D Hologram of Planet Earth orbited by a Shattered, Fragmented Moon** — revealing *Infinity Blade* is set thousands of years in Earth's post-apocalyptic future! | **`All Good Things...`** | Presents the **Endgame Modal Choice**:<br/>1. **`Continue Current Game`** (`Bloodline B + 1`, keep all items, gold, and `Dragoor` rewards)<br/>2. **`Start New Game+`** (enter `NG+` Cycle $C + 1$). |

---

### 3.5 New Game+ (`NewGame+`) Exact Rules

Unlocked upon completing **Ending C** (defeating Archarin in `NODE_18`):
1. **Separate Reversible Save Branch (v1.2+):** Starting `NewGame+` prompts confirmation warning that inventory and gold will reset, while allowing the player in Options to switch or maintain multiple Character Slots.
2. **What Carries Over:**
   - **Character Level** (`100%` preserved).
   - **All Allocated & Unspent Skill Points** (`Health`, `Attack`, `Shield`, `Magic` stats `100%` preserved).
   - **CumulativeItemMastery History** (unlocked mastery tier cap increments from `Tier 1` -> `Tier 2` (`Item^2`) on NG+1, `Tier 3` (`Item^3`) on NG+2, and so on without bound!).
3. **What Resets:**
   - **Gold** resets to **`0 Gold`**.
   - **Owned Equipment & Potions** reset to the canonical 4-slot starter loadout (`Steel Sword`, `Wooden Shield`, `Leather Armor`, `Steel Helm`, no Ring).
   - **Bloodline Counter** resets to `NG+ Bloodline 1` (with baseline castle enemies starting at **`Level 50 * C`**!).
4. **Why Players Enter `NewGame+` (Breaking the Level Cap):**
   - In `IB1`, `TotalXP` from each battle is split evenly (`SlotShareXP = floor(TotalXP / N)`) across the `N` occupied equipment slots (`20%` per slot across the 5 slots: Weapon, Shield, Helmet, Armor, Ring; `25%` across 4 slots before owning a Ring). Each unmastered item absorbs its `1/N` share into both its Mastery Bar (`+1` Skill Point on completion) and Character Level XP (`+2` Skill Points per level), while each of the `M` already-mastered items discards its `1/N` share (`((N - M) / N) * TotalXP` Character XP). Once you Master every item in the Original Game Store + `Dragoor` drops (`M = N` on all owned gear), Character Level hits a hard ceiling—unless you enter `NewGame+`, where **every item in the game can be purchased and mastered again (`Item^2`, `Item^3`, ...)** to earn unlimited Skill Points!
   - Exclusive NG+ store items unlock (such as the **`Defense`** shield and **`X-SC2` / `Omega`** endgame gear, plus the **`Dark Mech`** set if `Bloodline -10` was reached).

---

### 3.6 Update 1.3 ("The Arena") — Survivor Mode & 1v1 Multiplayer Mode

Accessed directly from the **Title / Mode Selection Menu** (`Campaign`, `Survivor`, `Multiplayer Arena`):

#### 1. Single-Player Survivor Mode (Endless Arena Gauntlet)
- **Arena Setting:** Takes place inside a dedicated circular gladiatorial stone arena (and rotating castle boss arenas every 5 waves) with **zero map exploration, zero chests, and zero world potions**.
- **Starting State:** Uses the player's active Character or Arena profile starting at Wave 1 with full HP and full Shield.
- **Zero Auto-Heal Rule (Core Tension):**
  - Between waves, **Shield HP refills to 100%**, but **Player Health DOES NOT regenerate automatically**! Whatever exact HP you finish Wave $W$ with is your starting HP for Wave $W + 1$.
  - The **only** ways to recover HP in Survivor Mode are:
    1. Casting **Heal** spells from an equipped Magic Ring during combat.
    2. Dealing hits with a **Drain / Life-Leech** weapon during combat.
    3. Purchasing/equipping higher-Health **Armor/Helmets**, allocating earned **Skill Points into `Health`** (increasing Max & Current HP), or consuming earned Potions in the Inter-Wave Lobby.
- **Inter-Wave Lobby:** After each defeated Titan, the player enters the Arena Equipment & Upgrade screen showing:
  - Current **Wave Survived (`Round W`)**, **Remaining HP**, **Arena Gold Earned**, and next Titan's **Preview Card (Level, HP, Elemental Attack/Resistance)**.
  - Player can buy equipment, swap gear to counter the next Titan's element, allocate Skill Points, or tap **`FIGHT NEXT TITAN`** (or **`SAVE & QUIT`** to resume later).
- **Wave Scaling Formula:**
  $$\text{Level}_{\text{SurvivorTitan}}(W) = \max(1,\; \text{round}(0.5 \times \text{PlayerLevel})) + 3 \times (W - 1) + \sum_{k=1}^{W-1} \lfloor k / 5 \rfloor$$
  - Every `5th` wave (`Wave 5, 10, 15, 20, 25...`) spawns a **Milestone Boss-tier Titan** (*Paladin*, *Iron/Plated Golem*, *Wood Jester / Plated Sorok*, *The Dark Knight*, or *Kuero / Gortoel / Ealoseum*) with `1.5x` Gold/XP payout.
  - On player death (`HP = 0`), final Wave count and Total Score submit to local/Game Center Survivor Leaderboards.

#### 2. Multiplayer Mode (`1v1 Knight vs. Titan` — Local Pass/AI-Sim & P2P Network Spec)
Update 1.3 introduced asymmetric **Knight vs. Titan** competitive duels:
- **Match Format:** **First to 4 Round Wins** (Best-of-7 rounds maximum). Roles are assigned at match start (or selectable in custom/local play: **Player 1 = Knight**, **Player 2 = Titan**; in our recreation, support both local/LAN 2-player and Single-Player **Play AS a Titan vs. AI Knight** mode so the player can experience controlling Titans offline at $0 cost!).
- **15-Second Inter-Round Upgrade Shop & Comeback Gold Formula:**
  - Before Round 1 (and after every round), both competitors enter a **15-second timed Upgrade Shop** (`READY` button locks loadout early).
  - **Comeback Gold Balancing Rule:** To keep matches razor-close across all 7 rounds, **the LOSER of Round $R$ receives `25%` MORE Gold than the WINNER of Round $R$**:
    $$\text{Gold}_{\text{Winner}}(R) = 400 + 350 \times R, \qquad \text{Gold}_{\text{Loser}}(R) = 500 + 440 \times R$$
    - *Knight Shop:* Buys better Swords, Shields, Armor, Rings, and Stats (`HP`, `Attack`, `Shield`, `Magic`).
    - *Titan Shop:* Unlocks the 6 canonical playable IB1 Arena Titan tiers (**1. Horned Guardian -> 2. Feral Troll -> 3. Iron Golem -> 4. Assassin -> 5. Iron Guard -> 6. The God King**) and boosts Titan `Health`, `Attack`, `Chain Dots`, and `Speed`.
- **Knight-Side Multiplayer Combat Adjustments:**
  - **Blue Stab Circles Disabled:** Post-parry/post-dodge blue weak-point reticles do not appear in Multiplayer to keep pacing fast and fair.
  - **Persistent Dizziness Meter:** Parrying or dodging the Titan builds the Titan's stun gauge; conversely, getting guard-broken or hit repeatedly inflicts **lingering Knight Dizziness** (screen blur + sluggish input window).
- **Titan-Side Player Control Scheme (Unique to v1.3 Arena!):**
  When a human controls the **Titan**, the camera sits behind the towering Titan looking down at the smaller Knight, with three specialized touch controls:
  1. **Directional Attack Swipes + Chain Stamina Bar:** Swiping 8 directions queues Titan combo swings (`Left Cleave`, `Right Sweep`, `Overhead Smash`, `Kick/Shield Bash`), consuming segments of a regenerating **Attack Stamina / Chain Timer Bar** at the bottom of the screen.
  2. **Left-Edge Vertical Attack Speed Slider (`Power <-> Speed`):**
     - Dragging the left-thumb slider **UP (`Fast / Light`)** makes Titan swings `1.35x` faster (harder for the Knight to parry, mix-up feints) at `0.70x` damage and lower shield drain.
     - Dragging the slider **DOWN (`Slow / Heavy`)** winds up crushing, delayed `0.72x`-speed blows that deal `1.55x` damage and **shatter Knight shields** (`2.2x` shield drain), baiting early parries!
  3. **Fury Attack (Tapping Floating Skull Icons):**
     - While the Knight is comboing a stunned Titan, **red/orange Skull Icons** pop up randomly across the Titan's screen.
     - Rapidly tapping these Skull Icons fills the Titan's **Fury Meter**; once full, the Titan unleashes an **Unblockable Fury Counter-Combo** (roaring shockwave + rapid multi-hit flurry that forces the Knight into emergency frame-perfect dodges/parries).

---

### 3.7 Complete Game Center Achievements Table (Progression & Story Verification)

Every progression hook in `03_world_story_and_progression.md` maps 1:1 to the official `IB1` achievement triggers:

| Achievement Name | Points | Exact Trigger Condition in Engine |
| :--- | :---: | :--- |
| **`Training Day`** | 10G | Complete the Prologue combat tutorial lessons (`NODE_00`). |
| **`Circle of Life`** | 10G | Complete Bloodline 1 (either die to advance to Bloodline 2 or finish Bloodline 1). |
| **`royal Bloodline`** / **` Dynasty`** | 20G | Reach Bloodline 5 (`Dynasty`: Reach Bloodline 20). |
| **`How'd You Do That?`** | 15G | Enter **Bloodline -1** by losing to the Dark Knight in the Prologue tutorial and restarting the castle. |
| **`Delved Too Deeply`** | 30G | Reach **Bloodline -10** (unlocks `Dark Mech` set in New Game+). |
| **`Not In Kansas`** | 25G | Trigger **Ending A**: Accept the God King's *"Join Me"* offer in `NODE_11`. |
| **`Now Stay Down!`** | 50G | Trigger **Ending B**: Refuse Raidriar and slay the God King (`Level 50+`). |
| **`Usurper`** / **`5x God King`** | 50G | Defeat the God King **5 times** (`Reach Level 250 God King`). |
| **`Waste Not, Want Not`** | 30G | Collect **100%** of chests, spawned gold bags, and potions in a single unbroken Upper Castle run through defeating the God King. |
| **`Prison Break`** | 20G | Insert `The Infinity Blade` into the Dungeon Obelisk (`NODE_14A`) to unlock the 3 Soul Cells (v1.2). |
| **`King Slayer`** | 40G | Defeat all three imprisoned Deathless Kings: **Kuero**, **Gortoel**, and **Ealoseum** (v1.2). |
| **`All Good Things...`** | 75G | Trigger **Ending C (True Ending)**: Destroy **Zero Mech** and defeat **Archarin** in the Rebirth Chamber (`NODE_18`, v1.2). |
| **`Plus Ten`** / **`New Mastery`** | 30G | Complete a Bloodline inside **New Game+** (`C >= 1`, v1.2). |
| **`gladiator`** / **`Survivor`** | 30G | Survive **10 / 25 Waves** in single-player **Survivor Mode** (v1.3). |
| **`Titan Master`** | 25G | Win a full 4-round **Multiplayer Arena** match playing as the Titan / Knight (v1.3). |

---

## 4. Complete Story Script, Cutscenes & Pangean Dialogue

### 4.1 Pangean Linguistic & Voice Synthesis Specification

In *Infinity Blade* (2010), **zero characters speak English aloud**. Every spoken line in the entire game—by The Sacrifice/Siris, Raidriar (The God King), Ealoseum, Archarin, and taunting Titans—is performed in **Pangean**, accompanied by crisp white/gold **English subtitles** in a translucent lower-third cinematic bar.

#### How Chair Entertainment Constructed Pangean
As documented by Chair Entertainment (Donald & Geremy Mustard and audio director Josh Aker) and community archives:
1. **Romance-Latin Phonetic Aesthetic:** Pangean is not a rigid Tolkien-style grammar conlang; it is an atmospheric **ancient-futuristic faux-language** blending **Classical Latin, Castilian Spanish, Italian, and Old French** roots with hard guttural/sibilant Deathless consonants (`v`, `z`, `k`, `r`, `th`, `x`).
2. **Confirmed Canonical In-Game Phrase:**
   - **Spoken Pangean:** ***"Padre, vego vonzé."*** (phonetic: `/ˈpɑː.dreɪ ˈveɪ.ɡoʊ vɒn.ˈzeɪ/`)
   - **Official English Subtitle:** ***"Father, I will avenge you."***
   - *Etymological breakdown:* `Padre` (Latin *pater* / Spanish *padre* = "Father") + `vego` (Romance *ego* / *vengo* = "I / I come to") + `vonzé` (French *venger* / Spanish *vengar* = "avenge").
3. **Phonetic Lexicon & Construction Table (For Phase 2 Voiceover / Procedural TTS Synthesis):**
   So our Phase 2 audio pipeline can voice **every** cutscene with authentic, chilling Pangean delivery matching the English subtitles below, use these consistent Pangean phonetic roots:

| English Concept | Canonical / Reconstructed Pangean Root | Phonetic IPA / Delivery Guide | Source / Etymological Basis |
| :--- | :--- | :--- | :--- |
| *"Father"* | **`Padre`** | `/ˈpɑː.dreɪ/` | Confirmed canonical (`IB1` Cliff Vow). |
| *"I will avenge you"* | **`vego vonzé`** | `/ˈveɪ.ɡoʊ vɒn.ˈzeɪ/` | Confirmed canonical (`IB1` Cliff Vow). |
| *"Bloodline / Kin"* | **`Sanguis` / `Sangra`** | `/ˈsɑːŋ.ɡwɪs/`, `/ˈsɑːŋ.ɡrɑː/` | Latin *sanguis* ("blood / lineage"). |
| *"Sacrifice"* | **`Sacra` / `Viktima`** | `/ˈsɑː.krɑː/` | Latin *sacrificium* (whispered by Raidriar). |
| *"God King / Master"* | **`Dei Rex` / `Domino`** | `/ˈdeɪ.i ˈrɛks/`, `/ˈdɒ.mɪ.noʊ/` | Latin *Deus Rex* / *Dominus*. |
| *"Immortal / Deathless"* | **`Inmortis` / `Aeterni`** | `/ɪn.ˈmɔːr.tɪs/`, `/aɪ.ˈtɜːr.ni/` | Matches Dark Knight's sword `Aeternum`. |
| *"The Blade / Sword"* | **`Gladia` / `Lamina`** | `/ˈɡlɑː.di.ɑː/`, `/ˈlɑː.mɪ.nɑː/` | Latin *gladius* / *lamina*. |
| *"Join me / Serve"* | **`Junge me` / `Servire`** | `/ˈjuːn.ɡeɪ meɪ/`, `/sɛr.ˈviː.reɪ/` | Latin *iunge me* / *servire*. |
| *"Die / Death"* | **`Morire` / `Mortis`** | `/mɔː.ˈriː.reɪ/`, `/ˈmɔːr.tɪs/` | Romance *morir* / *mors*. |
| *"Fool / Mortal"* | **`Stulto` / `Mortalis`** | `/ˈstuːl.toʊ/`, `/mɔːr.ˈtɑː.lɪs/` | Latin *stultus* / *mortalis*. |
| *"Wait / Behold"* | **`Mane` / `Ecce`** | `/ˈmɑː.neɪ/`, `/ˈɛk.keɪ/` | Latin imperative. |

---

### 4.2 Complete Scene-by-Scene Cutscene Choreography & Verbatim Script

Every cutscene in `IB1` renders **in-engine in real time** wearing the player's **currently equipped Armor, Helmet, Sword, and Shield** (critical immersion detail: never use pre-rendered video that overrides player gear!).

---

#### SCENE 1: Opening Prologue — *"The Sacrifice"* (`NODE_00`)
- **Trigger:** Launching a new campaign save slot.
- **Title Card Overlay:** White serif capitals fading in over black with low cello drone:
  > **`THE DARK CITADEL`**  
  > *(Sub-card on transition:)* **`20 YEARS LATER`** *(after execution)*
- **Camera & Choreography:**
  1. Wide crane shot sweeping through the shattered open roof of the **Throne Room** (`NODE_11`/`NODE_00`). Seated motionless on the monolithic stone throne at the far end is **Raidriar, The God King**, resting both gauntleted hands atop the pommel of **The Infinity Blade**, its split-pronged silver-white edge humming with faint blue-white energy.
  2. Beside the steps stands **The Dark Knight** in black horned plate (`Aeternum` + `Aegis`).
  3. **The First Sacrifice** (the ancestor — canonically an earlier amnesiac rebirth/lineage vessel in ancestral silver plate) strides into the chamber, draws his sword, and points it at Raidriar.
- **Dialogue & Subtitles:**
  - **The Sacrifice** *(spoken Pangean: `"Dei Rex! Tua tirania finire hodie!"`)*:
    > *(Note: In v1.0, the Ancestor delivers a fierce Pangean challenge cry; Raidriar does not deign to speak, merely lifting two fingers from the hilt of the Infinity Blade to motion the Dark Knight forward.)*
  - **Interactive Tutorial Combat (`Training Day`):** Player fights and defeats **The Dark Knight** (`Block` -> `Dodge` -> `Parry` -> `Slash` -> `Stab` -> `Super`).
- **Post-Tutorial Execution Cutscene:**
  1. The Dark Knight drops to one knee, defeated. Breathing heavily, the Sacrifice sprints toward the Throne, leaping upward for an overhead strike at Raidriar.
  2. **Raidriar** moves with blinding, inhuman speed: rising from the throne, he catches the Sacrifice's wrist mid-air, shatters his guard with a backhand blow sending his sword skittering across the flagstones, and **drives The Infinity Blade straight through the Sacrifice's breastplate**.
  3. Glowing cyan-gold **Infinity Blade rings** flare along the fuller of the sword as it samples/drains the warrior's essence (testing whether the blade has awakened yet).
  4. **Raidriar** *(leaning close to the dying warrior's ear, cold metallic baritone whisper in Pangean: `"Sacra... nondum..."`)*:
     > *(Visual storytelling beat — Raidriar pulls the blade free, lets the lifeless body slump down the throne steps, and turns back toward his throne in cold disappointment as thunder rumbles.)*
  5. Smash cut to black.

---

#### SCENE 2: Generational Time-Skip & The Cliffside Vow (`CUT_20YR` -> `NODE_01`)
- **Trigger:** Immediately after the Prologue execution (`Bloodline 1`), and after **every** subsequent Player Death or Ending loop (`Bloodline 2, 3, ..., N`).
- **Generational Time-Skip Card Rule:**
  - Transition into **Bloodline 1**: Displays **`20 YEARS LATER`** (`BLOODLINE 1`).
  - Transition into **Bloodline $B \ge 2$**: Randomly selects **`18 YEARS LATER`**, **`19 YEARS LATER`**, **`20 YEARS LATER`**, or **`21 YEARS LATER`** above **`BLOODLINE B`** (reflecting each new descendant coming of age to take up the ancestral armor!).
- **Camera & Choreography:**
  1. Low-angle dolly around a rocky crag overlooking the river gorge (`NODE_01`), wind whipping grass and cape fabric; the towering spire of the Dark Citadel looms against the clouds in the background.
  2. The new **Descendant (Siris)** kneels beside a stone cairn/memorial holding his father's helmet, rises, locks the helmet (`currently equipped Helmet`) onto his head, draws his `currently equipped Sword`, and gazes up at the Citadel.
- **Dialogue & Subtitles (Iconic Canonical Line):**
  - **Siris / The Descendant** *(spoken Pangean)*: ***"Padre, vego vonzé."***
  - **English Subtitle:**
    > **"Father, I will avenge you."**
- **Transition:** Camera seamlessly arcs behind Siris's left shoulder onto the Cobblestone Bridge spline (`NODE_01`), transitioning without a loading screen into exploration!

---

#### SCENE 3: Mid-Castle Titan Taunts & Player Death Cutscenes

##### A. Pre-Battle Titan Taunts (Randomly selected when entering `PreCombatInspection`)
Humanoid Sword/Dual/Heavy Titans speak short Pangean taunts with English subtitles before combat (Brutes/Trolls/Golems emit wordless guttural roars):
1. *(Pangean: `"Alia viktima pro Domino!"`)* -> **"Another lamb for the Master!"**
2. *(Pangean: `"Tua sanguis lavare haec petra."`)* -> **"Your blood will stain these stones."**
3. *(Pangean: `"Nulla mortalis transire!"`)* -> **"No mortal passes here!"**
4. *(Pangean: `"Veni, parvus eques — morire!"`)* -> **"Come then, little knight — die!"**
5. **The Dark Knight (`NODE_10` Antechamber)** *(silent slow sword-point salute toward the player, slamming `Aeternum` against `Aegis` with a resonant metallic boom — the Dark Knight never speaks).*

##### B. Mid-Castle Player Death Cutscene (`Enemy 1`–`Enemy 10`, `Enemy 12`–`Enemy 14`)
- When Player HP hits `0`, Siris drops to his knees clutching his side, sword falling from his fingers.
- The victorious Titan steps forward and delivers an archetype-specific execution blow (camera cuts dynamically to silhouette/skyward angle at moment of impact as Siris's helmet rolls across the stones).
- Fade to black -> Summary Modal (`XP Earned`, `Gold Kept`, **`Start Bloodline B + 1`**) -> `SCENE 2` (*"Father, I will avenge you."*).

---

#### SCENE 4: Throne Room Entry — Confronting Raidriar (`NODE_11`)
- **Trigger:** Stepping past the fallen Dark Knight (`NODE_10`) up the marble steps into the Throne Room (`NODE_11`).
- **Camera & Choreography:**
  1. Siris walks slowly into the sunlit circular arena, weapon drawn.
  2. **Raidriar** rises from his stone throne, lifting **The Infinity Blade** into a one-handed guard.

##### Variant 4A — Standard Confrontation (`K = 0`, Player NOT Wielding The Infinity Blade)
- **Raidriar** *(spoken Pangean: `"Ita... circulus manet. Sanguis crevit, sed mortalis es."`)*:
  > **"So, the cycle continues. Your bloodline has grown strong... yet you remain mortal."**
- **Siris** *(spoken Pangean: `"Hodie tua vita finire, Dei Rex!"`)*:
  > **"Today your reign ends, God King!"**
- **Raidriar** *(spoken Pangean: `"Non est tibi occidere deum. Veni!"`)*:
  > **"It is not for one such as you to kill a god. Come!"**

##### Variant 4B — Return Confrontation After Already Slaying Raidriar (`K >= 1` or Wielding `The Infinity Blade`)
*(Crucial lore foreshadowing before the Rebirth Chamber reveal — Raidriar is alive again in a new Deathless clone body!)*
- **Siris** *(shocked, stepping back — Pangean: `"Quomodo?! Te occidi!"`)*:
  > **"How?! I killed you with my own hands!"**
- **Raidriar** *(cold laugh — Pangean: `"Stulto mortalis. Ego sum Inmortis! Redde mihi Gladiam meam!"`)*:
  > **"Foolish mortal. Death cannot hold me! Now return what belongs to me!"**

##### Variant 4C — Player Defeated by Raidriar in Combat (`HP = 0` in `NODE_11`)
- Raidriar parries Siris's final desperate swing, kicks him to the flagstones, and impales him with The Infinity Blade just like his father before him.
- **Raidriar** *(spoken Pangean: `"Idem finis... sicut patres tui. Proxima generatio fortasse..."`)*:
  > **"The same end as your ancestors before you. Perhaps the next generation will prove worthy..."**

---

#### SCENE 5: Mid-Fight *"Join Me"* Disarm Choice & Ending A (`NODE_11` at `<= 33%` God King HP)
- **Trigger:** The first time in a fight that Raidriar's HP drops to **`<= 33%` of Max HP**.
- **Camera & Choreography:**
  1. Blades lock in a blinding shower of sparks! Raidriar twists his wrist with overwhelming Deathless strength, hurling Siris backward onto one knee; **Siris's sword skitters halfway across the stone floor** between them.
  2. Instead of striking the killing blow, Raidriar lowers The Infinity Blade and extends his open left hand toward Siris.
- **Dialogue & Subtitles:**
  - **Raidriar** *(spoken Pangean: `"Mane! Virtutem tuam probasti. Junge me — servi mihi, et simul regnabimus!"`)*:
    > **"Wait! You have proven your worth. Join me — serve at my side!"**
- **Interactive On-Screen Prompt (No HUD Timer — Waits for Player Tap):**
  - **Blue Interactive Circle #1 (On Raidriar's Extended Hand):** Label / Action = **Join the God King** (`Ending A`).
  - **Blue Interactive Circle #2 (On Player's Fallen Sword on Floor):** Label / Action = **Refuse & Fight On** (`Phase 2`).

##### Outcome 5A — Player Taps Raidriar (**Ending A: *"Not In Kansas"***)
- **Choreography:** Siris stares at his fallen blade, then slowly rises, walks to Raidriar's side, and kneels before the Throne. Raidriar places a hand on his shoulder and activates the Throne hologram showing the wider world.
- **Dialogue & Subtitles (Canonical Ending A Quote):**
  - **Raidriar** *(spoken Pangean: `"Olim mortalis fui, sicut tu. Sed sunt hostes extra... multo pejores quam ego. Ad pugnandum eos, mihi opus est campione forti."`)*:
    > **"I was once a mortal, much like you. But there are things out there... worse than me. To fight them, I need a strong champion by my side."**
- **Credits & Achievement:** Unlocks **`Not In Kansas`**, rolls credits, then transitions to `Bloodline B + 1`.

##### Outcome 5B — Player Taps Fallen Sword (**Refusal -> Phase 2 Boss Fight**)
- **Choreography:** Siris lunges forward, snatches his sword off the flagstones, rolls back to his feet, and snaps his shield up into guard!
- **Dialogue & Subtitles:**
  - **Siris** *(spoken Pangean: `"Numquam! Pro patre meo!"`)*:
    > **"Never! I will only see you dead!"**
  - **Raidriar** *(enraged — Pangean: `"Ergo morire sicut ceteri!"`)*:
    > **"Then die like all the rest!"**
- **Gameplay Effect:** Boss fight resumes immediately with Raidriar at `33% HP` in **Enraged Phase 2** (`1.18x` attack combo speed, 5–6 hit flurries, frequent shield-shattering kicks).

---

#### SCENE 6: Slaying the God King & Ending B (`NODE_11` at `0%` God King HP)
- **Trigger:** Depleting Raidriar's remaining HP after refusing `"Join Me"`.
- **Interactive Finisher & Choreography:**
  1. Raidriar staggers, dropping to one knee as **The Infinity Blade** slips from his grasp and clatters onto the dais!
  2. **Interactive Finisher Swipe Prompt:** Screen enters dramatic slow-motion; player performs final directional slash!
  3. Siris snatches up **The Infinity Blade**, spins, and **drives Raidriar's own Infinity Blade deep through the God King's chest**—the exact mirror reversal of the Prologue!
  4. **Crucial Lore Visual:** As the Infinity Blade pierces Raidriar, **all circular rings along the blade's core ignite in blinding cyan-white fire**, violently destabilizing Raidriar's QIP (Quantum Identity Pattern) with an ear-splitting electronic-mystical shriek!
- **Dialogue & Subtitles (Canonical Raidriar Defeat Quote):**
  - **Raidriar** *(gasping in shock as the blade burns his QIP — Pangean: `"Victori spolia... Nos iterum videbimus..."`)*:
    > **"To the victor go the spoils. We will meet again."**
- **Throne Hologram Reveal:**
  1. Raidriar collapses lifelessly. Holding the glowing Infinity Blade, Siris notices a pulsing blue panel on the armrest of the empty stone Throne.
  2. Siris touches the panel: sleek **holographic emitters** rise out of the ancient stone, projecting a **giant cyan 3D wireframe hologram of the globe dotted with glowing Deathless Citadel beacons** filling the Throne Room!
  3. Siris stares upward in awe, realizing Raidriar was only one piece of a vast planetary network.
- **Credits & Achievement:** Unlocks **`Now Stay Down!`**, rolls credits, awards Boss Gold/XP, increments $K \leftarrow K + 1$, and transitions to `Bloodline B + 1`.

---

#### SCENE 7: The Dungeon Obelisk & The Three Imprisoned Deathless Kings (`NODE_14A` – `NODE_17`, Update 1.2)

##### A. Activating the Obelisk (`NODE_14A`)
- **Choreography:** In the center of the subterranean rotunda, Siris holds **The Infinity Blade** inverted with both hands and plunges it down into the keyhole slot of the white stone Obelisk.
- **Visual/Audio:** Mechanical locks disengage beneath the stone floor; blue Deathless circuitry lines ignite across the walls and split open the three heavy **Soul Cell** blast doors (`Left`, `Center`, `Right`). Unlocks **`Prison Break`** achievement.

##### B. Soul Cell Center — **Kuero** (`NODE_15`, Level 50+)
- **Choreography:** Siris enters the cyan-lit center containment cell. From the shadows drops **Kuero**, a gaunt, hooded `RIG_C_DUAL` Deathless assassin-king who hisses and draws twin *Wormwood* katanas, testing the unsealed air after centuries of QIP imprisonment.
- **Dialogue & Subtitles:**
  - *(Canonical note: Kuero has no conversational English dialogue — he lets out a rasping, echoing Pangean hiss/laugh `"Libertas... per sanguinem!"` / un-subtitled guttural Deathless war cry and immediately lunges!)*
- **Post-Fight:** Siris strikes Kuero down with the charged Infinity Blade; Kuero's QIP shatters permanently in a burst of cyan sparks (`True Death`). Awards **`Dragoor Scale` (Magic Ring)** + `Chest #8`.

##### C. Soul Cell Right — **Gortoel** (`NODE_16`, Level 100+)
- **Choreography:** Massive iron chains snap as **Gortoel**, a monstrous, hulking `RIG_D_GIANT` Deathless King whose mind degraded over centuries in his Soul Cell, lumbers forward wielding a skeleton-bound stone pillar and bellows a ground-shaking roar.
- **Dialogue & Subtitles:**
  - *(Canonical note: Gortoel lacks speech due to centuries of feral degradation — pure monstrous roar choreography.)*
- **Post-Fight:** Siris fells the giant and permanently severs Gortoel's QIP with the Infinity Blade. Awards **`Dragoor Bone` (Shield: Fire, Shock & Drain Immunity)** + `Chest #9`.

##### D. Soul Cell Left — **Ealoseum** (`NODE_17`, Level 150+)
- **Choreography:** Inside the grandest left containment chamber stands **Ealoseum**, towering in resplendent golden `RIG_B_BRUTE` Deathless war-plate (*The Enslaver* + *Vulcanis*). Seeing The Infinity Blade glowing in Siris's hand, Ealoseum realizes what Raidriar's generational bloodline experiment has finally accomplished.
- **Dialogue & Subtitles (100% Verbatim Canonical Script from `IB1` v1.2):**
  - **Ealoseum** *(looking at the awakened Infinity Blade — Pangean: `"Ille viam invenit, nonne?"`)*:
    > **"He's found a way, hasn't he?"**
  - **Siris** *(raising his guard — Pangean: `"Quis es tu? Cur hic clausus es?"`)*:
    > **"Who are you? Why are you imprisoned here?"**
  - **Ealoseum** *(drawing his massive blade — Pangean: `"Gladia quam tenes — scisne quid significet? Quid possit? Non... video te tantum pupam esse. Veni igitur — tempus est uni nostrum vere morire."`)*:
    > **"The blade you hold - do you know what it means? What it's capable of? No - I see you are merely a puppet. Come then — it is time for one of us to truly die."**
- **Post-Fight:** Siris defeats Ealoseum and impales him with The Infinity Blade, permanently annihilating the third Deathless King's QIP! Awards **`Dragoor Blade` (Sword)** + `Chest #10` + **`King Slayer`** achievement. Back in `NODE_14A`, the fourth massive **Sci-Fi Blast Door** hisses open, revealing glowing white corridor lights beyond!

---

#### SCENE 8: The Rebirth Chamber — Zero Mech, Archarin & The True Ending (`NODE_18`, Update 1.2)

##### A. Entering the Rebirth Chamber & Zero Mech (`Enemy 18A`, Level 200+)
- **Choreography:**
  1. Siris steps out of the medieval dungeon stone straight into a **gleaming white high-tech genetics & robotics laboratory** (`NODE_18`). Flanking the walls are dozens of illuminated glass **clone vats containing naked, slumbering replacement bodies of Raidriar and other Deathless**!
  2. Heavy hydraulic footsteps shake the deck: **Zero Mech**—a towering 4.5-meter bipedal mechanized war-suit armed with giant *X-SC2* ceramic blade and *X-Shield*—powers up with synthesized robotic bass tones (`Quote_ZeroMech`) and charges!
- **Boss Fight Phase 1:** Player battles **Zero Mech** (`Lv 200+`).

##### B. Zero Mech Wreckage & Archarin's Twist Monologue (`Enemy 18B`, Mirrored Player Stats / Lv 250+ Tier — Zero Heal Break!)
- **Choreography:**
  1. Siris slices through Zero Mech's central power core! Sparks and hydraulic smoke erupt as the mech crashes to its knees and its chest cockpit hisses open.
  2. Out of the smoking wreckage climbs **Archarin**—an armored warrior in ancestral *Blue Steel* helm and *Plate Armor*, wielding *Claymourn* and *Tempest*, mocking Siris with a slow clap!
- **Dialogue & Subtitles (100% Verbatim Canonical Script from `IB1` v1.2):**
  - **Archarin** *(stepping down from the smoking Zero Mech with a dark smirk — Pangean: `"Heh — sanguis vere fortis crevit. Admirabilis es."`)*:
    > **"Heh - the bloodline has indeed grown strong. You are most impressive."**
  - **Siris** *(staggering back, recognizing the armor/lineage — Pangean: `"Quid... Quis es tu?"`)*:
    > **"Wha... Who are you?"**
  - **Archarin** *(gesturing to the clone vats and the glowing Infinity Blade — Pangean: `"Nostra stirps Domino bene servivit. Gladiam temperavimus, et potestatem ejus probavimus occidendo Inmortes hic clausos."`)*:
    > **"Our kin have served the God King well. We have tempered the Blade, and proven its power by killing the Deathless imprisoned here."**
  - **Siris** *(furious, gripping the Infinity Blade — Pangean: `"QUIS ES TU!"`)*:
    > **"WHO ARE YOU!"**
  - **Archarin** *(drawing his sword & shield — Pangean: `"Electus fui. Optio data est. Elegi servire — gustare inmortalitatem, aperire potestatem gladiae et reddere Domino nostro."`)*:
    > **"I was... chosen. Offered a choice. I chose to serve - to taste immortality, to unlock the power of the sword and return it to our Master."**
  - **Siris** *(pointing the Infinity Blade at him — Pangean: `"Dei Rex mortuus est — occisus hac ipsa gladia!"`)*:
    > **"The God King is dead - killed by this very blade!"**
  - **Archarin** *(scoffing as the empty Raidriar clone pod behind him flickers — Pangean: `"Hmph. Stultus es, caecus veritati mundi circum te."`)*:
    > **"Hmph. You are a fool, blind to the truth of the world around you."**
- **Boss Fight Phase 2 (Immediate Back-to-Back):** Combat begins **immediately** against **Archarin** (who dynamically mirrors `100%` of the Player's Max HP and `1.15x` Base Slash Damage, floor `12,000 HP`) with **no exploration phase, no inventory potion heal, and no automatic HP or Shield refill**—player keeps exact remaining HP and Shield durability from Zero Mech!

##### C. Defeating Archarin & Ending C Post-Credits True Reveal (*"All Good Things..."*)
- **Choreography & Final Exchange:**
  1. Siris breaks Archarin's guard and runs his treacherous ancestor/kinsman through with **The Infinity Blade**, burning out Archarin's gifted Deathless QIP forever.
  2. **Archarin** *(collapsing, coughing blood — Pangean: `"Dominus meus... me vindicabit... Ille jam renatus est..."`)*:
     > **"My Master... will avenge me... He lives even now..."**
  3. **Siris** *(pulling the Infinity Blade free, resolute — Pangean: `"Dic illi... ego exspectabo."`)*:
     > **"Tell him I'll be waiting."**
- **Credits Roll -> Post-Credits Sci-Fi Reveal Cutscene:**
  1. After the credits conclude, the camera fades back into the quiet, humming **Rebirth Chamber** (`NODE_18`). Notice one of Raidriar's stasis clone vats in the background now stands **open and empty**!
  2. Siris steps up to the sleek central Deathless holo-emitter console (activated by a glowing futuristic tablet/pad interface).
  3. A breathtaking blue-and-amber **3D Planetary Hologram** blooms into the center of the chamber: slowly rotating in mid-air are the unmistakable continents of **Planet Earth**, and orbiting Earth in a ring of debris is a **catastrophically shattered, broken Moon** (canonically *"Heaven"*, destroyed millennia ago when the Worker of Secrets / Ausar shattered lunar civilization, plunging humanity back into techno-feudalism!).
  4. Camera pushes slowly into the shattered Moon and glowing Deathless Vault coordinates—setting up *Infinity Blade: Awakening* and Siris's quest to find **The Worker of Secrets**—before cutting to black and unlocking **`All Good Things...`** and **New Game+**.

---

### 4.3 Narrative Bridge Summary (*Infinity Blade: Awakening* & Patch 1.4 Context)

For complete lore accuracy in item descriptions (`v1.4` items like `RookBane` encounter gear) and environmental details:
- **Who "The Sacrifice / Siris" Truly Is:** Unbeknownst to Raidriar and to Siris himself during `IB1`, the Bloodline of Sacrifices was descended from (and carried the wiped, reincarnated QIP of) **Ausar the Vile**, the ancient Deathless tyrant who originally locked **The Worker of Secrets (Galath)** inside the Vault of Tears and died fighting Raidriar on the Plains of Koroth.
- **Why Raidriar Ran the Bloodline Ritual:** When Raidriar claimed the dormant Infinity Blade from Ausar's corpse, the sword was incomplete/uncalibrated. Raidriar discovered that slaying descendants of Ausar's bloodline slowly charged/attuned the Infinity Blade's QIP-disruptor rings—intending to take the fully awakened sword back before any mortal grew strong enough to beat him. Archarin (an earlier Sacrifice who accepted `"Join Me"`) oversaw the final Soul Cell live-fire tests (`Kuero`, `Gortoel`, `Ealoseum`) in the basement so Archarin could return the completed Infinity Blade to Raidriar's freshly reborn clone body!
- **V1.4 *Content Pack #4* Encounter Hook:** Adds **RookBane** into late-game / NG+ castle high-tier encounter pools (`NODE_08` / `NODE_09` / `Survivor Mode`), visually foreshadowing the Deathless bounty hunters pursuing Siris after he escapes Lantimor with the awakened Infinity Blade.

---

## 5. Engineering Data Schema Summary (Ready for Phase 2 Implementation)

To wire `03_world_story_and_progression.md` directly into the Phase 2 engine without guesswork, implement these four JSON/Struct state tables:

1. **`CastleNodeGraph` (`19` nodes: `NODE_00`..`NODE_18`):**
   - `nodeId`, `sceneAsset`, `entrySplineTrack`, `panLimitsYawPitch`, `encounterSpec` (`archetypePool`, `baseLevelBL1`, `isBoss`), `fixedChestId` (`Chest_01`..`Chest_10` or `null`), `pickupAnchors[]` (`3D transform`, `baseProb`, `panHint`), `outgoingLinks[]` (`targetNodeId`, `uiScreenAnchor3D`, `unlockPredicate`).
2. **`SaveSlotState` (`3` independent character slots per v1.2):**
   - `mode` (`Prologue` | `OriginalGame` | `NegativeBloodline` | `NewGamePlus`), `ngPlusCycle` ($C \ge 0$), `bloodline` ($B \in \mathbb{Z}$), `godKingKills` ($K \ge 0$), `currentNodeId`, `soulCellsCleared` (`{kuero, gortoel, ealoseum}` booleans), `darkMechUnlockedForNGPlus` (boolean), `runSpawnedTreasures` / `runCollectedTreasures` (for *"Waste Not, Want Not"*).
3. **`CutsceneManifest` (`Scenes 1–8` + variants):**
   - Real-time skeletal animation tracks referencing player's active equipment meshes + `pangeanAudioClipId` + `englishSubtitleText` + `interactiveChoiceNodes` (Scene 5 Raidriar hand vs. fallen sword).
4. **`ArenaState` (v1.3 `Survivor` & `Multiplayer`):**
   - `survivorWave` ($W \ge 1$), `survivorPersistentHP`, `survivorGold`; `mpRound` ($1..7$), `knightWins` ($0..4$), `titanWins` ($0..4$), `titanSpeedSliderValue` ($[-1.0, +1.0]$), `titanFuryCharge` ($[0.0, 1.0]$).
