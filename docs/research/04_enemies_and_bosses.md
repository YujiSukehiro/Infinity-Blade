# Infinity Blade I (2010–2011) — Complete Enemies, Bosses & AI Moveset Bible

> **Document Scope & Version Authority:** This specification covers **100% of enemies ("Titans"), mini-bosses, secret bosses, Deathless Kings, and final bosses** in the original **Infinity Blade (IB1)** by Chair Entertainment / Epic Games across all historical releases:
> - **v1.0 Base Game** (December 9, 2010)
> - **v1.1 Content Pack #1** (December 21, 2010 — added *Marrow Fiend* & Drain element)
> - **v1.2 Content Pack #2: *The Deathless Kings*** (March 2, 2011 — added the Dungeon, *Kuero*, *Gortoel*, *Ealoseum*, *Zero Mech*, *Archarin*, Dual-Wielding Titans *Wood Jester* & *Plated Sorok*, *Warden*, *Iron Guard*, *Cavalier*, *Knight Templar*, *Rogue Knight*, and New Game+)
> - **v1.3 Content Pack #3: *The Arena*** (May 19, 2011 — added Survival Mode & Asynchronous Multiplayer playable Titans)
> - **v1.4 Content Pack #4** (October 5, 2011 — *Awakening* tie-in, added *Rookbane*)
>
> **Strict IB1 vs. IB2/IB3 Boundary:** In **IB1**, the player character (*The Sacrifice* / *Siris* / *Descendant*) **always** fights in the **One-Handed Sword + Shield** stance. Player Dual-Wielding, Player Two-Handed Heavy stances, Gem Slotting, Exclamation-Mark Break Counters (`! ! !`), Perfect Block stuns, and Quadrupedal "Monstrosity" rigs (*MX-Goliath*, *Gargap*, *Moss Golem*) are **IB2/IB3 sequel features** and do **not** exist in IB1. However, **IB1 enemies** *do* span five distinct skeletal/weapon classes—including Dual-Wielders (added in v1.2), Towering Disarmable Club/Axe Giants, and Mechanical Golems/Mechs.

---

## Table of Contents

1. [Enemy Skeletal Rig Classes & Architecture](#1-enemy-skeletal-rig-classes--architecture)
2. [Complete IB1 Bestiary (All 28 Canonical Titans & Bosses)](#2-complete-ib1-bestiary-all-28-canonical-titans--bosses)
3. [Procedural Titan Naming, Palettes, Scaling & Drop Formulas](#3-procedural-titan-naming-palettes-scaling--drop-formulas)
4. [Master Enemy AI State Machine & Defensive Interaction Rules](#4-master-enemy-ai-state-machine--defensive-interaction-rules)
5. [Attack-by-Attack Choreography & Telegraph Tables (All 5 Rigs)](#5-attack-by-attack-choreography--telegraph-tables-all-5-rigs)
6. [Every Boss & Unique Encounter Specification](#6-every-boss--unique-encounter-specification)
   - [6.1 The Dark Knight (Prologue, Negative Bloodlines & Gatekeeper)](#61-the-dark-knight-prologue-negative-bloodlines--gatekeeper)
   - [6.2 Castle Mini-Bosses (Horned Guardian, Marrow Fiend, Giants & Golems)](#62-castle-mini-bosses-horned-guardian-marrow-fiend-giants--golems)
   - [6.3 Raidriar, The God King (Throne Room Final Boss)](#63-raidriar-the-god-king-throne-room-final-boss)
   - [6.4 The Three Imprisoned Deathless Kings (Kuero, Gortoel, Ealoseum)](#64-the-three-imprisoned-deathless-kings-kuero-gortoel-ealoseum)
   - [6.5 Zero Mech (Rebirth Chamber Penultimate Boss)](#65-zero-mech-rebirth-chamber-penultimate-boss)
   - [6.6 Archarin, The Blood Slave (True Final Boss & Ancestor Twist)](#66-archarin-the-blood-slave-true-final-boss--ancestor-twist)
7. [Survival Arena & Playable Multiplayer Titan Specs (v1.3)](#7-survival-arena--playable-multiplayer-titan-specs-v13)

---

## 1. Enemy Skeletal Rig Classes & Architecture

Every enemy in *Infinity Blade I* is built on one of **five master skeletal rigs (`RigClass`)**. Variants within a rig share core locomotion, hit-react, block/evade, and base combo animations while swapping modular meshes (Helmet, Armor/Body, Right-Hand Weapon, Left-Hand Shield/Offhand), voice pitch filters, speed scalars, elemental affinities, and boss-specific Fury/Stepback chains.

| Rig ID | Rig Archetype Name | Height / Scale vs. Player (`1.83 m` / `1.00x`) | Weapon & Offhand Configuration | Unparryable Physical Moves | Disarmable? | Canonical IB1 Members (Count = 28) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`RIG_A_KNIGHT`** | **Human-Sized Light Sword & Shield** | `1.00x – 1.08x` (`1.83m – 1.98m`) | 1H Sword (R) + Medium/Light Shield (L) | Roundhouse Kick, Spinning Back-Kick, Quick Shield Jab | No (except Raidriar cinematic) | Hedge Knight, Assassin, Cavalier, Iron Guard, Knight Templar, Rogue Knight, **Raidriar**, **Archarin** *(8)* |
| **`RIG_B_BRUTE`** | **Large Armored Sword & Shield** | `1.25x – 1.40x` (`2.28m – 2.56m`) | Heavy 1H Blade/Mace (R) + Tower/Heavy Shield (L) | Lunging Shield Bash, Front Stomp Kick, Backhand Gauntlet Punch | No | Horned Guardian, Storm Paladin, Inferno Paladin, Frozen Paladin, Venom Paladin, Brute, Marrow Fiend, Rookbane, **The Dark Knight**, **Ealoseum** *(10)* |
| **`RIG_C_DUAL`** | **Dual-Wielding Acrobat / Blademaster** *(v1.2+)* | `1.05x – 1.28x` (`1.92m – 2.34m`) | Matched Twin Blades / Scythes / Katanas (R + L) | Handspring Flip Kick, Spinning Sweep Kick, Jumping Knee | No | Wood Jester, Plated Sorok, **Kuero** *(3)* |
| **`RIG_D_GIANT`** | **Towering Organic Giant (Club/Axe/Pillar)** | `1.85x – 2.20x` (`3.38m – 4.02m` / ~12–14 ft) | 1H Giant Club/Axe/Mace *or* 2H Tree Trunk / Stone Pillar (no shield) | Foot Stomp Shockwave, Left Fist Haymaker, Headbutt / Grab Slam | **Yes** (drops primary weapon or swaps trunk/brawler) | Feral Troll, Executioner, Warden, **Gortoel** *(4)* |
| **`RIG_E_MECH`** | **Mechanical Automaton & Exo-Mech** | `1.80x – 2.15x` (`3.30m – 3.93m` / ~11–13 ft) | Dynamo Club / Ceramic Blade (R) + Integrated Forearm Shield Plate (L) | Hydraulic Shield Ram, Ground Shock Slam, Piston Uppercut | No | Iron Golem, Plated Golem, **Zero Mech** *(3)* |

> [!NOTE]
> **Clarifying Common Trilogy Name Confusions for Engineers:**
> - **Plated Guard** (two-handed claymore human knight wearing *Dark Plate* with *Pinion*), **Bone Fiend / Bone Demon**, **Feral Knight**, and **Tormentor** are *Infinity Blade II / III* names (where enemies gained true 2H human claymore rigs to mirror Siris's IB2 Heavy stance). In **IB1**, heavy two-handed swings are performed by **`RIG_D_GIANT`** Titans (*Executioner*, *Warden*, *Feral Troll*, *Gortoel*) when wielding two-handed pillars/trunks, while human/large knights always carry a shield (`RIG_A_KNIGHT` and `RIG_B_BRUTE`).
> - **Assassin** in IB1 v1.0 uses `RIG_A_KNIGHT` (fast Sword & Shield with *Slither* + *Supreme Shield* / *Silverlight*), whereas **Kuero**, **Wood Jester**, and **Plated Sorok** introduced true twin-blade `RIG_C_DUAL` combat in v1.2.

---

## 2. Complete IB1 Bestiary (All 28 Canonical Titans & Bosses)

Every single Titan in `Category:Titans_in_Infinity_Blade_I` is cataloged below with its exact release version, rig class, canonical equipment meshes, visual silhouette & color palette, spawn zones in the Dark Citadel (Temple of Lantimor), and innate elemental profile.

### 2.1 Class A — Human-Sized Light Sword & Shield (`RIG_A_KNIGHT`)

| # | Titan Name | Patch | Scale | Canonical Weapon | Canonical Shield | Canonical Helmet | Canonical Armor & Visual Palette | Primary Spawn Zones | Base Element / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Hedge Knight** | v1.0 | `1.00x` | *Oathborn* | *Silverlight* | *Plated Crown* (Blackened iron) | *Iron Armor* (Crimson-red surcoat/tint over worn steel plate; faceless reanimated knight) | Exterior Bridge, Courtyard, Balcony, Ramparts | None (scales random element in Bloodline 3+) |
| 2 | **Assassin** | v1.0 | `1.00x` | *Slither* (serpentine poison blade) or *Oathborn* | *Supreme Shield* or *Silverlight* | Sleek cowled / fiery-visor assassin helm | Sleek dark-charcoal & bronze segmented rogue leather/plate; crouched fencing stance | Courtyard Chest Guard, Balcony, Tower | **Poison** attack; fast recovery frames |
| 3 | **Cavalier** | v1.2 | `1.02x` | *Wormwood* (1H sword scale) or *Khill* | *Elith* or *The Maiden* | Crested bronze cavalry sallet | *Bronze Armor* (burnished gold-bronze breastplate, green/tan cloth trim) | Courtyard, Atrium, Optional Chest Nodes | High Shield HP; Ice or Physical |
| 4 | **Iron Guard** | v1.2 | `1.04x` | *Shard* (crystalline blade) | *Phoenix Guard* | *Shadow* (enclosed stealth visor) | *Night Armor* (matte obsidian-blue stealth plating with glowing cyan/silver seams) | Upper Ramparts, Great Hall, Dungeon Approach | **Shock** or **Ice** attack; 4–5 hit fast chains |
| 5 | **Knight Templar** | v1.2 | `1.02x` | *Bolt* | *Norsal* | *Oroku* (horned samurai/crusader crest) | *Leather Armor* (studded dark brown cuirass & brigandine skirts; shares body mesh with Rogue Knight) | Courtyard, Bridge, Dungeon Corridor | **Shock** attack (*Bolt*); Shock resist |
| 6 | **Rogue Knight** | v1.2 | `1.00x` | *Unfaithful* (brown hilt) or *Glimmer* | *Dorn* | *Trajan* (spiked gladiator/centurion crest) | *Leather Armor* (dark weathered leather + iron pauldrons) | Exterior Approach, Courtyard, Lower Sewer | **Poison** or **Drain** (*Unfaithful*) |
| 7 | **Raidriar (The God King)** | v1.0 *(Boss)* | `1.08x` | **The Infinity Blade** | *Sunstorm* | *Helio Helm* (eyeless 3-spire pale-gold Deathless faceplate) | *Helio Armor* (gleaming silver-platinum & pale-gold chevron-fluted Deathless plate) | Prologue Throne Room, Final Throne Room / Altar | Physical + **Fire/Light** flurries; **100% Magic & Elemental Immune** from Lv 100+ |
| 8 | **Archarin** | v1.2 *(Boss)* | `1.00x` | *Claymourn* (iconic notched broadsword from IB logo) | *Tempest* / Guard Gauntlet | *Blue Steel* (blue-tinted knight helm) | *Plate Armor* (weathered silver-blue ancestral knight plate) | Sci-Fi Rebirth Chamber (post-Zero Mech) | **Dark** elemental damage (pierces non-Dark shields) |

### 2.2 Class B — Large Armored Sword & Shield (`RIG_B_BRUTE`)

| # | Titan Name | Patch | Scale | Canonical Weapon | Canonical Shield | Canonical Helmet | Canonical Armor & Visual Palette | Primary Spawn Zones | Base Element / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 9 | **Horned Guardian** | v1.0 | `1.30x` | *Iron Claw* | *Grummun* | *Titanium Horn* (wide curved bull horns) | Heavy rusted-iron pauldrons, fur pelt, chainmail & leather straps; guttural roar | Cobblestone Bridge (Fight #1), Stairs, Courtyard | Physical heavy; frequent Shield Bashes |
| 10 | **Storm Paladin** | v1.0 | `1.32x` | *Sword of Storms* | *Odin Guard* (Electric Blue tint) | Enclosed Paladin Greathelm (Cobalt/Silver) | Bulky royal Paladin full-plate in cobalt blue & silver trim; crackling arcs & electronic laugh | Courtyard, Great Hall, Tower Ascent | **Shock** attack & **Shock Immunity/Resist** |
| 11 | **Inferno Paladin** | v1.0 | `1.32x` | *Fang* | *Odin Guard* (Molten Orange-Red tint) | Enclosed Paladin Greathelm (Charred Red/Gold) | Furnace-like blackened crimson & molten-orange full plate; ember particles | Bridge, Great Hall, Tower Ascent | **Fire** attack & **Fire Immunity/Resist** (Weak to Ice) |
| 12 | **Frozen Paladin** | v1.0 | `1.32x` | *Incubus* | *Odin Guard* (Glacial White-Cyan tint) | Enclosed Paladin Greathelm (Frost White/Cyan) | Rime-frosted pale cyan & white-steel full plate; cold mist breath | Ramparts, Atrium, Elevator | **Ice** attack & **Ice Immunity/Resist** (Weak to Fire) |
| 13 | **Venom Paladin** | v1.0 | `1.32x` | *Glimmer* | *Odin Guard* (Toxic Olive-Green tint) | Enclosed Paladin Greathelm (Tarnished Gunmetal/Green) | Dark corroded gunmetal plate with sickly green acid patina; hides behind high-HP shield | Lower Sewer/Dungeon, Bridge, Tower | **Poison** DoT attack & **Poison Immunity/Resist** |
| 14 | **Brute** | v1.0 | `1.35x` | *Saw Tooth* (serrated cleaver) | *Iron Guard* | *Odin's Wisdom* (winged/eye-slit iron helm) | **Bare-chested** muscular pale-gray skin with twin **X-shaped scars** above pectorals, heavy iron kilt & greaves | Hanging Tree, Courtyard, Lower Prison | **Poison** (*Saw Tooth*); high raw HP |
| 15 | **Marrow Fiend** | v1.1 | `1.34x` | *Marrow* (serrated spine-bone blade) | *Osseous* (ribcage/skull bone shield) | *Bone Helm* (horned bleached skull-visage) | Jagged ivory-white & dried-blood bone plates lashed over dark necrotic flesh; banshee shriek | Bridge, Winding Stairs, Catacombs | **Drain** (LifeDrain) or **Poison**; aggressive fury rate |
| 16 | **Rookbane** | v1.4 | `1.36x` | Hooked Berserker Cleaver (*Ruin* / *Khill* class) | Heavy Spiked Targe | **Decapitated Horse-Head Helm** (taxidermied equine skull/mane) | Savage fur-draped berserker plate with bloodied iron chains and bronze trophies | Outer Gate / Courtyard Entrance | High physical + **Drain/Bleed**; relentless 5-hit chains |
| 17 | **The Dark Knight** | v1.0 *(Boss)* | `1.38x` | *Aeternum* | *Aegis* | *Dark Helm* (towering horned obsidian crown-helm) | Towering matte-black obsidian plate with dark violet/crimson soul-glow at visor slits | Prologue Throne Room & Pre-Throne Room Gate | **Drain** (+15 LifeDrain on *Aeternum*); high Shield HP |
| 18 | **Ealoseum** | v1.2 *(Boss)* | `1.40x` | *The Enslaver* (goat-headed mace/blade) | *Vulcanis* | Ornate Golden Deathless War-Crown | Resplendent burnished **gold & volcanic-bronze** heavy Deathless plate | Left Soul Cell (Dungeon Basement) | **Fire** + **Drain** dual-threat; extreme Attack/HP |

### 2.3 Class C — Dual-Wielding Acrobats & Blademasters (`RIG_C_DUAL`)

| # | Titan Name | Patch | Scale | Canonical Twin Weapons | Offhand | Canonical Headgear | Canonical Armor & Visual Palette | Primary Spawn Zones | Base Element / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 19 | **Wood Jester** | v1.2 | `1.22x` | Twin *Ellorium* / carved wooden-steel sickles | Dual Blade | **Two-Faced Jester Mask** (calm pale face front; furious red demon face back; 360° owl head-spin!) | Articulated carved-wood & harlequin-motley lamellar armor (ochre, crimson, bark-brown) | Courtyard, Atrium, Dungeon Approach | **Poison** or **Shock**; acrobatic flip-kicks & deceptive delays |
| 20 | **Plated Sorok** | v1.2 | `1.26x` | Twin **Poison Scythes** (hooked mantis-like blades) | Dual Blade | Insectoid chitin-plated visor with mandible horns | Segmented chitinous dark-bronze & venomous-green carapace plate | Lower Bridge, Catacombs, Dungeon | **Poison**; blistering uninterrupted multi-slash strings |
| 21 | **Kuero** | v1.2 *(Boss)* | `1.12x` | Twin *Wormwood* Katanas (curved frost/razor katanas) | Dual Blade | Deep tattered dark-crimson & shadow **Assassin Hood** over Deathless mask | Layered dark-leather &obsidian shinobi-like Deathlessbrigandine | Middle Soul Cell (Dungeon Basement) | **Ice** / Razor Physical; fastest attack framing in IB1 |

### 2.4 Class D — Towering Organic Giants (`RIG_D_GIANT`)

| # | Titan Name | Patch | Scale | Primary Weapon (Start) | Disarmed / Backup Weapon Pool | Canonical Headgear | Canonical Body & Visual Palette | Primary Spawn Zones | Base Element / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 22 | **Feral Troll** | v1.0 | `2.05x` (~13.5 ft) | *Brunt* (crude spiked iron/stone club) or Giant Tree Trunk | Tree Trunk, Stone Pillar, *Saw Tooth*, or Bare-Handed Brawler | **Blinding Iron Mask** (*kavre* bolted eye-plate with breathing holes) | Hulking ash-gray/olive leathery troll hide, loincloth, iron wrist shackles | Courtyard Gate, Hanging Tree, Lower Bridge | Pure crushing Physical; unblockable ground stomps |
| 23 | **Executioner** | v1.0 | `2.00x` (~13 ft) | *Wormwood* (giant frost executioner's axe) | Stone Pillar, Tree Trunk, or Backup Cleaver | Oversized gray *Raulum* executioner's hood-helm | Putrid decaying pale flesh, tattered leather apron, iron shoulder cage, **blood-stained boot soles** | Lower Prison / Sewer, Courtyard, Tower Base | **Ice** (*Wormwood*); heavy delayed overhead cleaves |
| 24 | **Warden** | v1.2 | `2.10x` (~14 ft) | *Forge* (colossal molten/iron flanged mace) | Stone Pillar or Backup Heavy Club | **Spiked Iron Cage Helmet** | Grotesquely **scarred, stitched-together** Frankensteinian flesh draped in rusted chainmail | Prison / Dungeon Entrance, Courtyard, Atrium | **Fire** (*Forge*); massive knockback & stomp combos |
| 25 | **Gortoel** | v1.2 *(Boss)* | `2.20x` (~14.5 ft) | **Skeleton-Bound Pillar** (stone/wood column with a corpse lashed to it) | Enraged Fist/Slam Chains (retains pillar or brawls) | Horned bone-and-iron tribal crown | Monstrous scarred brown-gray behemoth hide with heavy chains and skull trophies | Right Soul Cell (Dungeon Basement) | Crushing Physical (Vulnerable to **Fire**); *Bash & Slam* stepback |

### 2.5 Class E — Towering Mechanical Automatons & Exo-Mechs (`RIG_E_MECH`)

| # | Titan Name | Patch | Scale | Right-Arm Weapon | Left-Arm Shield | Head / Chassis | Visual Design & Materials | Primary Spawn Zones | Base Element / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 26 | **Iron Golem** | v1.0 | `1.90x` (~12 ft) | *Kraken* (heavy club with spinning electrical dynamo core) | Integrated Wrought-Iron Forearm Plate | Domed riveted cast-iron furnace head with glowing blue/amber ocular slit | Dark industrial wrought-iron pistons, exposed spinning brass gears, arcing Tesla coils | Great Hall, Elevator, Upper Tower | **Shock** (*Kraken*); immune to Poison/Bleed |
| 27 | **Plated Golem** | v1.0 | `1.95x` (~12.5 ft) | *Kludd* (ornate blunt shock-mace) | Integrated Electrum-Infused Forearm Plate | Polished golden-electrum sentinel head crest | Gleaming **gold & electrum** royal armor plates over exposed clockwork & lightning conduits | Pre-Throne Sanctum, Elevator, High Bloodline Courtyard | **Shock** + Stun; high elemental resistance |
| 28 | **Zero Mech** | v1.2 *(Boss)* | `2.15x` (~14 ft) | *X-SC2* / *Dark X-SC2* (giant ceramic blade) | *X-Shield* / *Tempest* (inertial ceramic riot shield) | Sleek aerodynamic sci-fi cockpit dome with glowing cyan/red sensor array | Futuristic white-ceramic, titanium, and carbon-black powered exo-suit (piloted inside by Archarin) | Rebirth Chamber Entrance (Dungeon Finale) | **Drain** (+250 LifeDrain on *X-SC2*) + **Shock/Fire** hydraulic slams |

---

## 3. Procedural Titan Naming, Palettes, Scaling & Drop Formulas

### 3.1 Pre-Combat Titan Naming Generator
During the exploration camera glide before tapping the red **Engage Sword** icon, regular Titans (IDs 1–6, 9–16, 19–20, 22–24, 26–27) display a procedurally generated Deathless/Titan identity alongside their Level, HP, Elemental Attack icon, and Elemental Resistance/Immunity icons. Story bosses (IDs 7, 8, 17, 18, 21, 25, 28) always display their fixed canonical names.

**Format:** `<Personal_Name>, <Title_or_Class>` or `<Prefix> <Archetype_Noun>`

- **Personal Name Pool (32 Pangean-styled roots):**
  `Terak`, `Vaelor`, `Kragos`, `Morvex`, `Draven`, `Zorath`, `Kaelen`, `Gormak`, `Thalos`, `Vorin`, `Sarkon`, `Malakor`, `Baelor`, `Rathos`, `Ulric`, `Drogath`, `Xandor`, `Valen`, `Korvus`, `Torak`, `Mordec`, `Galdor`, `Syrax`, `Vorgath`, `Karn`, `Orin`, `Zareth`, `balor`, `Torgon`, `Fenris`, `Malgor`, `Ashkor`.
- **Descriptor Prefix Pool (14):**
  `Feral`, `Iron`, `Plated`, `Horned`, `Marrow`, `Dark`, `Brutal`, `Rusted`, `Gilded`, `Crimson`, `Obsidian`, `Frozen`, `Infernal`, `Venomous`.
- **Epithet / Class Suffix Pool (16):**
  `the Undying`, `the Unbroken`, `the Soulless`, `the Butcher`, `the Sentinel`, `the Oathbreaker`, `the Risen`, `the Devourer`, `the Executioner`, `the Warden`, `the Blademaster`, `the Impaler`, `Guard of Lantimor`, `Hound of Raidriar`, `the Hollow`, `the Forsaken`.

### 3.2 Bloodline Color Palettes & Elemental Affinity Scaling
As the player advances through Bloodlines (`B = 1, 2, 3...`), regular Titans dynamically upgrade their material tint shaders and elemental traits:

| Bloodline Tier | Material Palette Tier | Elemental Attack Chance | Elemental Resistance / Immunity Count |
| :--- | :--- | :--- | :--- |
| **Bloodline 1** (First Run) | **Tier 1 — Weathered:** Rusted iron, dull bronze, raw leather, bleached bone | Fixed to Titan's base trait (`0%` on Hedge Knight/Horned Guardian/Troll; innate on Paladins/Golems) | `0` on early nodes; `1` matching Resistance on Paladins |
| **Bloodline 2 – 3** | **Tier 2 — Tempered:** Polished steel, crimson/cobalt surcoats, brass trim | `50%` chance to roll 1 Elemental Attack (`Fire`, `Ice`, `Shock`, `Poison`, `Drain`) | `1` Elemental Resistance |
| **Bloodline 4 – 6** | **Tier 3 — Ornate/Gilded:** Gold-inlaid dark steel, electrum, glowing weapon runes | `85%` chance Elemental Attack (`Light` and `Dark` added to pool) | `1` Immunity + `1` Resistance |
| **Bloodline 7+ & NG+** | **Tier 4 — Obsidian/Apex:** Matte black/platinum plate, high-intensity emissive Fresnel rim | `100%` Elemental Attack (scales with Titan Level) | `2` Immunities + `1–2` Resistances (Raidriar Lv 100+ is **Immune to ALL Elements & Magic**) |

### 3.3 Exact Enemy Level, Stat, XP & Gold Formulas

Let:
- $B \ge 1$ = Current Bloodline number (note: losing to the God King increments $B \to B+1$ while **keeping Raidriar's target cap constant**; *defeating* the God King increments Raidriar's cap $K$ by $+50$: $K = 50 \times (\text{GodKingKills} + 1)$).
- $N \in \{1, 2, 3, 4, 5, 6, 7\}$ = Sequential encounter index along the chosen Castle path before the Throne Room (`N=1`: Cobblestone Bridge, `N=7`: The Dark Knight Gatekeeper, `N=8`: The God King).
- $G \in \{0, 1, 2, \dots\}$ = Completed New Game+ cycles (post-Archarin reset).

#### 1. Enemy Level Formula
- **Bloodline 1 (Fresh Save, $\text{GodKingKills} = 0, G = 0$):**
  $$\text{Level}_{\text{regular}}(N) = \text{round}(1 + 1.6 \times (N - 1)) + \text{Rand}(0, 1)$$
  *(Yields Lv 1–2 at Bridge, Lv 4–5 at Courtyard, Lv 7–9 in Great Hall/Tower, Lv 11–13 for Dark Knight, and jumps sharply to **Lv 50** for Raidriar so Bloodline 1 acts as an unwinnable/ultra-hard skill wall on a first run!)*
- **Subsequent Bloodlines ($B \ge 2, G = 0$):**
  $$\text{Level}_{\text{regular}}(B, N) = \text{round}\big(5 \times (B - 1) + 2.2 \times N\big)$$
  *(Clamped to $\le K - 5$ before the Throne Room, while Raidriar sits at exact level $K = 50, 100, 150, 200\dots$)*
- **New Game+ Cycles ($G \ge 1$) & Negative Bloodlines ($B \le -1$):**
  Base regular enemies start at **Level $50 \times G + 1$** (i.e., **Lv 51** at Bridge in NG+1) and scale +4 to +6 levels per room.

#### 2. Enemy Core Stats from Enemy Level ($L$) & Rig Multipliers
Each rig applies HP and Attack multipliers ($M_{\text{HP}}, M_{\text{ATK}}$) to the base curve:
- `RIG_A_KNIGHT`: $M_{\text{HP}} = 1.00,\; M_{\text{ATK}} = 1.00$
- `RIG_B_BRUTE`: $M_{\text{HP}} = 1.25,\; M_{\text{ATK}} = 1.15$
- `RIG_C_DUAL`: $M_{\text{HP}} = 1.10,\; M_{\text{ATK}} = 0.85$ *(hits 1.6x–2.0x more frequently)*
- `RIG_D_GIANT`: $M_{\text{HP}} = 1.50,\; M_{\text{ATK}} = 1.40$ *(no shield, larger openings)*
- `RIG_E_MECH`: $M_{\text{HP}} = 1.45,\; M_{\text{ATK}} = 1.30$

$$\text{EnemyHP}(L) = \text{round}\Big(M_{\text{HP}} \times \big(220 + 68 \times L + 0.85 \times L^2\big)\Big)$$
$$\text{EnemySlashDamage}(L) = \text{round}\Big(M_{\text{ATK}} \times \big(18 + 7.5 \times L + 0.08 \times L^2\big)\Big)$$
$$\text{EnemyChopDamage}(L) = 2.0 \times \text{EnemySlashDamage}(L)$$
$$\text{EnemyElementalPortion}(L) = 0.35 \times \text{EnemySlashDamage}(L) \quad (\text{applied on Chops \& Fury hits})$$

*Verification Check against IB1 Benchmarks:*
- **Lv 1 Horned Guardian (`RIG_B_BRUTE`):** $\text{HP} \approx 360$, Slash $\approx 30$, Chop $\approx 60$ (Bloodline 1 Level 1 starter player totals: **`600 HP`** = `(2 innate + 2 Steel Helm + 6 Leather Armor) * 60 HP/pt`, **`19 Shield`** = `10 innate + 9 Wooden Shield`, **`14 Attack`** = `10 innate + 4 Steel Sword` per `01_combat_and_controls.md` Section 6.1—making Fight #1 cleanly winnable while punishing missed blocks).
- **Lv 12 Dark Knight (`RIG_B_BRUTE`, Boss $1.15\times$):** $\text{HP} \approx 1,660$, Slash $\approx 155$, Chop $\approx 310$.
- **Lv 50 Raidriar (`Boss Override`):** $\text{HP} = 6,500$, Slash $= 420$, Chop $= 840$ (2–3 unblocked hits kill a Bloodline 1–3 player; manageable at Lv 25–35).
- **Lv 100 Raidriar / Gortoel:** $\text{HP} \approx 18,500 – 23,000$, Slash $\approx 980 – 1,250$.
- **Lv 150 Ealoseum / Raidriar:** $\text{HP} \approx 36,000 – 42,000$, Slash $\approx 1,650+$.

#### 3. Battle XP & Gold Drop Formulas (Synced 1:1 with `01_combat_and_controls.md` Section 7.3)
- **Base Battle Victory XP:**
  $$\text{BaseBattleXP}(L) = 75 + 35 \times L$$
- **Total Battle XP (5 Post-Battle Victory Performance Modifiers — No IB2 Mid-Fight Quest Popups):**
  $$\text{BattleBonusXP} = \left\lfloor \text{BaseBattleXP}(L) \times \big(B_{\text{speed}} + B_{\text{finish}} + B_{\text{shield}} + B_{\text{super}} + B_{\text{magic}}\big) \right\rfloor$$
  $$\text{TotalXP} = \left\lfloor \big(\text{BaseBattleXP}(L) + \text{BattleBonusXP}\big) \times M_{\text{XP\_Gear}} \right\rfloor$$
  where the **5 canonical IB1 Post-Battle Victory Modifiers** are: **1. `Kill Speed`** (`B_speed`, up to `+30%` at `<=15s`), **2. `Damage Dealt / Finishing Bonus`** (`B_finish`, `+2%` per frantic post-KO `1.75s` overkill slash up to `+20%` + `+5%` combo tier), **3. `Shield Remaining`** (`B_shield`, up to `+15%`), **4. `Super Used`** (`B_super`, `+10%`/use up to `+15%`), and **5. `Magic Used`** (`B_magic`, `+7.5%`/cast up to `+15%`). *(Note: Pre-battle/mid-fight bonus XP quests like "First Strike", "No Scratch", and "Parry Master" are IB2 additions and do NOT exist in IB1).*
- **The `1/N` Equipped-Slot Mastery Split Rule (`20%` per slot with 5 items; `25%` before first Ring):** Total Battle XP is divided **equally (`SlotShareXP = floor(TotalXP / N)`, where `N = 5` for *Weapon, Shield, Helmet, Armor, Ring*, or `N = 4` if no Ring is owned yet)** across equipped slots. Each unmastered item absorbs `min(SlotShareXP, MasteryTargetXP_i - MasteryXP_i)` into both its Mastery Bar (`+1` Skill Point on completion) and Character Level XP (`+2` Skill Points per level), whereas any slot whose item is already **Mastered** (`M` mastered slots) discards its share (shown in red on the Victory summary), yielding `((N - M) / N) * TotalXP` toward Character Level XP (until re-unlocked via NG+ Multi-Mastery).
- **Enemy Gold Drop Formula:**
  - Base Drop Chance: $P_{\text{drop}} = \min\big(1.00,\; 0.35 + 0.15 \times N_{\text{GoldDrop+}}\big)$ *(Bosses = `100%` guaranteed gold drop)*.
  - Gold Amount when dropped:
    $$\text{Gold}(L) = \text{round}\Big(\big(95 + 38 \times L + \text{Rand}(0, 25 \times L)\big) \times (1 + 0.15 \times N_{\text{Gold+}})\Big)$$
    *(Matches IB1 Bloodline 1 drops of ~120g–800g and late-Bloodline multi-thousand gold bags.)*

---

## 4. Master Enemy AI State Machine & Defensive Interaction Rules

### 4.1 Enemy Combat AI State Diagram

```mermaid
stateDiagram-v2
    [*] --> Intro_Taunt
    Intro_Taunt --> Neutral_Guard : Camera settles (Opening Slash window 0.45s)

    Neutral_Guard --> Select_Chain : AI Cooldown elapsed (0.35s - 0.90s)
    Neutral_Guard --> Hit_Flinch : Player lands Opening Slash / Magic / Super
    Neutral_Guard --> Enemy_Block_Evade : Player swipes outside stun window

    Enemy_Block_Evade --> Select_Chain : Counter-attack immediate (0.15s)

    Select_Chain --> Execute_Normal_Chain : Roll >= FuryThreshold
    Select_Chain --> Execute_Fury_Stepback : Roll < FuryThreshold (HP < 50% or Fury full)

    Execute_Normal_Chain --> Windup_Telegraph : Load Strike i of K (K = 3..6)
    Execute_Fury_Stepback --> Stepback_Retreat : Leap back out of player reach ("Missed" if slashed)
    Stepback_Retreat --> Windup_Telegraph : Launch scripted rapid flurry

    Windup_Telegraph --> Active_Strike : Telegraph elapsed
    Windup_Telegraph --> Scratch_Check : Player swipes early ("Scratch")
    Scratch_Check --> Windup_Telegraph : Chip dmg dealt, poise holds -> enemy still swings!
    Scratch_Check --> Magic_Super_Stun : Interrupted ONLY by Magic or Super activation

    Active_Strike --> Player_Hit : No valid defense
    Active_Strike --> Blocked_By_Shield : Player holds Block & move is Blockable
    Active_Strike --> Dodged_By_Player : Valid Left/Right Dodge & move is Dodgeable
    Active_Strike --> Parried_By_Player : Opposing swipe within Parry window & move is Parryable
    Active_Strike --> Blade_Clash_QTE : Rare heavy opposing slash (8% chance on Chop)

    Player_Hit --> Chain_Advance : Next strike i+1 (or Neutral_Guard if i == K)
    Blocked_By_Shield --> Shield_Shatter : Shield HP <= 0 (Player staggered 0.35s)
    Blocked_By_Shield --> Chain_Advance : i < K (Drain 1, 2, or 3 flat Shield Points)
    Blocked_By_Shield --> Dizzy_Block_Break : i == K on heavy/final commitment (1.35s stun, 3 hits)

    Dodged_By_Player --> Chain_Advance : i < K
    Dodged_By_Player --> Dizzy_Dodge_Break : i == K (1.85s-2.15s stun, 4-5 hits)

    Parried_By_Player --> Dizzy_Parry_Break : triggersBreakOnDefense.parry OR i == K (2.35s-2.95s stun, 5-7 hits)
    Parried_By_Player --> Chain_Advance : Multi-hit chain k < K continues (sparks + Parry! +10% Super)

    Blade_Clash_QTE --> Dizzy_Clash_Win : Player wins tap meter (2.65s stun or 1-3 Stabs)
    Blade_Clash_QTE --> Player_Hit : Player loses tap meter

    Chain_Advance --> Windup_Telegraph : Load Strike i+1
    Chain_Advance --> Neutral_Guard : Chain complete without Break trigger

    Magic_Super_Stun --> Dizzy_Parry_Break : Stunned opening (Super: 1.80s slow-mo + 2.50s Dizzy)
    Hit_Flinch --> Dizzy_Parry_Break : Combo continues until BreakStunTimer expires

    Dizzy_Block_Break --> Recover_Guard : 1.35s timer OR 3 hits landed
    Dizzy_Dodge_Break --> Recover_Guard : 1.85s-2.15s timer OR 4-5 hits landed
    Dizzy_Parry_Break --> Giant_Disarm : RIG_D_GIANT 1st Parry Break knocks weapon flying!
    Dizzy_Parry_Break --> Recover_Guard : 2.35s-2.95s timer OR 5-7 hits landed
    Dizzy_Clash_Win --> Recover_Guard : 2.65s timer expired
    Giant_Disarm --> Neutral_Guard : Draws trunk/pillar or enters Brawler mode

    Recover_Guard --> Death_Finisher : Enemy HP <= 0 (Bonus XP rapid-slash window)
    Recover_Guard --> Neutral_Guard : Enemy HP > 0 (Blocks/parries player excess swings)
    Death_Finisher --> [*]
```

### 4.2 Universal Defensive Interaction Matrix (Synced 1:1 with `01_combat_and_controls.md`)

Every enemy swing in this document maps directly to `TitanSwingSpec` in [01_combat_and_controls.md](file:///Users/connor/Coding/Personal/Games/Infinity%20Blade/docs/research/01_combat_and_controls.md) and obeys six strict laws:

1. **Directional Dodge Rules (`Left Dodge` vs. `Right Dodge` — Zero Dodge Stamina in IB1):**
   - **Horizontal & High-to-Low Diagonal Swings ("Dodge Toward the High Origin"):**
     - `L -> R` or `UL -> DR` (Origin on Screen-Left): **`Left Dodge` = EVADES** (ducks under high shoulder); **`Right Dodge` = CLIPPED**.
     - `R -> L` or `UR -> DL` (Origin on Screen-Right): **`Right Dodge` = EVADES**; **`Left Dodge` = CLIPPED**.
   - **Low-to-High Rising Scoops ("Dodge Away from the Low Scoop"):**
     - `DL -> UR` (low-left scoop rising high-right): Low scoop catches Left lean $\to$ **`Right Dodge` = EVADES**; **`Left Dodge` = CLIPPED**.
     - `DR -> UL` (low-right scoop rising high-left): Low scoop catches Right lean $\to$ **`Left Dodge` = EVADES**; **`Right Dodge` = CLIPPED**.
   - **Centered Verticals & Lunges (`Up -> Down`, `Down -> Up`, `Center` Thrust/Bash/Kick/Leap):** **BOTH `Left Dodge` AND `Right Dodge` = EVADES!**
   - **Tracking Center Gut-Punch / Double-Arm Wide Clap (`Chain D3`):** **UNDODGEABLE (`validDodges = []`)** — tracks side leans and **must be Shield Blocked**!
2. **Flat Shield Point Drain & Elemental Bleed-Through (`BaseSwingShieldDrain`):**
   - Blocked attacks drain **flat integer Shield Points** from `ShieldHP = PlayerShieldStat + EquippedShieldBonus` (`ShieldDrain = max(1, floor((BaseSwingShieldDrain + floor(BloodlineIndex/4)) / (HasBluntShieldMod ? 2 : 1)))`):
     - **Light/Fast Weapon Slash (`Drain: 1 pt`):** `BaseSwingShieldDrain = 1`.
     - **Standard Medium Slash / Kick / Giant Punch (`Drain: 2 pts`):** `BaseSwingShieldDrain = 2`.
     - **Heavy Power Chop / 2H Pillar Sweep (`Drain: 3 pts`):** `BaseSwingShieldDrain = 3`.
   - **Elemental Chip Bleed-Through:** Physical damage is `100%` negated on block, while **`100%` of `EnemyElementalPortion` bleeds directly into `PlayerHP`** unless `EquippedShield.Resistances` covers that element (no IB2 "Perfect Block" in IB1).
   - **Shield Shatter (`Shield Broken!`):** Reducing `ShieldHP <= 0` shatters the shield for the rest of the duel (`0.35s` stagger + `50%` overflow physical damage; only restorable mid-fight via `Shield | |` Magic). `ShieldHP` regenerates to `100%` between separate battles.
   - **Unblockable Attacks (`GUARD_CRUSH_UNBLOCKABLE`):** **Shield Bashes**, **Face/Chest Kicks** *(heavy lunge variants)*, **Giant Foot Stomps / Shockwaves**, **Grabs / Headbutts**, and **Colossal Guard-Crush Overheads** bypass block completely (`100%` damage + stagger + `-2` ShieldHP) and **must be Dodged**.
3. **Single-Grade IB1 Parry Math (`|dot| >= cos(45°)`) & Multi-Parry Chains:**
   - **IB1 Single Parry Grade (`Parry!`):** Unlike IB2/IB3 (*Great/Perfect Parry* do **not** exist in IB1), IB1 uses a single unified `Parry!` check inside `[t_impact - 0.24s, t_impact + 0.03s]` (`0.20s` on fast bosses) where `abs(dot(U_player, U_enemy)) >= cos(45°) = 0.7071` (canonical `180° ± 45°` opposing swipe, plus authentic IB1 colinear `0° ± 45°` plane intersection; perpendicular `90°` swipes fail). Grants `+10%` Super Meter and `0` damage taken.
   - **Multi-Parry Chain Progression:** Parrying strike `k < K` in a multi-hit chain (unless `triggersBreakOnDefense.parry == true`, such as Hit 1 of an interruptible Stepback flurry) triggers `Parry!` sparks while the Titan continues into strike `k + 1`. Parrying the final weapon strike `K` (or an interruptible opener) triggers **`Parry Break!!`**.
   - **UNPARRYABLE Attacks (`parryable = false`):** **ALL non-weapon body strikes**—Kicks, Punches, Gauntlet Backhands, Shield Bashes, Foot Stomps, Ground Slams, Hydraulic Rams, and Headbutts/Grabs—**cannot be parried**.
4. **Exact Counterattack ("Break") Stun Windows & Hit Budgets:**

| Break Type | HUD Banner | Trigger Condition | Base `BreakStunTimer` | Guaranteed Hit Budget (`MaxBreakHits`) | Notes & Stab Reticle Rule |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Scratch** | `Scratch!` | Swipe during first `45%` of slow windup (`>= 0.65s`) | **`0.00 s`** | **`1` Hit** (`0.20x` Phys + `1.0x` Elem) | Does **not** interrupt Titan's swing; player must still defend! |
| **Block Break** | `Block Break!` | Block final commitment hit `K` without shield breaking | **`1.35 s`** *(fast boss `1.15s`)* | **`3` Hits** (`1x Huge Hit`) | Shortest break; some light chains end in neutral without Block Break. |
| **Dodge Break** | `Dodge Break!!` | Evade final hit `K` of a chain | **`1.85 s`** *(`2.15s` heavy slam)* | **`4` Hits** (`1x Mega Hit`; `5` on heavy slam) | Heavy whiffed Giant/Boss slams can expose a socketed Blue Stab Circle (`35%`). |
| **Standard Parry Break** | `Parry Break!!` | Parry final weapon strike `K` or interruptible Stepback opener | **`2.35 s`** | **`5` Hits** (`1x Ultra Hit`) | Spawns Blue Stab Circle (`2.0x` raw phys + resets stun to `2.40s`) on `50%` of breaks. |
| **Heavy / Overcommit Parry Break** | `Parry Break!!` | Parry massive slow Chop/Leap finisher (Brutes, Giants, Raidriar, Zero Mech) | **`2.95 s`** | **`6 – 7` Hits** (`Ultra Hit` + 1–2 slashes) | Triggers **Giant Weapon Disarm** on `RIG_D_GIANT`'s first Parry Break! |
| **Sword Clash Win** | *(Clash Shove)* | Win `TAP!` tug-of-war on heavy parry (`20%–35%` roll) | **`2.65 s`** | **`5 – 6` Hits** *(or `1–3` chained Stabs $\to$ `Ultra Hit`)* | Grants `+25%` Super Meter. |
| **Super Move** | *(Dizzy Stars)* | Activate full Super Meter (`100%`) | **`1.80 s`** slow-mo + **`2.50 s`** Dizzy | **`10 – 11` Total Hits** (`5–6` Super slashes + `5-Hit Ultra`) | Interrupts **any** Titan state or unblockable windup instantly. |

5. **Rage / Low-HP Phase & Bloodline Speed-Up Formula:**
   - **Bloodline Playback Speed Scalar:**
     $$S_{\text{bloodline}}(B) = \min\big(1.42,\; 1.00 + 0.035 \times (B - 1)\big)$$
   - **Low-HP Rage Enrage (`EnemyHP <= 35% MaxHP`):**
     - Animation speed multiplies by an **additional `1.15x`** (capped at `1.55x` total).
     - Inter-chain idle pause drops from `0.65s` to **`0.25s`**.
     - `FuryThreshold` (probability of choosing a Fury/Stepback chain over a standard chain) jumps from **`20%` to `60%`**.
     - Chain length increases by **`+1` strike** (up to class max of 6).

---

## 5. Attack-by-Attack Choreography & Telegraph Tables (All 5 Rigs)

> **Vector Notation Convention (From Player's Screen Perspective):**
> - **Enemy Swing Trajectory:** `R -> L` means the enemy winds up on the **right side of the player's screen** (enemy's left/backhand or wide right step) and slashes **leftward** across the screen (`U_enemy = (-1, 0)`).
> - **Required Player Parry Swipe:** Canonical opposing swipe (`180° ± 45°`, plus IB1's colinear axis rule `|dot| >= cos(45°)`). Thus an enemy swing moving `R -> L` is canonically parried by swiping **`L -> R`** (`Right`), and `Up -> Down` is parried by swiping **`Down -> Up`** (`Up`).

---

### 5.1 Class A (`RIG_A_KNIGHT`) — Human-Sized Light Sword & Shield Moveset
*Used by: Hedge Knight, Assassin, Cavalier, Iron Guard, Knight Templar, Rogue Knight (base chains also shared with Raidriar & Archarin).*
- **Parries to Stagger (`Parry Break!!`):** `1` parry on Bloodline 1 (`Lv 1–5`); **`2` parries** on `Lv 6–49`; **`3` parries** on `Lv 50+` (Note: parrying the **opening hit** of a Fury/Stepback chain has `triggersBreakOnDefense.parry = true`, immediately aborting the flurry into a `2.35s` Parry Break!).

#### Chain A1: *"Standard Knight Cross-Combo"* (3-Hit Normal Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Forehand Diagonal Cut:** Steps right foot forward, raises sword over enemy's right shoulder (screen-left) | `520 ms` | `UL -> DR` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`DR -> UL`) |
| **2** | **Backhand Horizontal Return:** Twists hips immediately from low-right into flat backhand sweep | `420 ms` | `R -> L` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`L -> R`) |
| **3** | **Delayed Overhead Chop:** Two-step hop, raises sword high above head with brief hang-time pause | `680 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

#### Chain A2: *"Shield-Jab & Kick Mixup"* (4-Hit Tactical Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Quick Low Rising Cut:** Dips sword toward left knee (screen-right), flicks upward | `400 ms` | `DR -> UL` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`UL -> DR`) |
| **2** | **Roundhouse Side Kick:** Pivots on lead leg, swings armored boot from screen-left into Siris's ribs | `450 ms` | `L -> R` *(Body)* | **YES** | CLIPPED | **YES** (`2 pts`) | **NO — UNPARRYABLE** |
| **3** | **Spinning Backhand Slash:** Carries kick momentum into full 360° clockwise sword spin | `500 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`R -> L`) |
| **4** | **Lunging Shield Rim Bash:** Tucks head behind shield, charges straight down center line with red glint | `580 ms` | `Center` *(Bash)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |

#### Chain A3: *"Triple-Slash Stepback Flurry"* (4-Hit Fury / Stepback Chain — Signature of Assassin, Iron Guard & Archarin)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **Stepback Retreat:** Agile back-hop out of range, twirls blade twice (player slashes whiff `"Missed!"`) | `380 ms` | *Retreat* | — | — | — | — |
| **1** | **Dash-In Left Slash:** Explosive sprint slash from screen-left *(Parrying this aborts Hits 2–4!)* | `340 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`R -> L` — *Aborts Chain!*) |
| **2** | **Rapid Right Slash:** Instant wrist-snap slash from screen-right | `290 ms` | `R -> L` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`L -> R`) |
| **3** | **Double-Right Feint Slash:** Micro-hitch spin back to screen-right, slashes `R -> L` a second time! | `360 ms` | `UR -> DL` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`DL -> UR`) |
| **4** | **Jumping Plunge Cleave:** Leaps into air, slams glowing blade straight down | `560 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

---

### 5.2 Class B (`RIG_B_BRUTE`) — Large Armored Sword & Shield Moveset
*Used by: Horned Guardian, Storm/Inferno/Frozen/Venom Paladins, Brute, Marrow Fiend, Rookbane, The Dark Knight, Ealoseum.*
- **Parries to Stagger (`Parry Break!!`):** **`2` parries** (`Lv 1–20`); **`3` parries** (`Lv 21+` & Dark Knight / `4` on Ealoseum). Heavy poise means intermediate parries produce bright sparks, `Parry!` (`+10%` Super), and a metallic clang while the Titan powers into the next swing!

#### Chain B1: *"Guardian's Crushing 3-Piece"* (3-Hit Heavy Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Wide Haymaker Cleave:** Roars, pulls blade far behind right hip (screen-left), lumbers into wide sweep | `640 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`2 pts` Heavy) | **YES** (`R -> L`) |
| **2** | **Tower Shield Charge Bash:** Drops shoulder behind heavy shield, stomps forward down center | `600 ms` | `Center` *(Bash)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **3** | **Executioner's Overhead Split:** Raises glowing elemental sword with right hand high overhead, slams ground | `760 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

#### Chain B2: *"Paladin's Elemental Tempest"* (5-Hit Chain — Signature of Paladins, Marrow Fiend & Dark Knight)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **High Right-to-Left Chop:** Steps left, brings blade down diagonally from screen-right | `540 ms` | `UR -> DL` | CLIPPED | **YES** | **YES** (`2 pts` + Elem) | **YES** (`DL -> UR`) |
| **2** | **Rising Uppercut Rip:** Drags sword tip sparks across stone floor upward | `480 ms` | `Down -> Up` | **YES** | **YES** | **YES** (`2 pts` + Elem) | **YES** (`Up -> Down`) |
| **3** | **Armored Boot Front Kick:** Heavy straight-leg Spartan kick to player's shield/chest | `440 ms` | `Center` *(Kick)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **4** | **Spinning Backhand Cleave:** Spins 360° off kick landing into horizontal sweep from screen-left | `510 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`2 pts` + Elem) | **YES** (`R -> L`) |
| **5** | **Delayed Lunging Impale Thrust:** Coils blade back at waist with elemental flare, lunges straight forward | `700 ms` | `Center` *(Thrust)* | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`L -> R` or `R -> L`) |

#### Chain B3: *"Berserker Fury Stampede"* (5-Hit Fury / Stepback Chain — Signature of Brute, Rookbane & Ealoseum)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **Stepback Roar:** Steps back, slams sword flat against shield twice (`CLANG-CLANG!`) | `450 ms` | *Retreat* | — | — | — | — |
| **1** | **Shield-First Bull Rush:** Sprints in with shield bash *(Must Dodge!)* | `430 ms` | `Center` *(Bash)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **2** | **Fast Left Cleave:** Immediate follow-up slash from screen-left | `360 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`2 pts`) | **YES** (`R -> L`) |
| **3** | **Fast Right Cleave:** Immediate return slash from screen-right | `350 ms` | `R -> L` | CLIPPED | **YES** | **YES** (`2 pts`) | **YES** (`L -> R`) |
| **4** | **Gauntlet Backhand Punch:** Swings shield-arm fist across player's head from screen-right | `390 ms` | `R -> L` *(Punch)* | CLIPPED | **YES** | **YES** (`2 pts` Blunt) | **NO — UNPARRYABLE** |
| **5** | **Leaping Volcanic Slam:** Huge jump cleave with full elemental explosion on impact | `650 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

---

### 5.3 Class C (`RIG_C_DUAL`) — Dual-Wielding Acrobat / Blademaster Moveset
*Used by: Wood Jester, Plated Sorok, Kuero (v1.2+).*
- **Parries to Stagger (`Parry Break!!`):** **`3` parries** (or **Dodge final hit** for `1.85s–2.15s` `Dodge Break!!`). Dual-wielders attack so rapidly that missed parries let them land 2–3 hits in under 1 second.

#### Chain C1: *"Scissor Flurry"* (5-Hit Rapid Dual-Blade Chain — Signature of Plated Sorok & Kuero)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Lead Right-Hand Slash:** Crosses arms over chest, snaps screen-left blade diagonally down | `350 ms` | `UL -> DR` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`DR -> UL`) |
| **2** | **Off-Hand Follow Slash:** Immediately trails second blade along opposite diagonal (`180ms` gap!) | `240 ms` | `UR -> DL` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`DL -> UR`) |
| **3** | **Low Horizontal Twin-Sweep:** Crouches low, sweeps blade left-to-right at waist/thigh height | `320 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`R -> L`) |
| **4** | **Spinning Reverse Slash:** Pirouettes 360° into fast right-to-left neck slash | `300 ms` | `R -> L` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`L -> R`) |
| **5** | **Twin X-Scissor Chop:** Raises BOTH blades overhead in an `X`, slams straight down together | `520 ms` | `Up -> Down` *(Twin)* | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

#### Chain C2: *"Jester's Owl-Spin & Acrobatics"* (6-Hit Deceptive Stepback Chain — Signature of Wood Jester)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **360° Head-Spin Stepback:** Backflips away; wooden head spins 180° to angry red demon face with eerie giggle | `420 ms` | *Retreat* | — | — | — | — |
| **1** | **Cartwheel Slash Left:** Cartwheels forward, scooping upward from lower screen-left | `380 ms` | `DL -> UR` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`UR -> DL`) |
| **2** | **Cartwheel Slash Right:** Lands and whips off-hand blade from upper screen-right | `280 ms` | `UR -> DL` | CLIPPED | **YES** | **YES** (`1 pt`) | **YES** (`DL -> UR`) |
| **3** | **Spinning Sweep Kick:** Drops low on one hand, sweeps legs `R -> L` *(Unparryable trap for mashers!)* | `360 ms` | `R -> L` *(Kick)* | CLIPPED | **YES** | **YES** (`2 pts`) | **NO — UNPARRYABLE** |
| **4** | **Delayed Fake-Out Slash:** Freezes mid-pose for `250ms` head-twitch, then snaps fast horizontal cut | `540 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`1 pt`) | **YES** (`R -> L`) |
| **5** | **Handspring Flip Kick:** Leaps straight up and drives both boots into Siris's chest | `430 ms` | `Center` *(Kick)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **6** | **Falling Corkscrew Twin-Slam:** Sommersaults down with both blades pointed vertically | `560 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` Chop + Elem) | **YES** (`Down -> Up`) |

---

### 5.4 Class D (`RIG_D_GIANT`) — Towering Organic Giant Moveset & Disarm System
*Used by: Feral Troll, Executioner, Warden, Gortoel.*
- **Parries to Stagger (`Parry Break!!`):** **`3` parries** (yields Heavy Overcommit `2.95s` `Parry Break!!` on final slam).
- **Special Giant Weapon Disarm Mechanic:**
  - The **first time** in a battle that the player triggers a **full `Parry Break`** (or lands a Super Move finisher) against *Feral Troll*, *Executioner*, or *Warden*, their primary 1H weapon (*Brunt*, *Wormwood*, *Forge*) is **knocked flying out of their hand**!
  - Upon recovering from the stun, the Giant roars, reaches off-screen / behind a column, and **hefts a massive Two-Handed Tree Trunk or Stone Pillar** (switching from 1H Club chains `D1` to 2H Trunk/Pillar chains `D2`!). If disarmed a **second time**, they fight **Bare-Handed (`D3` Brawler/Grab mode)** where every punch/stomp/headbutt is **UNPARRYABLE**, forcing pure Dodge gameplay! *(Gortoel starts directly in `D2` wielding his Skeleton-Bound Pillar.)*

#### Chain D1: *"Giant's 1H Club/Axe Rampage"* (4-Hit Initial Armed Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Earth-Shaking Foot Stomp:** Lifts colossal right boot (screen-left) high, slams ground with dust shockwave | `680 ms` | `L -> Center` *(Stomp)* | CLIPPED | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **2** | **Wide Club/Axe Golf-Swing:** Drags weapon along ground on screen-left, rips upward diagonally | `720 ms` | `DL -> UR` | CLIPPED | **YES** | **YES** (`3 pts` Heavy) | **YES** (`UR -> DL`) |
| **3** | **Left-Fist Backhand Swat:** Swings massive free left hand from screen-right like swatting a fly | `560 ms` | `R -> L` *(Fist)* | CLIPPED | **YES** | **YES** (`2 pts` Blunt) | **NO — UNPARRYABLE** |
| **4** | **Two-Handed Overhead Crater Slam:** Grips weapon with both hands, roars, slams straight down | `880 ms` | `Up -> Down` | **YES** | **YES** | **NO — UNBLOCKABLE** *(Guard-Crush!)* | **YES** (`Down -> Up`) |

#### Chain D2: *"Pillar / Tree-Trunk 'Bash and Slam' Stepback"* (4-Hit Post-Disarm & Gortoel Signature Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **Lumbering Stepback:** Stomps backward, plants stone pillar/trunk vertically with deafening thud | `500 ms` | *Retreat* | — | — | — | — |
| **1** | **Battering-Ram Horizontal Sweep:** Swings entire tree trunk/pillar horizontally across whole arena `R -> L` | `760 ms` | `R -> L` *(Wide)* | CLIPPED | **YES** *(Tight!)* | **YES** (`3 pts` Heavy) | **YES** (`L -> R`) |
| **2** | **Reverse Trunk Sweep:** Reverses momentum into massive `L -> R` sweep | `740 ms` | `L -> R` *(Wide)* | **YES** *(Tight!)* | CLIPPED | **YES** (`3 pts` Heavy) | **YES** (`R -> L`) |
| **3** | **Crushing Left-Hook Punch:** Releases one hand from pillar to throw sudden heavy punch from screen-right | `500 ms` | `R -> L` *(Fist)* | CLIPPED | **YES** | **YES** (`2 pts` Blunt) | **NO — UNPARRYABLE** |
| **4** | **Leaping Headbutt / Pillar Caber Slam:** Lunges head-first / slams pillar straight down onto player | `850 ms` | `Up -> Down` | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** *(if Headbutt)* / **YES** *(if Pillar)* |

#### Chain D3: *"Enraged Bare-Handed Brawler / Grab"* (3-Hit Second-Disarm Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Center Gut-Punch Haymaker:** Massive fist chambered center-mass *(tracks side leans — must Block!)* | `580 ms` | `Center` *(Tracking Fist)* | CLIPPED *(Tracks!)* | CLIPPED *(Tracks!)* | **YES** (`2 pts` Blunt) | **NO — UNPARRYABLE** |
| **2** | **Double-Arm Wide Clap:** Slams both colossal palms inward from left & right simultaneously *(must Block!)* | `600 ms` | `Both Sides -> Center` | CLIPPED | CLIPPED | **YES** (`3 pts` Blunt) | **NO — UNPARRYABLE** |
| **3** | **Two-Handed Bear-Grab / Ground Pound:** Lunges straight down center to grab/crush Siris into stone | `780 ms` | `Center` *(Grab/Slam)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |

---

### 5.5 Class E (`RIG_E_MECH`) — Mechanical Automaton & Exo-Mech Moveset
*Used by: Iron Golem, Plated Golem, Zero Mech.*
- **Parries to Stagger (`Parry Break`):** **`3` parries** (Iron/Plated Golem) or **`4` parries** (Zero Mech). Mechanical joints click and whirr audibly before sudden piston-accelerated swings (slow wind-up -> ultra-fast active frames!).

#### Chain E1: *"Dynamo Overload Sequence"* (4-Hit Golem Chain)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Gear-Wind Horizontal Smash:** Torso rotates `90°` with loud ratcheting click, whips *Kraken*/*Kludd* `L -> R` | `660 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`2 pts` + Shock) | **YES** (`R -> L`) |
| **2** | **Integrated Forearm Plate Ram:** Steam vents from left shoulder; slams iron shield-plate straight ahead | `580 ms` | `Center` *(Ram)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **3** | **Piston Uppercut Smash:** Crouches hydraulics, fires club straight up from floor with electric arc | `540 ms` | `Down -> Up` | **YES** | **YES** | **YES** (`3 pts` + Shock) | **YES** (`Up -> Down`) |
| **4** | **Tesla Ground-Discharge Slam:** Spins dynamo core overhead (`1.5x` spark burst), slams floor creating shockwave | `820 ms` | `Up -> Down` *(AoE)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **YES** (`Down -> Up` — *catches weapon before ground impact!*) |

#### Chain E2: *"Zero-Mech Servo Overdrive"* (5-Hit Boss Fury Chain — Exclusive to Zero Mech)
| Hit # | Move Name & Visual Wind-Up Telegraph | Wind-Up (`ms`) | Enemy Trajectory | Dodge Left | Dodge Right | Block (`BaseSwingShieldDrain`) | Parryable? (Canonical Opposing Swipe) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | **Thruster Stepback:** Booster vents hiss white steam as Zero Mech glides back into combat stance | `400 ms` | *Retreat* | — | — | — | — |
| **1** | **Jet-Assisted Diagonal Cut:** Boosts forward, slashing *X-SC2* ceramic blade `UR -> DL` | `410 ms` | `UR -> DL` | CLIPPED | **YES** | **YES** (`2 pts` + Drain) | **YES** (`DL -> UR`) |
| **2** | **Servo Spin Back-Slash:** Full `360°` waist-turret rotation slashing `L -> R` *(no footwork needed!)* | `370 ms` | `L -> R` | **YES** | CLIPPED | **YES** (`2 pts` + Drain) | **YES** (`R -> L`) |
| **3** | **X-Shield Inertial Slam:** Slams *Tempest*/*X-Shield* edge forward with concussive wave | `480 ms` | `Center` *(Bash)* | **YES** | **YES** | **NO — UNBLOCKABLE** | **NO — UNPARRYABLE** |
| **4** | **Cross-Cut Ceramic Sweep:** Rapid follow-up horizontal cut `R -> L` | `360 ms` | `R -> L` | CLIPPED | **YES** | **YES** (`2 pts` + Drain) | **YES** (`L -> R`) |
| **5** | **Reactor Overhead Execution:** Red visor flare + twin-hand overhead *X-SC2* guillotine chop | `640 ms` | `Up -> Down` | **YES** | **YES** | **YES** (`3 pts` + Drain) | **YES** (`Down -> Up`) |

---

## 6. Every Boss & Unique Encounter Specification

### 6.1 The Dark Knight (Prologue, Negative Bloodlines & Gatekeeper)

| Attribute | Prologue Encounter (*"The Sacrifice" — 20 Years Earlier*) | Standard Bloodline Gatekeeper (*Pre-Throne Room*) |
| :--- | :--- | :--- |
| **Location** | God King's Throne Room (Opening Tutorial) | Antechamber / Stairs immediately before Raidriar's Throne Room |
| **Rig & Scale** | `RIG_B_BRUTE` (`1.38x` scale) | `RIG_B_BRUTE` (`1.38x` scale) |
| **Equipment** | *Aeternum* Sword + *Aegis* Shield + *Dark Helm* + Obsidian *Dark Armor* | *Aeternum* (+25 Atk, **+15 Drain**) + *Aegis* Shield |
| **Level & Stats** | **Level 20** (Tutorial-scripted damage output: `15 dmg/hit`) | **Bloodline 1:** `Lv 12` (`1,660 HP`) $\to$ Scales as `min(K - 5, 5*(B-1) + 18)` |
| **Elemental Trait** | None during tutorial prompts | **Drain (LifeDrain):** Unblocked hits or elemental bleed heal Dark Knight for `50%` of Drain damage dealt |

#### Prologue State Logic & The Secret "Negative Bloodlines" (`-1` to `-10`) Easter Egg
1. **Normal Prologue Path:** The tutorial walks the player (*The Sacrifice*, Siris's father/predecessor) through interactive prompts: **Block**, **Dodge**, **Parry**, and **Slash**. The moment the player lands **1–2 counter-hits** on the Dark Knight, the fight cuts to a scripted cinematic: Raidriar rises from his throne, disarms the Dark Knight's opponent, impales the Sacrifice with **The Infinity Blade**, and speaks the opening Pangean monologue (*"Twenty years later..."* $\to$ **Bloodline 1** begins).
2. **Secret Negative Bloodlines Trigger (Exact Reproduction Spec):**
   - Must be triggered during the **Bloodline 1 Prologue** (fresh save or *Options $\to$ Restart Bloodline 1*).
   - When the tutorial prompts **"Hold Center to Block"**, the player **rapidly taps and releases** the Block button *without holding it*, dropping Siris's shield right as the Dark Knight's *Aeternum* strikes.
   - **Critical Condition:** The player must **NOT** land a counter-attack on the Dark Knight (landing hits triggers Raidriar's cutscene kill). Instead, let the Dark Knight deplete the player's HP to `0`.
   - On the Death Modal, select **"Restart the Castle"**.
   - **Result — Bloodline `-1`:** The game boots into **Bloodline `-1`**! The player spawns wearing the hidden futuristic **Dark Mech Set** (*Dark X-SC2*, *Dark Tempest*, *Dark Omega XOS-7*, *Dark Halo*, *Dark Fusion Ring*), enemies scale starting at **Level 50+**, and each subsequent death/loop decrements the Bloodline (`-1 -> -2 -> ... -> -10`). Reaching **Bloodline `-10`** unlocks the `"How'd You Do That?"` achievement and permanently unlocks the **Dark Mech Set** in the positive-Bloodline Store!

---

### 6.2 Castle Mini-Bosses (Horned Guardian, Marrow Fiend, Giants & Golems)

Unlike regular hallway guards, fixed junction nodes in the Dark Citadel act as **Mini-Boss Checkpoints** that gate branching paths or chests:

1. **The Bridge Gatekeeper — Horned Guardian (Bloodline 1, Fight #1):**
   - Always spawns at **Level 1** on Bloodline 1 Cobblestone Bridge (`360 HP`, *Iron Claw* + *Grummun*). Serves as the player's first unscripted real fight, introducing `Chain B1` (slow readable slashes + 1 unblockable Shield Bash).
2. **Courtyard / Lower Bridge / Prison Giants — Feral Troll, Executioner & Warden:**
   - Guard the Courtyard Central Archway and Lower Prison/Sewer path with `+2` bonus levels over surrounding nodes and `1.50x` HP multiplier.
   - Showcase the **Giant Weapon Disarm** spectacle (see Section 5.4) and force players off pure shield-turtling via Unblockable Foot Stomps (`Chain D1 Hit 1`) and Overhead Crater Slams (`Chain D1 Hit 4`).
3. **Stairway / Bridge Ambush — Marrow Fiend (v1.1):**
   - Spawns on the Interior Winding Stairs and Bridge from Bloodline 2+. Introduces **Drain** chip damage early and enters Low-HP Rage (`<40% HP` instead of `35%`) with a signature banshee shriek.
4. **Tower & Sanctum Construct — Iron Golem & Plated Golem:**
   - Guard the Upper Great Hall, Elevator, and Pre-Throne Sanctum (`Plated Golem` sits right before `The Dark Knight` on upper paths).
   - **Immunity:** Construct physiology grants innate **100% Immunity to Poison and Drain**; all *Kraken*/*Kludd* Chops inflict **Shock** (screen static + `2x` shield drain unless player wears a Shock-resistant shield).

---

### 6.3 Raidriar, The God King (Throne Room Final Boss)

Raidriar is the ruler of the Dark Citadel and the centerpiece boss of *Infinity Blade I*.

#### Complete Loadout & Scaling Table
- **Weapon:** **The Infinity Blade** (`+200` Attack player version; Boss version deals heavy physical + radiant Light/Fire fury waves with signature electric cyan-blue `#00D8FF` slash arc)
- **Shield:** **Sunstorm** (ornate solar-ray kite shield)
- **Helmet & Armor:** **Helio Helm** + **Helio Armor**

| Encounter Milestone | Raidriar Level | Exact Max HP | Slash Dmg | Chop / Fury Finisher Dmg | Speed Scalar | Elemental & Magic Rules |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1st Kill Target** (Bloodline 1..N) | **Level 50** | **`6,500 HP`** | `420` | `840` | `1.18x` | Takes normal Magic & Elemental damage; deals Light/Fire on Fury hits |
| **2nd Kill Target** (Post-1st Kill) | **Level 100** | **`19,500 HP`** | `980` | `1,960` | `1.30x` | **100% IMMUNE to ALL Magic Spells & ALL Elemental Damage!** |
| **3rd Kill Target** (Post-2nd Kill) | **Level 150** | **`38,000 HP`** | `1,680` | `3,360` | `1.40x` | **100% IMMUNE to ALL Magic & Elements**; `4` parries required per Parry Break |
| **4th Kill Target** (Post-3rd Kill) | **Level 200** | **`62,000 HP`** | `2,550` | `5,100` | `1.48x` | **100% IMMUNE to ALL Magic & Elements**; near-zero idle gaps |
| **$k$-th Kill Target** ($k \ge 5$) | **Level $50k$** | $6500 \cdot k^{1.62}$ | $420 \cdot k^{1.30}$ | $2.0 \times \text{Slash}$ | $\min(1.60, 1.15 + 0.08k)$ | **100% IMMUNE to ALL Magic & Elements** (Heal & Shield rings still buff Siris!) |

#### Two-Phase Encounter Structure & The `33% HP` Mid-Fight Cutscene Choice

```mermaid
flowchart TD
    A["Throne Room Intro Cutscene<br/>Raidriar descends stairs with The Infinity Blade"] --> B["PHASE 1 (100% -> 33% HP)<br/>Measured 3-to-4 Hit Chains (GK-1 & GK-2)"]
    B -->|"Player HP == 0"| C["Scripted Impale Death<br/>Advance to Bloodline B+1 (Raidriar stays same Level)"]
    B -->|"Raidriar HP <= 33% (First Kill Run)"| D["MID-FIGHT DISARM CINEMATIC<br/>Raidriar knocks Siris's sword onto stone floor!<br/>'Serve me... and live forever.'"]
    D -->|"Player Taps RAIDRIAR"| E["DARK ENDING ('Join Me')<br/>Siris kneels as Blood Slave -> Credits -> Restart Castle"]
    D -->|"Player Taps FALLEN SWORD (within 8s)"| F["Siris dives, rolls & reclaims Sword!<br/>Arena shifts toward sunlit Altar overlook"]
    B -->|"Raidriar HP <= 33% (Lv 100+ Repeat Kills)"| F2["Instant Roar Enrage Transition (No Join Prompt)"]
    F --> G["PHASE 2: GOD KING FURY (33% -> 0% HP)<br/>Unlocks 6-Hit Infinity Flurry (GK-3) + Rapid Kick/Bash Mixups<br/>Speed +20%, Fury Chance 75%"]
    F2 --> G
    G -->|"Raidriar HP == 0"| H["EXECUTION CUTSCENE<br/>Protagonist wrests The Infinity Blade & impales Raidriar!<br/>(Cinematic kill only — NOT a free inventory drop; Raidriar +50 Lv Next Run)"]
```

#### Raidriar Exclusive Attack Chains (`GK-1`, `GK-2`, `GK-3`)
- **Parries to Stagger:** **`3` parries** in Phase 1 (`4` parries at Lv 150+). Parrying Hit 1 of `GK-3` interrupts his 6-hit flurry on Lv 50, whereas at Lv 100+ he requires **2 parries inside the flurry** to break!

| Chain | Hit Sequence (Trajectory $\to$ Valid Defense) | Design Notes |
| :--- | :--- | :--- |
| **`GK-1` (*Royal Execution — 4 Hits*)** | **1.** Fast Forehand `UL -> DR` (`440ms`, Dodge L / Block `1 pt` / Parry `DR->UL`) $\to$ **2.** Backhand `R -> L` (`360ms`, Dodge R / Block `1 pt` / Parry `L->R`) $\to$ **3.** *Sunstorm* Shield Bash `Center` (`480ms`, **UNBLOCKABLE & UNPARRYABLE — Dodge L or R!**) $\to$ **4.** Delayed Overhead Infinity Slam `Up -> Down` (`650ms`, Dodge L or R / Block `3 pts` / Parry `Down->Up`) | Classic trap: players holding Block after Hit 2 get shattered by Hit 3's Shield Bash and eaten by Hit 4's `2x` Chop. |
| **`GK-2` (*Imperial Kick-Spin — 5 Hits*)** | **1.** Low Rising Slash `DR -> UL` (`380ms`) $\to$ **2.** Spinning Jumping Kick `L -> R` (`410ms`, **UNPARRYABLE** — Dodge L or Block `2 pts`) $\to$ **3.** Spin Follow Slash `L -> R` (`340ms`) $\to$ **4.** Horizontal Rip `R -> L` (`340ms`) $\to$ **5.** Lunging Center Impale Thrust `Center` (`550ms`, Dodge L/R or Parry `L->R`/`R->L`) | Mirrors the exact impale thrust Raidriar uses in cutscenes to kill the player's ancestors. |
| **`GK-3` (*Phase 2 "Infinity Flurry" — 6 Hits*)** | **0.** Stepback Flourish (`350ms`) $\to$ **1.** Dash Slash `L -> R` (`310ms`) $\to$ **2.** Rapid Return `R -> L` (`270ms`) $\to$ **3.** Rapid Cross `UL -> DR` (`270ms`) $\to$ **4.** Rapid Cross `UR -> DL` (`280ms`) $\to$ **5.** Roundhouse Kick `R -> L` (`360ms`, **UNPARRYABLE**) $\to$ **6.** Leaping Two-Handed Infinity Cleave `Up -> Down` (`540ms`, `3 pts` Chop) | Triggered below `33% HP`. Blistering `270ms` 4-slash cadence followed by an unparryable kick to punish parry-spammers before the aerial finisher. |

---

### 6.4 The Three Imprisoned Deathless Kings (Kuero, Gortoel, Ealoseum)

Once the player purchases and equips **The Infinity Blade** from the Store for **`514,900 Gold`** (`15,000 XP` to Master — note that defeating Raidriar only plays the impale cutscene with *The Infinity Blade* and does **not** grant it as a free drop!), descending into the **Dungeon beneath the Temple of Lantimor** and inserting *The Infinity Blade* into the glowing **Central Obelisk** unlocks three **Soul Cells** (left, center, right) in any order. Defeating all three unseals the fourth central blast door to the sci-fi Rebirth Chamber.

> **Deathless Kings NG+ Scaling Rule:** Each time the player completes the Dungeon Finale (defeating Zero Mech + Archarin) and enters the next New Game+ cycle, **all Dungeon Bosses gain `+100 Levels`** (e.g., NG+0: `50 / 100 / 150 / 200` $\to$ NG+1: `150 / 200 / 250 / 300` $\to$ NG+2: `250 / 300 / 350 / 400`).

| Boss Name | Soul Cell Door | Base Lv (NG+0) | Base HP | Rig Class | Weapon & Shield | Elemental Profile | Exclusive Item Drop / Unlock |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Kuero** | **Center Cell** | **Level 50** | `7,200 HP` | `RIG_C_DUAL` (`1.12x`) | Twin *Wormwood* Katanas (no shield) | **Ice** attacks; resists Ice & Poison | **Dragoor Scale** *(Magic Ring: Heal+++ / Shield+++ / Magic)* |
| **2. Gortoel** | **Right Cell** | **Level 100** | `24,500 HP` | `RIG_D_GIANT` (`2.20x`) | **Skeleton-Bound Pillar** (corpse tied to heavy column) | Pure Crushing Physical; **Vulnerable to Fire** (`1.5x` Fire dmg taken!) | **Dragoor Bone** *(Shield: Fire, Shock & Drain Immunity)* |
| **3. Ealoseum** | **Left Cell** | **Level 150** | `42,000 HP` | `RIG_B_BRUTE` (`1.40x`) | *The Enslaver* (LifeDrain goat-head mace) + *Vulcanis* Shield | **Fire + Drain** dual-elemental; **Immune to Fire & Shock** | **Dragoor Blade** *(Sword: massive Fire attack)* |

#### Individual Combat Profiles & Unique Twists
- **Kuero (The Silent Blade):** Fastest attack frame-data in IB1 (`1.25x` speed modifier on `RIG_C_DUAL` `Chain C1`). Uses twin *Wormwood* frost katanas in 5-to-6 hit chains with `220ms–280ms` gaps and sudden crouched sweep kicks. Low poise per hit, but requires **`3` parries** (or dodging the 5th twin-X chop) to open a `2.4s` window.
- **Gortoel (The Brute Tyrant):** Towering dim-witted Deathless giant who fights permanently in `Chain D2` (*"Bash and Slam"* stepback: wide horizontal pillar sweep `R -> L` $\to$ reverse sweep `L -> R` $\to$ unparryable left-hook punch $\to$ unblockable leaping headbutt/slam). Unlike regular Giants, Gortoel **cannot be disarmed** of his skeleton-tied pillar. Standard pillar sweeps **can** be absorbed by high-Shield builds (`3.0x` shield drain), while his headbutt/ground slam must be dodged.
- **Ealoseum (The Golden Conqueror):** Statistically the hardest standalone fight in IB1. Combines `RIG_B_BRUTE` heavy poise (**`4` parries required** for a Parry Break!) with `1.35x` speed (`Chain B2` & `Chain B3`), **Fire** shield-bleed from *Vulcanis*, and **LifeDrain** from *The Enslaver* (if the player blocks without Fire + Drain resistance, Ealoseum heals thousands of HP right through the player's shield!). Players are intended to beat Kuero (`Lv 50` $\to$ *Dragoor Scale* ring) and Gortoel (`Lv 100` $\to$ *Dragoor Bone* shield with Fire+Drain immunity!) *before* challenging Ealoseum (`Lv 150`).

---

### 6.5 Zero Mech (Rebirth Chamber Penultimate Boss)

Once Kuero, Gortoel, and Ealoseum are slain, the high-tech blast doors at the rear of the Dungeon slide open into Raidriar's **Sci-Fi Cloning / Rebirth Laboratory**—shattering the medieval fantasy illusion with sterile white metallic walls, cryo-pods, and holographic displays. Blocking the chamber is **Zero Mech**.

- **Base Level:** **Level 200** (`+100` per NG+ cycle $\to$ Lv 300, 400...)
- **Base Max HP:** **`52,000 HP`**
- **Rig & Scale:** `RIG_E_MECH` (`2.15x` scale, ~14 ft powered exo-suit)
- **Equipment:** Giant **X-SC2** Ceramic Blade (**+250 LifeDrain**) + **X-Shield / Tempest** Inertial Riot Shield
- **Immunities:** **100% Immune to Poison, Ice, and Shock** (takes full Physical, Light, and Dark damage)
- **Moveset:** Alternates `Chain E1` (*Dynamo Overload*) and `Chain E2` (*Zero-Mech Servo Overdrive* — jet-boosted diagonal cuts, `360°` waist-turret spins, unblockable *X-Shield* inertial rams, and *X-SC2* LifeDrain chops). Requires **`4` parries** for a `3.2s` Parry Break.
- **Critical Design Constraint — ZERO Post-Fight Heal:** When Zero Mech's HP hits `0`, its cockpit sparks and collapses, **immediately transitioning via cutscene into Archarin's duel WITHOUT refilling Player HP, Shield HP (unless regenerated by ring), or allowing Potion use from the inventory menu!**

---

### 6.6 Archarin, The Blood Slave (True Final Boss & Ancestor Twist)

#### Narrative Reveal & The Bloodline Descendant/Ancestor Twist
As Zero Mech crashes in smoking ruins, its cockpit hatch pops open and a human-sized knight in *Blue Steel* and *Plate Armor* climbs out, clapping slowly in mockery. He speaks in Pangean:
- **Who Archarin Is (Strict IB1 In-Game Text vs. Sequel Lore):** Within **IB1 itself** (where the player protagonist is unnamed—referred to only as *The Sacrifice* / descendant—and the names *"Siris"* and *"Ausar"* are **never spoken** until *Infinity Blade: Awakening* and *IB2*), Archarin reveals himself as **the player's own First Ancestor**—the original **Sacrifice** from Lantimor who marched on the Dark Citadel generations earlier. *(Retroactively in Awakening/IB2 lore, he was the mortal son of Ausar).*
- **The Betrayal:** Unlike Siris—who refused Raidriar's *"Join me"* offer—Archarin **knelt and accepted servitude** when Raidriar disarmed him in the Throne Room generations ago. Raidriar rewarded Archarin with ageless biological immortality as his **Blood Slave** (though *not* true Deathless rebirth) and entrusted him with guarding the Rebirth Chamber inside the **Zero Mech**.
- **Awakening the Infinity Blade:** When Siris defeats Archarin and impales him with *The Infinity Blade*, Archarin's quasi-immortal blood acts as the **final charge catalyst** needed to fully activate the Infinity Blade's dormant QIP-destroying rings (turning its glowing core online!). Behind Archarin's corpse, Siris activates the chamber's central holoprojector—revealing a **hologram of Earth and a shattered Moon**, proving the world is post-apocalyptic sci-fi rather than medieval antiquity, directly setting up *Infinity Blade: Awakening* and *Infinity Blade II*.

#### Archarin Exact Stats, Mirror Mechanic & Moveset
- **Unique Mirror-Stat Formula:** Rather than using a fixed boss table, **Archarin dynamically copies `100%` of the Player's current Max Health and Base Attack/Magic scaling** at the start of the duel (with a minimum floor of `Lv 150` / `12,000 HP` if the player somehow entered under-leveled):
  $$\text{ArcharinMaxHP} = \max\big(12000,\; 1.00 \times \text{PlayerMaxHP}\big)$$
  $$\text{ArcharinSlashDmg} = \max\big(950,\; 1.15 \times \text{PlayerBaseSlashDmg}\big)$$
- **Equipment:** **Claymourn** broadsword + **Tempest** shield + **Blue Steel** helmet + **Plate Armor**.
- **Elemental Trait:** **Dark Elemental Attacks** (`45%` of each strike is Dark damage, bleeding straight through almost all standard shields unless wearing *Dark Tempest* / *Omega* / *X-Shield*).
- **Signature Moveset (`RIG_A_KNIGHT` at `1.38x` Speed):**
  - Relentlessly chains **`Chain A3` (*Triple-Slash Stepback*: `Left -> Right -> Right -> Jumping Slam`)** and **`Chain A2` (*Kick & Shield-Bash Mixup*)**.
  - **Optimal Counter Rule:** Parrying the **very first `L -> R` dash slash** of his *Triple-Slash Stepback* (`300ms` window) **completely aborts the remaining combo** and puts Archarin into a full `3.2s` Parry Break!
  - **Authentic IB1 Burst Strategy:** Because Archarin's mirrored HP (`~8,000 – 18,000 HP` for a typical `Lv 45–80` player) is much lower than Zero Mech's `52,000 HP`, players who conserve their **Super Move** and a high-Magic ring (*Illuminatus*, *The Cog*, *Thorne*) during Zero Mech can unleash Super + Magic immediately at `t = 0.0s` of Archarin's duel to strip `60%–90%` of his health bar before he completes a single chain!
- **Post-Victory Unlocks:** Triggers the **True Ending** cinematic, rolls credits, awards the *X-SC2* / *Omega* endgame store tier, and prompts the player to either continue regular Bloodlines with all gear or enter **New Game+** (re-locking gear to earn infinite Skill Points via Multi-Mastery).

---

## 7. Survival Arena & Playable Multiplayer Titan Specs (v1.3)

Update 1.3 (*The Arena*) added two extra combat modes using the exact enemy roster above:

### 7.1 Single-Player Survival Mode (`Arena -> Survival`)
- **Structure:** Endless consecutive 1v1 gauntlet inside the stone Arena coliseum. Player HP **does NOT regenerate** between rounds (only healed via Magic Rings, Drain weapons, Character Level-Ups, or Potions).
- **Wave Scaling Formula ($W = 1, 2, 3\dots$):**
  - Wave 1 starts at $\text{Level}(W=1) = \max(1,\; \text{round}(0.5 \times \text{PlayerLevel}))$.
  - Each survived wave increments Titan Level by $\Delta L = +3 + \lfloor W / 5 \rfloor$.
  - **Spawn Pool Rotation:**
    - Waves `1–4`: `RIG_A_KNIGHT` & early `RIG_B_BRUTE` (*Hedge Knight, Rogue Knight, Horned Guardian, Brute*).
    - Waves `5, 10, 15, 20...` (**Milestone Boss Waves**): Spawns a scaled **Paladin**, **Golem**, **Wood Jester / Plated Sorok**, **Dark Knight**, or **Deathless King** (*Kuero / Gortoel / Ealoseum*) with `1.5x` Gold/XP payout.

### 7.2 Asynchronous / Pass-and-Play Multiplayer Titan Mode (`Arena -> Multiplayer`)
In Best-of-7 Arena matches where one participant plays as the **Titan**, the internal Titan AI parameters become player-controlled via the **Left-Side Vertical Speed/Power Slider** (Top = Fast Slashes; Bottom = `2x` Elemental Chops; Middle = Slow Delayed Timing Mixups) and **Bottom-Right Chain Dots + Timer**:

| Playable Titan Tier | Unlock Cost (Arena Chips/Gold) | Rig Class | Base Attack Bonus | Elemental Chop Perk | Max Chain Dots | Speed Scalar |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Horned Guardian** | Starter (Free) | `RIG_B_BRUTE` | `+25` | None | `3` Dots (`+2`) | `+1` (`1.00x`) |
| **2. Feral Troll** | Tier 2 | `RIG_D_GIANT` | `+35` | Unblockable Stomp Finisher | `3` Dots (`+2`) | `+1` (`0.95x`) |
| **3. Iron Golem** | Tier 3 | `RIG_E_MECH` | `+50` | Unblockable Forearm Ram | `4` Dots (`+3`) | `+1` (`1.00x`) |
| **4. Assassin** | Tier 4 | `RIG_A_KNIGHT` | `+40` | **Shock (`+5`)** | `4` Dots (`+3`) | `+3` (`1.20x`) |
| **5. Iron Guard** | Tier 5 | `RIG_A_KNIGHT` | `+50` | **Shock (`+10`)** | `5` Dots (`+4`) | `+4` (`1.30x`) |
| **6. The God King** | Tier 6 (Apex) | `RIG_A_KNIGHT` | `+60` | **Shock (`+15`)** + Infinity Flurry | `6` Dots (`+5`) | `+5` (`1.40x`) |

- **Multiplayer Titan Fury Skulls Mechanic:** Whenever the Knight damages the Titan during a Break window, **floating skull icons** burst across the Titan player's screen. Tapping skulls reduces the Titan's stun duration by `-0.12s` per skull and charges the **Titan Fury Meter**, which—when full—automatically unleashes that Titan's scripted high-speed **Fury Chain**!

---

## 8. Procedural Skeletal Rig & Attachment Socket Blueprint (Phase 2 Asset Pipeline)

To build all 28 IB1 Titans and Bosses procedurally in Python (`.glb` / `glTF 2.0` via `trimesh` + `pygltflib` with zero GUI/Blender dependencies), all five rigs share a standardized **22-bone humanoid/construct hierarchy** (fitting cleanly inside the engine's `24-Bone GPU Skeletal Skinning` uniform array `u_jointMatrices[24]`) with deterministic rig scale vectors and socket transforms:

```text
Root (0,0,0)
 └── Pelvis
      ├── Spine_01 -> Spine_02 -> Chest
      │    ├── Neck -> Head [Socket_Helmet, Socket_JesterDualFace (360° yaw), Socket_Stab_Head]
      │    ├── Clavicle_R -> UpperArm_R -> Forearm_R -> Hand_R [Socket_Weapon_R, Socket_Pillar_2H]
      │    ├── Clavicle_L -> UpperArm_L -> Forearm_L [Socket_Shield_L] -> Hand_L [Socket_Weapon_L]
      │    └── [Socket_Stab_Torso_Center, Socket_Stab_Shoulder_L, Socket_Stab_Shoulder_R]
      ├── Thigh_R -> Calf_R -> Foot_R -> Toe_R
      └── Thigh_L -> Calf_L -> Foot_L -> Toe_L [Socket_Stab_Knee_L]
```

| Rig ID | Pelvis Height (`m`) | Shoulder Width Scalar | Torso Mass Scalar | Head Scalar | Special Bone / Socket Behavior |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`RIG_A_KNIGHT`** | `0.96 m` | `1.00x` | `1.00x` | `1.00x` | Standard knight proportions; `Socket_Weapon_R` + `Socket_Shield_L`. |
| **`RIG_B_BRUTE`** | `1.22 m` | `1.38x` | `1.35x` | `1.05x` | Broad V-taper brute; oversized pauldrons on `Clavicle_L/R`. |
| **`RIG_C_DUAL`** | `1.04 m` | `1.08x` | `0.95x` | `1.05x` | Active `Socket_Weapon_R` + `Socket_Weapon_L`; `Head` supports full `360°` yaw keyframing (*Wood Jester*). |
| **`RIG_D_GIANT`** | `1.88 m` | `1.85x` | `1.90x` | `0.85x` | Detachable `Socket_Weapon_R` rigid-body impulse on 1st `Parry Break!!` $\to$ enables `Socket_Pillar_2H` two-hand IK constraint. |
| **`RIG_E_MECH`** | `1.80 m` | `1.75x` | `1.80x` | `0.90x` | `Spine_02` supports `360°` mechanical turret yaw (*Zero Mech*); `Forearm_L` integrates shield plate; `Kraken` club spins child `Dynamo_Rotor` bone. |

