# Infinity Blade (2010) — Complete Items, Equipment, Stats, Economy & Magic Bible

**Document ID:** `02_items_equipment_and_magic.md`  
**Target Title:** *Infinity Blade* (Chair Entertainment / Epic Games, iOS — Version 1.0 Launch through Version 1.4 Content Pack #4)  
**Scope:** Complete 1:1 database of all **146 equippable items** (`54 Weapons`, `29 Shields`, `31 Helmets` with `10` seasonal calendar models, `9 Armor Sets`, and `23 Magic Rings`), 3D procedural asset specifications for every piece of gear, all **8 castable Magic Spells & Rune Gesture Templates**, and exact mathematical formulas for the 4 Core Stats, Item Mastery, Character Leveling, Instant Gold Mastery, Store Economy, Potions, and Bloodline/NewGame+ Progression.

---

## 0. Canonical IB1 Equipment Model & Anti-Contamination Rules

To guarantee an authentic 1:1 recreation of the original 2010 *Infinity Blade* (`IB1`) and prevent feature bleed from *Infinity Blade II* (`IB2`, 2011) or *Infinity Blade III* (`IB3`, 2013), engineers must enforce the following architecture rules:

| System / Mechanic | Canonical *Infinity Blade I* (v1.0–v1.4) | Sequel Mechanics (*IB2* / *IB3*) — DO NOT MIX IN |
| :--- | :--- | :--- |
| **Player Equipment Slots** | **5 Fixed Slots:** `Weapon` (1H), `Shield`, `Helmet`, `Armor`, `Magic Ring` (`4` slots occupied at Bloodline 1 start until first Ring is bought/looted). | Added Light / Dual / Heavy weapon class stances replacing Shield on Dual/Heavy loadouts. |
| **Player Weapon Stance** | **Sword & Shield Stance ONLY.** Even axes, maces, clubs, katanas, scythes, and novelty items (`Bronze Axe`, `Retribution`, `Kraken`, `Forge`, `Gnarl`, `Silver`, `Poison Scythe`, `Touch of Death`, `Balloon of War`) are wielded one-handed in the right hand paired with an equipped left-arm Shield. | Split weapons into 1H Light, Dual-Wield (crouch-dodge), and 2H Heavy (directional block). |
| **Gem Slots & Forging** | **NONE.** Every item has deterministic, hardcoded stats, elemental damage/resistances, and passive enchantments (`Gold+`, `XP+`, `XPGain+`, `LifeDrop+`, `ItemDrop+`, `GoldDrop+`). | Added Square, Circle, Triangle, Diamond, and Hexagon Gems + Gem Fusion Forge. |
| **Armor Stat Function** | Armor grants **`+Health` ONLY** (plus `+50 Attack` on secret `Dark Omega XOS-7`, and `XPGain+` / `XPGain+++` on `Iron Armor` and `Omega` suits). Armor does **not** reduce incoming Titan damage by a percentage and has **no** Dodge Stamina points. | Added Dodge Points on Armor and Stamina Exhaustion on consecutive dodges. |
| **Helmet Stat Function** | Helmets grant small core stat boosts (`Health`, `Attack`, `Shield`, `Magic`) paired with **Economy / World Spawn Enchantments** (`Gold+`, `GoldDrop+`, `ItemDrop+`, `LifeDrop+`, `XP+`, `XPGain+`). | Replaced world-spawn enchantments with pure combat stats and Gem slots. |
| **Castable Ring Spells** | **8 Canonical Spells (`Tier 1` – `Tier 6`):** `Fire`, `Ice`, `Shock`, `Poison`, `Light`, `Dark`, `Heal`, `Shield`. (`Drain` exists on IB1 weapons and shield resistances, never as a drawn ring spell; `Dark Halo` grants flat `+50 Attack, +5 Shield` with zero spells). | Added castable `Blunt` (Weaken enemy attack) and `Drain` / `Holy` ring spells. |
| **Health Per Stat Point** | **`+60 HP` per point of `Health`** (`MaxPlayerHP = 60 * TotalHealth`). | Nerfed to `+50 HP` per point of `Health`. |
| **Total Equippable Items** | **146 Equippable Items** by v1.4 (`54` Weapons + `29` Shields + `31` Helmets + `9` Armors + `23` Rings), expanding from ~83 items at v1.0 launch. | *IB2* and *IB3* expanded into 250–400+ multi-stance items with potion crafting and keys. |

### Master Item Summary by Patch & Category

| Equipment Category | Total Items (v1.4) | Default BL1 Starter | Store Standard Pool | Boss / NG+ / Secret Unlocks | Base Price Range (Gold) | Base Mastery XP Range |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: |
| **1. Weapons** | **54** | `Steel Sword` | 48 | 6 (`The Infinity Blade`, `Dragoor Blade`, `Obsidian`, `Shard`, `X-SC2`, `Dark X-SC2`) | `320` – `2,495,000` | `540` – `100,000` |
| **2. Shields** | **29** | `Wooden Shield` | 26 | 3 (`Dragoor Bone`, `Tempest`, `Dark Tempest`) | `60` – `1,450,600` | `600` – `36,000` |
| **3. Helmets** | **31** *(40 3D models w/ Holiday skins)* | `Steel Helm` | 29 | 2 (`Fusion Helmet`, `Dark Fusion`) | `210` – `1,075,000` | `180` – `75,000` |
| **4. Armor Sets** | **9** | `Leather Armor` | 7 | 2 (`Omega Armor XOS-7`, `Dark Omega XOS-7`) | `1,900` – `1,350,600` | `3,800` – `150,000` |
| **5. Magic Rings** | **23** | *None equipped* (`Shattered Circle` 1st buy) | 19 | 4 (`Dragoor Scale`, `The Cog`, `Thorne`, `Dark Halo`) | `490` – `1,500,000` | `320` – `75,000` |
| **TOTAL** | **146** | **4 Starter Pieces** | **129** | **17 Special / Endgame Items** | **`60` – `2,495,000`** | **`180` – `150,000`** |

---

## 1. Complete Weapons Catalog (All 54 IB1 Weapons)

Every weapon in *Infinity Blade I* occupies the right-hand `Weapon` slot and is swung one-handed alongside an equipped left-hand Shield.
- **Sell Value Formula:** Unmastered = `floor(0.25 * Price)`; Mastered = `floor(0.50 * Price)`.
- **Elemental Types (`7` Weapon Elements):** `Fire`, `Ice`, `Shock` (Lightning), `Poison`, `Light` (White Magic — exclusive to `Bobi`), `Dark` (Black Magic), and `Drain` (LifeDrain — heals `PlayerHP` on open/scratch hits if unresisted by the Titan).
- **Patch Key:** `v1.0` (Launch), `v1.1` (Content Pack #1), `v1.2` (*The Deathless Kings* & NewGame+), `v1.3` (*The Arena*), `v1.4` (Content Pack #4 / *Awakening* tie-in).

### 1.1 Master Weapons Table (`#01` – `#54`)

| # | Exact Weapon Name | Patch / Unlock | Price (Gold) | Attack | Elemental / Secondary Bonus | Base XP to Master | 3D Mesh, Guard, Materials & VFX Specification (Asset Pipeline) |
| :---: | :--- | :---: | :---: | :---: | :--- | :---: | :--- |
| 01 | **Steel Sword** | `v1.0` (Starter Default) | `320` | `+4` | None | `640` *(540 in v1.0)* | Straight double-edged medieval arming sword forged in Torn; brushed medium-grey tempered steel blade with central fuller, simple downturned iron crossguard, brown leather-wrapped grip, and round iron wheel pommel. No elemental glow. |
| 02 | **Talon** | `v1.0` | `450` | `+5` | None | `820` *(620 in v1.0)* | Crude, forward-curving falchion/scimitar with a wickedly hooked hawk-bill tip; dark hammered wrought iron with bright ground edge bevels, asymmetrical hooked brass knuckle-guard, and rawhide-bound hilt. |
| 03 | **Bronze Axe** | `v1.0` | `570` | `+4` | `XPGain+` | `665` | Single-handed bearded battle axe cast from burnished reddish-gold bronze; crescent blade face deeply etched with geometric arcane runes, riveted to a dark oak haft with bronze pommel cap. |
| 04 | **Dawn Blade** | `v1.0` | `910` | `+4` | `Fire +1` | `720` | Elegant broadsword with a leaf-tapered gilded steel blade, sweeping sun-ray brass crossguard, and warm amber-orange emissive vein running up the central fuller; subtle heat-shimmer ember trail on slashes. |
| 05 | **Wormwood** | `v1.0` | `1,340` | `+6` | `Ice +1` | `750` | Brutal jagged frost-cleaver axe (wielded at giant scale by *Executioner* and katana-variant by *Kuero*); pale rime-frosted blue-grey steel head crusted with translucent ice crystals, spiked back-fluke, and cold cyan mist particles. |
| 06 | **Gemini** | `v1.0` | `1,950` | `+6` | `Drain +1` | `800` | Cursed twin-pronged tuning-fork broadsword featuring two parallel dark-steel blades separated by a narrow central void; horned crimson-iron guard and faint blood-red soul-wisps along the inner gap. |
| 07 | **Sword of Storms** | `v1.0` | `2,400` | `+5` | `Shock +4` | `900` | Signature blade of the *Storm Paladin*; angular lightning-stepped cobalt-and-silver steel blade with forked copper-gold Storm-crest crossguard and crackling electric-blue arcs jumping across the fuller. |
| 08 | **Slither** | `v1.0` | `2,850` | `+7` | `Poison +3` | `800` | Agile flamberge/kris sword wielded by the *Assassin*; sinusoidal serpentine wave-edged steel blade tinted venomous olive-green along its bevels, twin coiled-fang crossguard, and dripping green toxin vapor. |
| 09 | **Oathborn** | `v1.0` | `3,600` | `+10` | `XPGain+` | `1,000` | Utilitarian knightly longsword wielded by the *Hedge Knight*; wide, clean gunmetal-steel blade with squared ricasso, sturdy straight crossguard with notched tips, and crimson cord-wrapped grip. |
| 10 | **Claymourn** | `v1.0` | `4,000` | `+12` | None | `1,800` | **Iconic franchise logo silhouette sword** (also wielded by *Archarin*); massive heavy broadsword with distinctive rectangular notches cut along one spine edge, dark gunmetal core, bright silver bevels, and wide cruciform guard. |
| 11 | **Saw Tooth** | `v1.0` | `5,400` | `+8` | `Poison +4`, `XPGain++` | `1,500` | Savage butcher's machete/cleaver wielded by the *Brute*; thick single-edged blackened iron blade lined with deep triangular rip-saw teeth along the spine, stained with sickly green venom residue. |
| 12 | **FireBrand** | `v1.0` | `5,500` | `+11` | `Fire +2` | `1,900` | Sleek, aggressive flame-bladed saber with swept wing-like bronze quillons and a glowing molten-orange core channel bordered by blackened heat-blued steel edges; emits bright orange sparks on swing. |
| 13 | **Retribution** | `v1.0` | `6,600` | `+12` | `Health +5`, `Shield +4`, `Magic +2` | `2,000` | Heavy gothic flanged war-mace/club of subterranean Noc design; octagonal dark-iron striking head crowned with reinforced steel ribs and a top spike, wrapped leather shaft, no elemental glow. |
| 14 | **Kludd** | `v1.0` | `7,500` | `+10` | `Shock +4` | `2,200` | Ornate heavy shock-mace wielded by the *Plated Golem*; chunky rectangular electrum-and-brass block head inlaid with glowing cyan capacitor strips that discharge blue static sparks on impact. |
| 15 | **Marrow** | `v1.1` | `8,200` | `+15` | None | `2,400` | Signature organic bone-sword of the *Marrow Fiend*; carved from a fused titan spine and sharpened rib-blade in bleached ivory-white and dried-crimson bone, with vertebral processes forming a serrated guard. |
| 16 | **Riptide** | `v1.0` | `9,600` | `+13` | `Drain +5` | `2,900` | Sweeping aquatic cutlass/falchion with backwards-raked shark-gill barbs along the spine; polished deep sea-blue Damascus steel with pearl-inlaid wave guard and dark magenta-crimson Drain trail. |
| 17 | **Incubus** | `v1.0` | `11,400` | `+14` | `Ice +2` | `2,200` | Demonic frost broadsword wielded by the *Frozen Paladin*; angular bat-wing crossguard, dark obsidian-blue central fuller encased in pale glacier-white serrated steel edges, trailing icy vapor. |
| 18 | **Fang** | `v1.0` | `11,420` | `+12` | `Fire +3` | `2,600` | Signature sword of the *Inferno Paladin*; split predator-jaw guard clamping a curved, serrated crimson-and-charcoal blade whose inner teeth glow incandescent lava-yellow. |
| 19 | **Thorneblade** | `v1.0` | `13,000` | `+3` | `Drain +30` | `7,777` | Cursed vampire briar-sword; slender dark-iron rapier/longsword overgrown with vicious interlocking metallic rose-thorns along the ricasso and guard, pulsing with intense crimson-purple LifeDrain mist. |
| 20 | **Lady Finger** | `v1.2` | `14,900` | `+18` | `Drain +2` | `4,200` | Slender, needle-tapered aristocratic dueling estoc/rapier with an ornate silver swept-hilt basket guard; uniquely spawns whimsical **rainbow slash ribbons** and **floating pink/red heart particles** on stab hits. |
| 21 | **Bolt** | `v1.1` | `15,800` | `+15` | `Shock +4` | `3,800` | Angular industrial lightning-sword wielded by the *Knight Templar*; stepped zig-zag silver-steel silhouette resembling a stylized thunderbolt, copper coil collar, and bright cyan electrical crackle. |
| 22 | **Iron Claw** | `v1.0` | `17,500` | `+20` | None | `4,400` | Brutal heavy war-blade of the *Horned Guardian*; thick, cleaver-like dark cast-iron blade with three forward-hooking beast talons extending from the guard over the ricasso. |
| 23 | **Ruin** | `v1.0` | `19,360` | `+1` | `XPGain+++` | `9,900` | Deliberate "training/mastery" broken relic sword; fractured, pitted, rust-eaten ancient broadsword missing chunks of its edge and tip, trading raw Attack (`+1`) for massive `XPGain+++` acceleration. |
| 24 | **Unfaithful** | `v1.1` | `21,540` | `+22` | None | `3,900` | Deceptive asymmetrical saber wielded by the *Rogue Knight*; sleek mirror-polished curved edge opposed by a wickedly hooked, back-cutting spine spur and brown leather-wrapped curved grip. |
| 25 | **Glimmer** | `v1.0` | `24,200` | `+14` | `Poison +4` | `3,600` | Translucent emerald-tinted crystalline/glassy longsword wielded by the *Venom Paladin*; faceted prism blade that refracts sickly green-gold light from an ornate tarnished-silver guard. |
| 26 | **Ellorium** | `v1.0` | `29,200` | `+24` | None | `3,600` | Exotic Deathless alloy scimitar (twin-wielded by *Wood Jester*); seamless, fluid S-curved champagne-silver metallic blade with an integrated swept finger-loop guard and futuristic fuller cutouts. |
| 27 | **Nexus** | `v1.0` | `32,100` | `+26` | None | `3,000` | High-tech geometric broadsword; split parallel titanium blade rails bridged by glowing cyan-white hexagonal energy nodes and a clean architectural crossguard. |
| 28 | **Kraken** | `v1.0` | `36,600` | `+18` | `Shock +8` | `3,600` | Heavy electro-mechanical club wielded by the *Iron Golem*; massive dark-iron bludgeon housing an exposed spinning brass/copper rotary dynamo cage in its core that arcs high-voltage blue lightning. |
| 29 | **Ember** | `v1.1` | `40,000` | `+20` | `Fire +8` | `5,600` | Jagged sword forged of "frozen hellfire"; irregular volcanic-slag dark crust split open by incandescent orange-white magma fissures along the entire blade length and horned ember guard. |
| 30 | **Balloon of War** | `v1.3` | `45,000` | `+2` | `Drain +40` | `4,000` | Iconic novelty joke sword twisted from glossy red/magenta squeaky party-balloon segments (complete with knotted balloon-dog pommel and rounded crossguard); emits **rainbow slash trails**, **heart stab VFX**, and **squeaky rubber balloon SFX** on impact! |
| 31 | **Brunt** | `v1.0` | `45,200` | `+30` | None | `3,400` | Colossal salvaged-machinery battle axe/cleaver wielded by the *Feral Troll*; forged from heavy rusted cogwheel teeth and thick industrial iron boiler plates bolted to a reinforced metal pipe. |
| 32 | **Aeternum** | `v1.0` | `61,500` | `+25` | `Drain +15` | `5,800` | Signature soul-stealing greatsword of **The Dark Knight**; towering matte-obsidian gothic blade with hollow blood-channel cutouts, swept bat-horn crossguard, and deep violet-crimson Drain aura. |
| 33 | **Frostbite** | `v1.1` | `74,300` | `+24` | `Ice +10` | `6,400` | Heavy northern glacier greatsword; wide, jagged monolith of translucent deep-arctic blue ice fused around a pale silver-steel spine, continuously shedding snowflakes and freezing mist. |
| 34 | **Nerrix** | `v1.0` | `92,400` | `+28` | `Shock +10` | `5,400` | Famous shimmering alloy sword carried by Raidriar in the 2010 reveal trailer; sleek, tapered iridescent chrome-blue blade etched with fine glowing cyan circuit traces and forked energy guard. |
| 35 | **Touch of Death** | `v1.2` | `100,500` *(900,500 in v1.3 patch variant)* | `+10` | None | `14,200` | Bizarre novelty club shaped as the **giant severed grey-skinned pointing index finger of a god-like being** mounted on a gold/iron cuff hilt (with fingernail tip); plays **comical slap/poke cartoon SFX** on every hit! |
| 36 | **Forge** | `v1.0` | `122,050` | `+34` *(+28 in v1.0)* | `Dark +6` | `6,900` | Massive spiked furnace-club wielded by the *Warden*; heavy blackened cast-iron cage mace with glowing dark-purple/ember interior grates and thick pyramidal armor-piercing spikes. |
| 37 | **Khill** | `v1.1` | `158,000` | `+32` | `Poison +12` | `8,800` | Corroded curved saber recovered from ruined Trataan; pitted bronze-and-gunmetal scimitar weeping glowing chartreuse-green plague vapor along a notched, disease-eaten cutting edge. |
| 38 | **Echo** | `v1.3` | `199,990` | `+40` | None | `8,200` | Heavy island-driftwood war club bound in iron bands, carved with glowing pale-blue spiral acoustic runes, and studded with shark-tooth/metallic spikes along its striking ridges. |
| 39 | **Jawbreaker** | `v1.3` | `205,000` | `+40` | `Poison +6` | `8,350` | Brutal mandible-shaped bone-and-iron cleaver mace; heavy curved jawbone silhouette lined with jagged metallic molars coated in dark venomous green slime. |
| 40 | **Bobi** | `v1.2` | `265,000` | `+42` | `Light +8` *(ONLY Light weapon in IB1!)* | `9,800` | Noble warrior's radiant broadsword; gleaming white-gold hilt and polished platinum blade housing a brilliant **blinding white-gold Light energy edge** (precursor to *IB2*'s Solar Trans aesthetic). |
| 41 | **Shiver** | `v1.3` | `365,000` | `+12` | `Ice +48` | `7,400` | Pure elemental cryocrystal rapier/longsword; slender, needle-sharp shard of glowing cyan-white permafrost ice mounted in a frost-rimmed silver guard; prioritizes massive `+48 Ice` over raw physical. |
| 42 | **Ricochet** | `v1.4` | `400,000` | `+80` | `Health +10`, `Shield +12`, `Magic +20` | `7,500` | Well-balanced multi-stat angular alloy broadsword (associated with v1.4 *Rookbane* tier); faceted titanium-silver geometric planes with polished gold trim and balanced defensive counterweights. |
| 43 | **The Infinity Blade** | `v1.0` *(Unlocks in Store after slaying Raidriar)* | `514,900` | `+200` | None *(Unlocks Dungeon Obelisk & Deathless permadeath)* | `15,000` | **Flagship centerpiece sword of the game:** Double-edged split-core Deathless greatsword widening ~10 inches past the hilt before tapering to the tip, pierced along the central fuller by **3 graduated circular holes** near the base and **3 smaller holes** toward the tip; dark wrapped grip with diamond cutouts, circular hollow hilt ring with four exterior tapered points, bronzed technological inner circuitry channel, and brushed silver-titanium edges. **Unique VFX Rule:** Renders a **glowing blue slash hit-arc** despite being non-elemental (all standard non-elemental swords render a red-orange slash hit-arc). |
| 44 | **Dragoor Blade** | `v1.2` *(Dropped free on 1st kill of Ealoseum; `620,000` value)* | `620,000` | `+160` | `Fire +100` | `27,500` | Legendary Dragon-Slayer sword dropped by Deathless King **Ealoseum**; menacing dark-obsidian draconic blade with scalloped dragon-wing crossguard, scaled crimson-gold spine, and roaring hellfire aura. |
| 45 | **Silver** | `v1.4` | `645,000` | `+170` | `Dark +100` | `14,800` | Personal folded-steel katana of Deathless King **Kuero**; long, gracefully curved single-edged mirror-silver blade, circular iron tsuba guard, black silk tsuka-ito grip wrap, and shadowy purple-black Dark trail. |
| 46 | **Poison Scythe** | `v1.4` *(Originally `Bronze Scythe`)* | `945,000` | `+140` | `Poison +160` | `6,500` | Wicked mantis-like hooked war-sickle wielded in pairs by *Plated Sorok*; tarnished bronze-and-chitin curved reaper blade dripping bright toxic-green venom mist. |
| 47 | **Enslaver** | `v1.2` | `991,000` | `+100` | `Drain +120` | `12,500` | Oppressive heavy horned war-mace/cleaver wielded by **Ealoseum**; dark blackened-bronze head sculpted like a snarling horned ram/goat skull trimmed in gold, wreathed in thick crimson LifeDrain energy. |
| 48 | **Randor** | `v1.4` | `1,004,250` | `+170` | `Ice +230` | `10,900` | Regal arctic rune-greatsword; broad platinum-steel blade inlaid with glowing sapphire frost runes, horned ice-crown crossguard, and intense blizzard particle trail. |
| 49 | **Gnarl** | `v1.4` | `1,245,000` | `+190` | `Fire +190` | `12,500` | Twisted ancient wooden war-club cut from the Wretched Tree of Kataal; charred petrified black-bark roots knotted around a burning molten-ember heartwood core that spews cinders. |
| 50 | **Grayson** | `v1.3` | `1,250,400` | `+190` | `Health +20`, `Shield +30`, `Magic +16` | `12,500` | Heroic barbarian-prince broadsword (*He-Man* Power Sword homage); wide mirror-bright silver symmetrical blade with distinctive stepped twin-forked handguard, golden hilt accents, and zero elemental lock-in. |
| 51 | **Obsidian** | `v1.2` *(Unlocks in NG+ after Zero Mech)* | `1,338,000` | `+180` | `Shock +170` | `45,000` | Jagged, hooked volcanic-glass sword; glossy jet-black conchoidal-fractured obsidian blade with wicked saw-hooks, pulsing internally with purple-blue dark-lightning arcs. |
| 52 | **Shard** | `v1.2` *(Unlocks in NG++)* | `1,845,000` | `+190` | `Shock +200` | `7,100` | Pure jagged splinter of the Crystal of Illuminatus (also carried by *Iron Guard*); translucent glowing cyan-violet quartz crystal blade mounted in a minimal futuristic silver emitter hilt, crackling with intense lightning. |
| 53 | **X-SC2** | `v1.2` *(Unlocks in NG+ after Zero Mech)* | `2,490,000` | `+195` | `Drain +250` | `65,100` | Molecularly-sharp futuristic sci-fi ceramic sword wielded by the **Zero Mech**; matte white-and-grey composite tactical blade with angled geometric armor paneling, glowing cyan telemetry leds, and crimson laser-edge Drain glow. |
| 54 | **Dark X-SC2** | `v1.2` *(Negative Bloodline `-10` Secret Unlock)* | `2,495,000` | `+199` | `Dark +301` | `100,000` | **Ultimate highest-DPS weapon in IB1:** Stealth-black carbon-ceramic variant of the `X-SC2` from the secret *Dark Mech* set; matte stealth-black chassis, glowing crimson/violet circuit seams, and massive `+301 Dark` energy edge. |

---

## 2. Complete Shields Catalog (All 29 IB1 Shields)

Every shield in *Infinity Blade I* equips to Siris's left forearm, contributing flat **`+Shield` durability points** (`MaxShieldHP = BaseShield + ShieldItemBonus`) and **Elemental Resistances**:
- **How IB1 Shield Elemental Resistance Works:**
  1. When actively **Blocking** an enemy strike that carries an element (`Fire`, `Ice`, `Shock`, `Poison`, `Light`, `Dark`, `Drain`), an **unresisted** shield takes normal shield point drain **AND** lets `100%` of the enemy's elemental chip damage bleed directly into `PlayerHP`!
  2. Equipping a shield with **matching Elemental Resistance** completely **blocks `100%` of that element's bleed-through chip damage while Blocking**, AND passively reduces incoming elemental damage of that type by **`50%`** even if hit directly!

### 2.1 Master Shields Table (`#01` – `#29`)

| # | Exact Shield Name | Patch / Unlock | Price (Gold) | Shield Stat | Elemental Resistances & Bonuses | Base XP to Master | 3D Shape, Heraldry, Trim & Materials Specification (Asset Pipeline) |
| :---: | :--- | :---: | :---: | :---: | :--- | :---: | :--- |
| 01 | **Wooden Shield** | `v1.0` (Starter Default) | `60` | `+9` | None | `600` | Classic round medieval targe forged in Torn; vertical weathered oak planks bound by a riveted iron rim band and central domed iron boss. |
| 02 | **Iron Guard** | `v1.0` | `200` | `+10` | None | `1,420` | Heavy heater-shaped battered wrought-iron shield (carried by *Brute*); thick riveted grey iron plates with crossed reinforcing steel bars across the face. |
| 03 | **Grummun** | `v1.0` | `960` | `+8` | `XPGain+` | `2,000` | Brutalist notched buckler/targe carried by *Horned Guardian*; dark cast-iron disc with thick bolted outer teeth and bronze rune studs. |
| 04 | **Aegis** | `v1.0` | `1,720` | `+14` | None | `2,000` | Sleek, lightweight dark-obsidian kite shield carried by **The Dark Knight**; glossy faceted jet-black volcanic stone framed in gunmetal steel trim. |
| 05 | **Osseous** | `v1.1` | `4,920` | `+12` | `Fire`, `Ice` | `2,200` | Macabre skeletal shield carried by *Marrow Fiend*; fused bleached-ivory ribcage arches radiating around a horned monster skull centerpiece over stretched dark hide. |
| 06 | **Odin Guard** | `v1.0` | `7,940` | `+16` | `Shock` | `2,600` | Iconic tower-kite shield of the elemental *Paladins*; broad chamfered steel face embossed with a Norse-inspired thunder-cross relief and insulated copper-gold grounding rim. |
| 07 | **Dorn** | `v1.2` | `9,700` | `+15` | `Poison` | `3,000` | Angular heraldic heater shield of the *Rogue Knight*; brushed pewter-steel face divided by a raised vertical ridge with olive-bronze acid-resistant trim. |
| 08 | **Prime** | `v1.0` | `11,900` | `+22` | None | `3,100` | Masterwork layered composite shield (carried by *First Ancestor*); dozens of overlapping articulated steel-and-cured-leather lames riveted into a tapered teardrop silhouette. |
| 09 | **Supreme Shield** | `v1.0` | `14,600` | `+18` | `Ice`, `Shock`, `Poison` | `3,200` | Early game's premier 3-element tactical shield (carried by *Assassin*); sleek hexagonal brushed-titanium plate inlaid with three glowing status-warding rune nodes. |
| 10 | **Silverlight** | `v1.0` | `16,500` | `+20` | `Fire`, `Ice` | `4,200` | Mirror-polished silver kite shield carried by *Hedge Knight*; fluted bright-chrome face with ornate filigree border that reflects thermal and frost blasts. |
| 11 | **Ruby Shield** | `v1.0` | `23,500` | `+21` | `Fire`, `Ice`, `Shock` | `4,400` | Regal warrior-princess shield; gold-filigreed teardrop frame housing a large translucent faceted crimson-ruby centerpiece plate with warm red internal refraction. |
| 12 | **Sunstorm** | `v1.0` | `31,200` | `+25` | `Shock`, `Poison` | `6,200` | High-tech Deathless shield carried (in pale-gold variant) by **Raidriar, The God King**; elongated pointed oval of champagne-gold & platinum alloy with radiating sunburst cutouts and glowing cyan energy core. |
| 13 | **Hailstone** | `v1.0` | `43,000` | `+28` | `Ice` | `5,600` | Thick, jagged slab of unmelting blue-white northern glacier ice bound in frost-silver iron clamps, shedding cold mist particles. |
| 14 | **The Wall** | `v1.0` | `60,100` | `+50` | `XPGain+` | `9,400` | Massive rectangular Roman-scutum / tower barrier carved from ancient grey-brown petrified Stone Forest wood with heavy iron corner brackets; huge mid-game `+50` raw Shield spike. |
| 15 | **Norsal** | `v1.2` | `71,500` | `+32` | `Ice`, `Shock` | `6,360` | Rugged Nordic round-kite hybrid shield carried by *Knight Templar*; dark ironwood grain reinforced with interlocking brushed-steel Norse knotwork bands. |
| 16 | **Elith** | `v1.2` | `82,000` | `+36` | `Fire`, `Shock`, `XPGain+++` | `12,000` | Streamlined elven/Deathless wing-crested shield carried by *Cavalier*; burnished bronze-and-silver swept silhouette with glowing amber XP-conduit inlays. |
| 17 | **The Maiden** | `v1.2` | `104,300` | `+40` | `Fire`, `Dark` | `9,200` | Gothic iron-maiden shield; Coffin-shaped blackened iron face sculpted with a serene metallic maiden visage framed by menacing perimeter spikes. |
| 18 | **The Patriot** | `v1.2` | `145,200` | `+44` | `Fire`, `Ice`, `Poison` | `9,100` | Perfectly circular convex alloy buckler (*Captain America* Easter egg); concentric weathered red, silver-white, and cobalt-blue brushed metallic rings around a central star-embossed boss. |
| 19 | **Gnash** | `v1.2` | `172,800` | `+50` | `Poison` | `11,200` | Savage maw-shield; split dark-metal plates lined inward with interlocking jagged beast fangs over a glowing toxic-green throat recess. |
| 20 | **Cloven** | `v1.2` | `198,400` | `+48` | `Fire`, `Ice`, `Dark` | `9,940` | Deeply bifurcated twin-prong demon-hoof tower shield; charred crimson-and-obsidian split plates joined by dark-iron cross-bridges. |
| 21 | **Maximus** | `v1.2` | `242,000` | `+52` | `Shock`, `Poison`, `Dark` | `10,000` | Imperial gladiator heavy pavise; broad convex bronze-and-gunmetal plate embossed with eagle-wing laurels and reinforced rivets. |
| 22 | **Terrapin** | `v1.2` | `450,000` | `+60` | None | `14,800` | Heavy domed reptoid-carapace shield; organic hexagonal dark-olive/bronze tortoise-shell scutes offering massive pure physical block durability. |
| 23 | **Phoenix Guard** | `v1.2` | `502,000` | `+54` | `Fire`, `Light`, `Dark` | `20,350` | Ceremonial shield of the God-King's *Iron Guard* legions; swept rising-phoenix wing silhouette in gilded platinum and dark steel, warding both Light and Dark magic. |
| 24 | **Hexan** | `v1.3` | `556,400` | `+60` | `Light` | `26,450` | Futuristic honeycomb-matrix shield; angular 6-sided titanium frame tiled with refractive hexagonal white-gold energy cells. |
| 25 | **Dragoor Bone** | `v1.2` *(Dropped free on 1st kill of Gortoel; `610,000` value)* | `610,000` | `+65` | `Fire`, `Shock`, `Drain` | `21,500` | Trophy shield dropped by Deathless King **Gortoel**; massive curved dragon skull-plate and horned brow ridge in charred bone and volcanic scales; critical endgame **Drain resistance**. |
| 26 | **Foundry** | `v1.3` | `750,000` | `+70` | `Attack +20` *(Offensive Shield!)* | `36,000` | Heavy industrial smelter-door shield; thick slab of slag-crusted pig iron with glowing orange furnace vents and spiked bashing edges that add `+20 Attack`. |
| 27 | **Vulcanis** | `v1.2` | `760,750` | `+72` | `Shock`, `Light`, `Dark` | `30,500` | Signature shield of Deathless King **Ealoseum**; resplendent molten-gold and volcanic-obsidian kite shield with glowing magma-fissure channels; premier endgame caster-boss ward. |
| 28 | **Tempest** | `v1.2` *(NG+ / Zero Mech Unlock)* | `1,420,600` | `+80` | `Shock`, `Light`, `Drain` | `10,100` | **Highest Shield stat (`+80`) in IB1:** Futuristic white-and-titanium sci-fi riot shield of the *Omega / Zero Mech* set, featuring angled reactive-armor plates and glowing cyan energy emitters. |
| 29 | **Dark Tempest** | `v1.2` *(Negative Bloodline `-10` Secret Unlock)* | `1,450,600` | `+25` | `Attack +25` *(No elemental resist)* | `25,000` | Aggressive stealth-black carbon-ceramic variant of `Tempest` from the *Dark Mech* set; matte black angular plating with crimson LED trim, trading block pool for `+25 Attack`. |

---

## 3. Complete Helmets Catalog (All 31 IB1 Helmets + 10 Seasonal Holiday Skins)

Helmets in *Infinity Blade I* combine modest core stat bonuses (`Health`, `Attack`, `Shield`, `Magic`) with **World & Victory Multipliers** (`Gold+`, `GoldDrop+`, `ItemDrop+`, `LifeDrop+`, `XP+`, `XPGain+` — exact formulas in Section 6.5).

### 3.1 Master Helmets Table (`#01` – `#31`)

| # | Exact Helmet Name | Patch / Unlock | Price (Gold) | Core Stat Bonuses | Utility / Drop Enchantment | Base XP to Master | 3D Visor, Horns, Plumes & Silhouette Specification (Asset Pipeline) |
| :---: | :--- | :---: | :---: | :--- | :--- | :---: | :--- |
| 01 | **Steel Helm** | `v1.0` (Starter Default) | `210` | `Health +2` | `LifeDrop+` | `180` | Classic medieval close-helm forged in Torn; rounded brushed-steel skullcap with hinged T-slit visor, riveted brow band, and flared neck gorget. |
| 02 | **Gold Fury** | `v1.0` | `360` | `Attack +1` | `Gold+` | `920` | Polished burnished-gold barbute helm with a fierce Y-shaped ocular cutout and raised central sagittal crest. |
| 03 | **Plated Crown** | `v1.0` | `420` | `Shield +4` | `ItemDrop+` | `1,200` | Worn by *Hedge Knights*; blackened/supple iron face-mask helmet topped by jagged crown-like vertical brow tines and narrow horizontal eye slits. |
| 04 | **Raulum** | `v1.0` | `900` | `Health +1`, `Shield +2` | `XPGain+` | `2,800` | Grim, monstrous executioner's iron hood-helm (worn oversized by *Executioner*); riveted dark-grey face-cage with menacing swept cheek-spikes. |
| 05 | **Titanium Horn** | `v1.0` | `1,350` | None | `GoldDrop+` | `1,500` | Iconic helm of the *Horned Guardian*; rugged skull-like iron faceplate flanked by two massive outward-sweeping ridged bull horns. |
| 06 | **Blue Steel** | `v1.0` | `1,500` | `Health +2` | `Gold+` | `2,600` | Worn by **Archarin** (Blood Slave); sleek blued-steel knightly armet with an angular hawk-beak visor and silver trim. |
| 07 | **Phoenix Helm** | `v1.0` | `1,800` | `Health +3` | `LifeDrop+` | `1,200` | Heroic winged war-helm (*Hawkman* homage); bronze-and-gold open-jawed helm with dramatic upward-sweeping feathered metal wings on both temples. |
| 08 | **Mighty Helm** | `v1.0` | `2,700` | `Health +4` | `XP+` | `3,600` | Heavy cylindrical crusader greathelm in thick riveted grey steel with brass cross-reinforcement over narrow eye-slits. |
| 09 | **Holiday Helm** | `v1.1` *(Dynamic Calendar Skin!)* | `3,000` | `+2` Seasonal Stat *(Magic +2 in Dec)* | `ItemDrop++` / `Gold+` *(See Table 3.2)* | `1,000` *(2,000 in v1.3)* | **Shape-shifting calendar novelty helm:** Automatically swaps between **10 distinct holiday 3D models** based on system clock date (`Clauz` Santa hat, `Hallow` Jack-o'-lantern, `EggHead` bunny ears; full spec in Table 3.2). |
| 10 | **Midas Helm** | `v1.0` | `4,500` | `Attack +2` | `Gold++` | `3,600` | Opulent solid-gold royal mask-helm sculpted with stern classical facial features and radiant sun-crest brow filigree. |
| 11 | **Dark Helm** | `v1.0` | `4,550` | `Shield +4` | `ItemDrop++` | `3,600` | Towering horned obsidian war-crown of **The Dark Knight**; matte pitch-black fluted steel rising into tall twin demon-spire points above glowing shadow-slit eyes. |
| 12 | **Gladius** | `v1.0` | `4,620` | None | `GoldDrop++` | `3,600` | Classic Roman murmillo gladiator helmet; broad flanged bronze brim, high dorsal crest box, and perforated twin-grille face visor. |
| 13 | **Legion** | `v1.0` | `10,500` | `Shield +6` | `Gold+++` | `5,360` | Elite standardized military plate-helm; heavy gunmetal-and-brass cheekguards with a transverse horsehair-style metallic centurion crest (famous early gold-farming helm). |
| 14 | **Iron Skull** | `v1.0` | `11,800` | `Health +6` | `LifeDrop++` | `3,600` | Intimidating necromantic helm forged directly into the likeness of a grinning, hollow-socketed cast-iron human skull with spiked cranium rivets. |
| 15 | **Odin's Wisdom** | `v1.0` | `14,350` | None | `ItemDrop++` | `4,200` | Worn by *Brute*; ancient Norse-styled dark-iron spectacle helm engraved with knotwork runes and short swept Valkyrie temple-wings. |
| 16 | **Mana Crown** | `v1.1` | `19,500` | `Magic +6` | `ItemDrop+++` | `5,040` | Open-top arcane steel-and-electrum circlet helm inlaid with glowing sapphire mana conduits across the forehead and cheek-plates. |
| 17 | **The Snake** | `v1.0` | `23,000` | None | `LifeDrop++` | `4,300` | Sleek reptilian armet plated in overlapping emerald-and-bronze serpent scales, tapering to a flared cobra-hood neck guard and fang-slit visor. |
| 18 | **Adamantine** | `v1.0` | `28,200` | `Health +6`, `Attack +4` | `XP++` | `9,999` | Ultra-dense dark teal-grey alloy close-helm matching *Adamant Armor*; sharp angular faceted cheek-plates and unyielding reinforced brow ridge. |
| 19 | **Trajan** | `v1.1` | `37,900` | `Attack +4`, `Shield +4` | `Gold++` | `5,800` | Worn by *Rogue Knight*; imperial Roman praetorian helm in polished steel and gold trim with a tall forward-sweeping bladed mohawk crest. |
| 20 | **Kaldan** | `v1.1` | `62,100` | `Attack +9` | `XP+++` | `6,400` | Aggressive angular Deathless tactical helm; V-slit glowing visor recessed beneath sharp layered gunmetal-and-silver brow plates. |
| 21 | **Libertine** | `v1.2` | `98,100` | `Attack +8`, `Shield +6` | `XPGain+` | `7,500` | flamboyant duelist mask-helm with asymmetric baroque silver scrollwork, swept side-fin, and narrow fencing eye-mesh. |
| 22 | **Oroku** | `v1.1` | `124,900` | `Health +8`, `Magic +4` | `LifeDrop++` | `7,800` | Feudal samurai kabuto helmet (*Shredder* / Oroku Saki homage, worn by *Knight Templar*); flared shikoro neck-lames, fierce mempo Demon faceplate, and crescent kuwagata brow horns. |
| 23 | **Helio Helm** | `v1.0` | `148,100` | `Attack +10`, `Shield +8` | `Gold++` | `8,500` | **Iconic crown-helm of Raidriar, The God King:** Tall, sleek pale champagne-gold / platinum Deathless cranium rising seamlessly into **three sharp crown spires** (tallest central spire flanked by two temple spires), **completely blank/faceless** fluted V-ridged mask with zero eye-slits, and segmented black carbon-mesh neck/rear skull panel. |
| 24 | **Shadow** | `v1.2` | `152,350` | `Attack +12` | `LifeDrop++` | `12,000` | Worn by *Iron Guard*; stealth assassin hood-helm of fine matte-black chainmail mesh and sleek obsidian-blue visor plates with subtle cyan seam glow. |
| 25 | **Devil's Crown** | `v1.2` | `192,400` | None | `XPGain+++` | `18,250` | Sinister blackened-crimson coronet helm ringed with six upward-curving jagged demon horns and glowing ember-red visor slits. |
| 26 | **Royal Helm** | `v1.2` | `475,800` | `Health +10`, `Magic +10` | `Gold++` | `21,300` | Majestic sovereign greathelm in mirror-polished white steel richly inlaid with raised gold fleur-de-lis filigree and an integrated royal crown. |
| 27 | **Vim** | `v1.3` | `495,200` | `Shield +16` | `GoldDrop++` | `22,320` | Compact, aerodynamic futuristic speed-helm with swept back-fins, brushed titanium dome, and glowing visor strip. |
| 28 | **Colossal Helm** | `v1.3` | `620,000` | `Attack +20` | `Gold+++` | `32,000` | Oversized, heavily fortified juggernaut war-helm with thick layered dreadnought brow-plates, tusked jaw-guard, and heavy brass rivets. |
| 29 | **Conqueror** | `v1.3` | `675,000` | `Health +16`, `Shield +8` | `XP+++` | `28,500` | Dominant warlord helm featuring wide swept Winged-Hussar / warlord cheek-horns, dark Damascus steel plating, and gold victory laurels. |
| 30 | **Fusion Helmet** | `v1.2` *(NG+ Unlock)* | `980,750` | `Health +6`, `Shield +15` | `ItemDrop++++` | `54,000` | Futuristic powered-armor helmet of the *Omega XOS-7* set (*Shadow Complex* homage); sleek white-and-gunmetal sealed sci-fi combat visor with glowing cyan HUD optics. |
| 31 | **Dark Fusion** | `v1.2` *(Negative Bloodline `-10` Secret Unlock)* | `1,075,000` | `Attack +25` | `LifeDrop++` | `75,000` | Stealth-black carbon-composite variant of `Fusion Helmet` from the *Dark Mech* set; matte obsidian exo-helmet with menacing glowing crimson visor optics. |

### 3.2 Complete `Holiday Helm` (`#09`) Dynamic Calendar Variants (`10` 3D Skins)

When the player views or equips **`Holiday Helm`**, the engine checks the local calendar date (`MM-DD`) and swaps the 3D helmet mesh, display name, and `+2` core stat bonus dynamically across **10 seasonal forms** (explaining why asset rips count `30 + 10 = 40` total helmet meshes):

| Variant ID | Internal Asset Name | Season / Holiday | Active Date Window (`MM-DD`) | Dynamic Stat Bonus | 3D Mesh & Material Description |
| :---: | :--- | :--- | :---: | :--- | :--- |
| `09-A` | **Frosted** | Deep Winter | `Jan 01 – Jan 31` | `Attack +2`, `Gold+` | Rime-crusted steel cap crowned with jagged translucent blue-white icicles and snow-dusted trim. |
| `09-B` | **LoveBaby** | Valentine's Day | `Feb 01 – Feb 21` | `Magic +2`, `Gold+` | Glossy rose-pink & gold cherub-winged helm with heart-shaped visor aperture and ruby accents. |
| `09-C` | **Kaun** | St. Patrick's Day | `Feb 22 – Mar 22` | `Attack +2`, `Gold+` | Emerald-green & brass leprechaun top-hat / shamrock-crested knight helm with gold buckle band. |
| `09-D` | **EggHead** | Easter | `Mar 23 – Apr 30` | `Shield +2`, `Gold+` | Pastel-painted Easter-egg dome helm topped with tall articulated metallic/plush white bunny ears. |
| `09-E` | **Sprung** | Spring | `May 01 – Jun 14` | `Health +2`, `Gold+` | Verdant leaf-plated sylvan helm sprouting blooming spring flowers and vine scrollwork. |
| `09-F` | **Sunspike** | Summer Solstice | `Jun 15 – Aug 31` | `Health +2`, `Gold+` | Blazing bronze-and-gold solar helm ringed by spiky radiating sunbeams around a mirrored visor. |
| `09-G` | **Leatherhead** | Football Season | `Sep 01 – Sep 30` | `Shield +2`, `Gold+` | Vintage stitched brown-leather American gridiron football helmet reinforced with a steel knightly cage facemask. |
| `09-H` | **Hallow** | Halloween | `Oct 01 – Oct 31` | `Attack +2`, `Gold+` | Carved orange Jack-o'-lantern pumpkin war-helm with twisted stem crown and glowing fiery yellow triangle eyes/grin. |
| `09-I` | **Gobble** | Thanksgiving | `Nov 01 – Nov 30` | `Health +2`, `Gold+` | Pilgrim buckle-hat / bronze turkey-plumage crest helm with fanned autumn-colored tail-feather plates. |
| `09-J` | **Clauz** | Christmas / Yuletide | `Dec 01 – Dec 31` | `Magic +2`, `ItemDrop++` / `Gold+` | Festive crimson-velvet & white-fur Santa hat draped over a polished steel knightly visor with a jingling white pom-pom tip. |

---

## 4. Complete Armor Catalog (All 9 IB1 Armor Sets)

In *Infinity Blade I*, equipping an Armor suit replaces Siris's entire body mesh (torso cuirass, pauldrons, vambraces, gauntlets, tassets/cloth, cuisses, greaves, and sabatons) and directly adds to the **`Health`** stat (`+60 MaxHP` per `+1 Health`).
- **Survival / Arena Full-Heal Rule:** Purchasing and equipping a new suit of Armor immediately restores `PlayerHP` to `100% MaxPlayerHP`.

### 4.1 Master Armor Sets Table (`#01` – `#09`)

| # | Exact Armor Name | Patch / Unlock | Price (Gold) | Stat & Enchantment Bonuses | Equivalent HP Bonus (`×60`) | Base XP to Master | 3D Plate Structure, Pauldrons, Cloth & Trim Specification (Asset Pipeline) |
| :---: | :--- | :---: | :---: | :--- | :---: | :---: | :--- |
| 01 | **Leather Armor** | `v1.0` (Starter Default) | `1,900` | `Health +6` | `+360 HP` | `3,800` | Rugged wasteland brigandine: stitched dark-brown boiled leather cuirass with cross-chest buckle straps, asymmetrical studded iron right pauldron, chainmail hauberk sleeves, tattered drab-brown cloth tabard skirt, and strapped leather-and-iron shin greaves. |
| 02 | **Bronze Armor** | `v1.0` | `6,400` | `Health +10` | `+600 HP` | `7,200` | Classical burnished reddish-gold bronze muscle/segmented cuirass over dark olive-tan quilted gambeson, tiered Gladiator-style bronze lames on the shoulders, embossed greaves, and weathered leather tassets. |
| 03 | **Iron Armor** | `v1.0` | `20,750` | `Health +15`, `XPGain+` | `+900 HP` | `10,000` | Heavy utilitarian knightly harness (worn in crimson tint by *Hedge Knight*): dull hammered dark-grey iron breastplate with central ridge, heavy riveted spaulders, chainmail voiders, and torn burgundy-brown cloth waist-skirt. |
| 04 | **Plate Armor** | `v1.0` | `40,850` | `Health +21` | `+1,260 HP` | `13,400` | Iconic high-medieval Gothic full plate (worn by *The Sacrifice* in Prologue & *Archarin*): gleaming fluted silver-steel cuirass, symmetrical layered wing-pauldrons with haute-piece neck guards, articulated finger gauntlets, royal blue/crimson-trimmed fauld tassets, and pointed sabatons. |
| 05 | **Adamant Armor** | `v1.0` | `96,000` | `Health +28` | `+1,680 HP` | `16,000` | Heavy fantasy dreadnought harness forged from dark greenish-teal adamantine alloy: thick, sharp-angled geometric chest plates, spiked interlocking fortress pauldrons, brass-riveted trim, and heavy armored thigh-plates with minimal exposed cloth. |
| 06 | **Helio Armor** | `v1.0` | `204,000` | `Health +34` | `+2,040 HP` | `18,000` | **Signature regal Deathless armor of Raidriar, The God King:** Streamlined, organic-futuristic platinum-silver and pale champagne-gold fluted plating, sweeping high-collared solar pauldrons, carbon-weave under-suit seams, and subtle glowing cyan QIP energy conduits. |
| 07 | **Night Armor** | `v1.2` | `740,000` | `Health +52` | `+3,120 HP` | `58,000` | Worn by the God-King's elite *Iron Guard*: sleek, matte obsidian-black & midnight-blue stealth Deathless plate with razor-edged overlapping lames, swept shadow-pauldrons, and faint glowing ice-blue seam accents. |
| 08 | **Omega Armor XOS-7** | `v1.2` *(NG+ Unlock)* | `1,250,600` | `Health +60` *(Highest HP!)*, `XPGain+++` | `+3,600 HP` | `96,000` | Pure sci-fi powered combat exoskeleton (*Shadow Complex* XOS-7 Mark V homage): matte white-and-gunmetal ceramic composite chest rig, hydraulic shoulder servos, carbon-fiber undersuit muscles, and glowing cyan reactor/circuit lines. |
| 09 | **Dark Omega XOS-7** | `v1.2` *(Negative Bloodline `-10` Secret Unlock)* | `1,350,600` | `Health +50`, `Attack +50`, `XPGain+++` | `+3,000 HP` *(+50 Atk!)* | `150,000` | Spec-ops stealth-black variant of `Omega Armor XOS-7` from the *Dark Mech* set: matte carbon-black mechanized exo-armor with crimson-glowing reactor core and seam conduits; **only armor in IB1 that grants `+50 Attack`**. |

---

## 5. Complete Magic Rings & Spellbook Catalog (All 23 Rings & 8 Spells)

### 5.1 Master Magic Rings Table (`#01` – `#23`)

Equipping a Magic Ring activates the top-right **Magic HUD Icon** in combat, adds to the **`Magic`** stat, and unlocks **only the specific spells inscribed on that Ring** (`1` to `3` spells per ring, at **Spell Tiers `1` through `6`**; `Dark Halo` is a spell-less pure combat-stat ring).

| # | Exact Ring Name | Patch / Unlock | Price (Gold) | Magic Stat | Spells Contained on Ring (Exact Tier) | Base Cooldown (`BaseCooldownSec`) | Base XP to Master | Visual Band & Gemstone Description (UI / 3D Inspection Asset) |
| :---: | :--- | :---: | :---: | :---: | :--- | :---: | :---: | :--- |
| 01 | **Shattered Circle** | `v1.0` | `490` | `+1` | `Ice 1` | `25s` | `320` | Cracked, weathered grey-iron signet band split down its bezel, pulsing with a faint pale-cyan frost spark inside the fracture. |
| 02 | **Ring of Flames** | `v1.0` | `520` | `+3` | `Fire 1` | `25s` | `940` | Dark blackened-bronze band set with a smoldering cabochon fire-opal that radiates miniature orange ember wisps. |
| 03 | **Lightning Round** | `v1.0` | `540` | `+3` | `Shock 1` | `25s` | `940` | Smooth brushed-copper & silver conduit band with a recessed electric-blue glass ring crackling with tiny static arcs. |
| 04 | **Rusty Ring** | `v1.0` | `590` | `+4` | `Heal 1` | `28s` | `940` | Pitted, orange-brown rust-corroded iron loop housing a dull warm-green/white restorative quartz stone. |
| 05 | **Ring of Elements** | `v1.0` | `2,440` | `+6` | `Fire 1`, `Ice 1`, `Shock 1` | `28s` | `900` | Ornate tri-bezel silver band set with three small faceted gems (ruby-red, glacier-blue, electric-cyan) etched with elemental runes. |
| 06 | **Shield Halo** | `v1.0` | `4,810` | `+2` | `Heal 2`, `Shield 1` | `30s` | `1,700` | Polished platinum-steel band crowned by a raised floating circular silver halo arc glowing soft white-blue. |
| 07 | **Venom Ring** | `v1.0` | `5,990` | `+3` | `Poison 2`, `Fire 1`, `Shield 1` | `30s` | `1,600` | Coiled tarnished-gunmetal serpent ring clutching a glowing toxic-emerald stone flanked by amber side-studs. |
| 08 | **Frozen Band** | `v1.0` | `6,400` | `+4` | `Ice 2`, `Heal 1`, `Shield 1` | `30s` | `1,900` | Thick ring carved directly from translucent arctic-blue glacier crystal rimmed in frosted silver filigree. |
| 09 | **Gridiron** | `v1.0` | `10,500` | `+6` | `Light 2`, `Shield 2` | `32s` | `2,100` | Heavy architectural steel signet ring featuring a crisscrossed iron lattice cage over a bright white-gold luminous core. |
| 10 | **The Conduit** | `v1.0` | `14,500` | `+13` | `Heal 2`, `Fire 2`, `Poison 2` | `32s` | `6,140` | High-tech bronze-and-titanium band traced with glowing copper circuit channels feeding a tri-color arcane prism. |
| 11 | **Zeus Loop** | `v1.2` | `29,200` | `+8` | `Shock 3`, `Shield 2` | `34s` | `6,500` | Grand electrum-gold band sculpted as twin opposing lightning bolts encircling a brilliant high-voltage sapphire core. |
| 12 | **Circle of Life** | `v1.2` | `38,800` | `+16` | `Heal 3`, `Shield 2` | `35s` | `8,350` | Intertwined golden vine-and-leaf filigree band set with a warm glowing emerald-white vitality pearl. |
| 13 | **Ring of Ice and Fire** | `v1.0` | `75,300` | `+30` | `Heal 3`, `Fire 3`, `Ice 3` | `36s` | `14,200` | Iconic split-duality ring: left half forged of frosted silver & blue sapphire ice, right half of blackened gold & molten ruby flame; premier mid-late game `+30 Magic` ring. |
| 14 | **Jade Band** | `v1.2` | `189,000` | `+1` | `Poison 4` | `36s` | `9,350` | Seamless, mirror-smooth ring carved from a single piece of deep imperial green jade, pulsing with concentrated toxic mist. |
| 15 | **Cryo Loop** | `v1.2` | `239,500` | `+16` | `Ice 4`, `Heal 3` | `38s` | `11,800` | Futuristic Deathless cryo-emitter band in brushed chrome with angular blue crystalline vents shedding freezing vapor. |
| 16 | **Soulless Circle** | `v1.0` | `350,000` | `+6` | `Dark 4`, `Poison 4`, `Fire 4` | `38s` | `18,350` | Void-black obsidian band engraved with spectral skull/rune reliefs that drink ambient light, rimmed in eerie violet-purple shadow fire. |
| 17 | **Dragoor Scale** | `v1.2` *(Dropped free on 1st kill of Kuero; `405,000` value)* | `405,000` | `+16` | `Heal 4`, `Fire 4` | `38s` | `24,350` | Trophy ring dropped by Deathless King **Kuero**; armored band fashioned from an iridescent crimson-and-black dragon scale with glowing ember veins. |
| 18 | **Kward** | `v1.2` | `640,000` | `+20` | `Heal 5` | `40s` | `25,200` | Heavy, archaic square-bezel gold-and-platinum relic ring housing a massive radiant white-green `Heal 5` sanctuary crystal. |
| 19 | **Fire Circle** | `v1.0` | `752,000` | `+40` | `Fire 6`, `Poison 6`, `Heal 4` | `42s` | `24,000` | **Highest `+Magic` stat (`+40`) in IB1:** Blazing gold-and-obsidian band wreathed in a continuous halo of sculpted flames around an incandescent `Tier 6` solar-red core. |
| 20 | **Illuminatus** | `v1.0` | `809,200` | `+4` | `Fire 5`, `Ice 5`, `Shield 5` *(Tier 5/6 endgame ward)* | `42s` | `57,350` | Mystical ring of a secret shadow-cult; triangular gold-and-platinum all-seeing-eye geometric bezel radiating intense arcane white-blue light. |
| 21 | **The Cog** | `v1.2` *(NG+ Unlock)* | `1,200,000` | `+2` | `Light 5` | `40s` | `54,100` | Precision industrial gear-tooth ring taken from the power core of an ancient Deathless machine; gunmetal cogwheel teeth glowing blinding white-gold between every gear slot. |
| 22 | **Thorne** | `v1.4` *(NG+ Unlock)* | `1,454,000` | `+1` | `Heal 5`, `Shock 6`, `Dark 6` | `45s` | `68,350` | Spiked outlaw-warlord iron ring bristling with razor thorns, crackling simultaneously with dark violet shadow and electric cyan lightning. *(See Implementation Note below).* |
| 23 | **Dark Halo** | `v1.2` *(Negative Bloodline `-10` Secret Unlock)* | `1,500,000` | `+0` *(Attack +50, Shield +5)* | **None** *(Pure Stat Ring — Magic HUD disabled)* | `N/A` | `75,000` | Secret *Dark Mech* tactical ring: sleek stealth-black carbon-titanium band with crimson power-cell LEDs; grants **`+50 Attack, +5 Shield`** instead of spells. |

> [!WARNING]
> **Historical `Thorne` Ring Gesture Bug & Clean Fix:** In original iOS v1.4, drawing a hurried rounded `|_|` for `Heal 5` on **`Thorne`** (`#22`) frequently mis-classified as `Shock 6` (`/_/`) or `Dark 6` (`\/`) due to naive corner-count priority. As specified in `01_combat_and_controls.md` Section 5.3, our `$1`/`$P` recognizer checks `width/height ∈ [0.45, 2.2]` with **two ~90° bottom corners** (vertical left down-stroke → horizontal bottom stroke → vertical right up-stroke) cleanly separated from single-valley `\/` (`Dark`) and alternating-diagonal `/_/` (`Shock`), ensuring `Heal 5` fires with 100% reliability!

---

### 5.2 Complete Magic Spellbook, Rune Glyphs & Scaling Formulas

All parameters below are **100% synchronized** with `01_combat_and_controls.md` Sections 5.3, 6.1, 6.3, and 6.4.

#### 1. Magic Stat Potency & Ring Cooldown Equations
- **Spell Potency Multiplier (`SpellMultiplier`):**
  Per the official Epic Games manual (*"Every point after 10 in Magic does an additional percent of damage"*), Siris starts at `BaseMagic = 10` (`1.00x`), and every point of `TotalMagic = BaseMagic + GearMagic` above `10` adds **`+1%` uncapped linear scaling** (plus higher-tier Rings multiply the base tier table `SpellBase(Tier)`):
  $$\text{SpellMultiplier} = 1.00 + 0.01 \times \max\!\left(0,\; \text{TotalMagic} - 10\right)$$
- **Ring Recharge Cooldown Timer (`T_cooldown`):**
  Every Ring begins each battle **`100%` Ready**. Once a spell is successfully cast, the Ring recharges in real time during active combat (pausing during cutscenes/menus) according to:
  $$T_{\text{cooldown}} = \max\!\left(1.5\text{s},\; \text{BaseCooldownSec} \times \left(1.0 - \frac{\text{TotalMagic}}{185.0}\right)\right)$$
  - At `TotalMagic = 10`: `94.6%` of `BaseCooldownSec` (`~23.6s` on Tier 1 rings; `~42.6s` on `Thorne`).
  - At `TotalMagic = 95`: `48.6%` of `BaseCooldownSec` (`~12s – 21s`).
  - At `TotalMagic >= 180`: Hits the **`1.5s` animation floor** (enabling IB1's iconic late-NG+ infinite-spellcast stunlock/heal builds).

#### 2. Complete 8-Spell Rune Gesture & Tier `1`–`6` Potency Table

| Spell Name | Drawn Glyph | Strokes | Touch Gesture Path & Recognizer Rule | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Tier 5 | Tier 6 | Exact Combat Resolution & Status Effect |
| :--- | :---: | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **`Fire`** | **`O`** | `1` | **Circle:** Closed continuous loop (CW or CCW; `start_end_dist < 0.35 * diag`, turning `270°–450°`). | `120` | `220` | `350` | `520` | `750` | `1,050` | **`100%` Instant Fire Burst** + `2.0s` visual flame engulfment; interrupts Titan swing. Opposes `Ice` (`2.0x` vs Ice Titans). |
| **`Ice`** | **`┐` / `\|`** | `1` | **Inverted-`L` Hook (`┐`) or Vertical Line (`|`):** Official IB1 Ring UI icon is `┐` (short horizontal right stroke → long vertical down stroke), while the forgiving in-game recognizer accepts **both** `┐` and a straight top-to-bottom vertical swipe `|` (`width/height < 0.45`). | `110` | `200` | `320` | `480` | `700` | `980` | **`100%` Instant Ice Burst** + **Chill (`5.0s`)**: slows Titan attack animation speed to **`0.85x`**. Opposes `Fire` (`2.0x` vs Fire Titans). |
| **`Shock`** | **`/_/`** | `1` | **Zig-Zag / Lightning Bolt (`Z`):** 3-segment acute zig-zag (`2` interior corners `< 105°`). | `130` | `240` | `380` | `560` | `800` | `1,120` | **`50%` Instant Hit** + **Electrified DoT (`5.0s`, 5 ticks @ `15%`/s = `125%` total)** with blue arc jolts. Opposes `Poison`. |
| **`Poison`** | **`X`** | `1` or `2` | **Crossed `X` / Hourglass:** Two intersecting diagonal strokes (`\` + `/`) OR continuous figure-8 hourglass `\ _ /`. | `140` | `260` | `410` | `600` | `860` | `1,200` | **`35%` Instant Hit** + **Poisoned DoT (`8.0s`, 8 ticks @ `12.5%`/s = `135%` total)** — highest total damage-per-cast in IB1. Opposes `Shock`. |
| **`Light`** | **`/\`** | `1` (or `2`) | **Upward Caret / Triangle:** Up-right to top apex, then down-right (`/\`, optional horizontal base `/_\`). | `130` | `240` | `380` | `560` | `800` | `1,120` | **`50%` Instant Flash** + **Searing Light DoT (`5.0s`, 5 ticks @ `15%`/s = `125%` total)**. Opposes `Dark`. |
| **`Dark`** | **`\/`** | `1` | **Downward `V` Chevron:** Down-right to bottom valley vertex, then up-right (`\/`). | `135` | `250` | `400` | `580` | `830` | `1,160` | **`100%` Instant Heavy Shadow Burst**; interrupts Titan swing. Opposes `Light`. |
| **`Heal`** | **`\|_\|`** | `1` (or `3`) | **Open-Top `U`-Box / Square:** Down → Right → Up (`|_|`) or closed 4-sided box `[]`. | `150` | `275` | `425` | `600` | `850` | `1,150` | **Instant Self-Heal:** Restores `floor(SpellBase * SpellMultiplier)` to `PlayerHP` (clamped to `MaxPlayerHP`), interrupting Titan windup safely. |
| **`Shield`** | **`\| \|`** | `2` (or `1` arch) | **Two Parallel Vertical Lines (`| |`)** (`dx > 24pt`) OR **Upside-Down `'U'` Arch (`∩`)** (`up -> across -> down`, two vertical legs joined at top). | `12` | `22` | `35` | `50` | `75` | `105` | **Instant Shield Repair:** Restores `floor(SpellBase * SpellMultiplier)` to `ShieldHP` (clamped to `MaxShieldHP`); **fully repairs a `Shield Broken!` (`0`) shield mid-fight!** |

> [!NOTE]
> **Why Both `| |` and Upside-Down `'U'` (`∩`) Must Match `Shield`:** In the original IB1 gesture recognizer, the on-screen Shield rune displays an arch/parallel-pillar ward: players who lift their finger draw `| |` (2 parallel vertical strokes), while players who keep their finger down trace `∩` (up-left, across top, down-right, as described in Robyrt's IB1 FAQ). Accepting **both** `2 parallel vertical strokes` AND `1-stroke top-closed arch (2 top ~90° corners, open bottom)` guarantees 100% muscle-memory fidelity for all IB1 veterans while remaining completely distinct from `Heal` (`|_|`, open top / closed bottom) and `Light` (`/\`, single pointed apex)!

---

## 6. Character Leveling, Mastery, Stats & Economy Formulas

### 6.1 Character XP vs. Item Mastery XP (The Canonical `1/N` Slot Funnel)

```mermaid
flowchart LR
    VICTORY["Post-Battle TotalXP<br/>(BaseXP + 5 Victory Modifiers) * M_XP_Gear"] --> SPLIT["Even 1/N Slot Split<br/>(N = 4 without Ring, N = 5 with Ring)"]
    SPLIT --> SLOT_U["Unmastered Equipped Slot i<br/>Absorbs min(SlotShareXP, RemainingXP_i)"]
    SPLIT --> SLOT_M["Already-Mastered Equipped Slot j<br/>DISCARDS SlotShareXP (Shown in RED!)"]
    SLOT_U --> ITEM_BAR["Item Mastery Bar +AbsorbedXP_i<br/>Reaches Target -> MASTERED! (+1 Skill Point)"]
    SLOT_U --> CHAR_BAR["Character Level XP Bar +AbsorbedXP_i<br/>Reaches LevelThreshold(L) -> LEVEL UP!<br/>(+2 Skill Points + 100% Full HP Heal)"]
    SLOT_M -.->|"0 XP"| CHAR_BAR
```

1. **No Independent Character XP Pool:** Siris **only** gains Character Level XP through XP successfully absorbed by **unmastered** currently equipped items (`N = 4` slots before owning a Ring; `N = 5` slots once a Ring is equipped):
   $$\text{SlotShareXP}_i = \left\lfloor \frac{\text{TotalXP}}{N} \times M_{\text{ItemXPGain}, i} \right\rfloor$$
   $$\text{AbsorbedXP}_i = \begin{cases} \min\!\left(\text{SlotShareXP}_i,\; \text{MasteryTargetXP}_i - \text{MasteryXP}_i\right) & \text{if Slot } i \text{ is Unmastered} \\ 0 & \text{if Slot } i \text{ is Mastered} \end{cases}$$
   $$\text{CharacterXPGained} = \sum_{i=1}^{N} \text{AbsorbedXP}_i$$
2. **Mastered Item Completion (`MasteryXP_i == MasteryTargetXP_i`):**
   - Displays a golden **`MASTERED!`** stamp on the Post-Battle Summary and awards **`+1 Skill Point`** immediately.
   - Its sell price permanently doubles from **`25%`** to **`50%`** of purchase price.
   - On all subsequent battles while kept equipped in the same NewGame cycle, its `1/N` share (`20%` with 5 items) is **discarded in red** (`0` Character XP!). If all `N` equipped items are Mastered, Siris gains **`0` XP** from combat until unmastered gear is equipped or `NewGame+` is started.
3. **Character Level-Up Threshold Curve (`XPToNextLevel(L)`):**
   Moving from Character Level `L` to `L + 1` requires cumulative absorbed Mastery XP scaling linearly-quadratically so that mastering all items yields the exact canonical IB1 level progression:
   $$\text{XPToNextLevel}(L) = 500 + 250 \times (L - 1) + 15 \times (L - 1)^2$$
   - Level `1 → 2`: `500 XP` (reached on Fight #1–#2 of Bloodline 1!).
   - Level `10 → 11`: `3,965 XP`.
   - Level `30 → 31`: `20,365 XP`.
   - Level `50 → 51`: `48,765 XP`.
   - **Level-Up Reward:** Grants **`+2 Skill Points`** AND **instantly restores `PlayerHP` to `100% MaxPlayerHP`**!

### 6.2 Exact Level Cap Calculation & New Game+ (`NewGame+`) Re-Mastery

- **Sum of Base Mastery XP Across All 146 Items (Original Game `C = 0`):**
  - `54` Weapons = **`519,702 XP`**
  - `29` Shields = **`297,570 XP`**
  - `31` Helmets = **`386,739 XP`**
  - `9` Armors = **`372,400 XP`**
  - `23` Rings = **`492,380 XP`**
  - **Grand Total Base Mastery Pool (`OG`, v1.4 including Dark Mech & NG+-locked items):** **`2,068,791 XP`** (`~1,218,000 XP` across standard non-NG+ / non-Negative-Bloodline items, placing the pure first-cycle `OG` soft cap right around **Level 59** for standard store items and **Level 83** if Negative Bloodlines + Dungeon drops are mastered before `NG+`, matching historical GameFAQs/Reddit empirical records!).
- **Skill Points Budget in First Cycle (`OG`):**
  - Mastering `K` items awards **`+K` Skill Points** (`+1` per item, up to `+146` across the full catalog).
  - Leveling from `Level 1` to `Level L` awards **`2 × (L - 1)` Skill Points** (`+2` per level).
- **New Game+ (`NewGame+`, Cycle `C = 1, 2, 3, ...`, unlocked after defeating Zero Mech & Archarin in `NODE_18`):**
  - **What Resets:** Player Gold resets to `0`; Inventory resets to the 4-piece Starter Loadout (`Steel Sword`, `Wooden Shield`, `Steel Helm`, `Leather Armor`).
  - **What Persists:** Character Level `L`, all allocated Skill Points, Negative Bloodline `-10` store unlocks, and Unlock eligibility for `Obsidian` / `X-SC2` (`NG+`) and `Shard` (`NG++`).
  - **Item Re-Mastery (`Item [2]`, `Item [3]`, ...):** Every item in the game becomes unmastered again for Cycle `C`, with its required Mastery XP increased by **`+100%` of Base XP per NG+ cycle**:
    $$\text{MasteryTargetXP}(C) = \text{BaseMasteryXP} \times (C + 1)$$
    - `Original Game (C = 0)`: `1x BaseMasteryXP` (`+1 Skill Point` on master)
    - `NewGame+ (C = 1)`: `2x BaseMasteryXP` (`+1 Skill Point` on re-master)
    - `NewGame++ (C = 2)`: `3x BaseMasteryXP` (`+1 Skill Point` on re-master)
  - Because `NewGame+` cycles repeat indefinitely (`C → ∞`), **there is NO hard Character Level cap in IB1** across NewGame+ cycles!

### 6.3 Paying Gold to Master Items Early & Store Economy Rules

1. **Instant Gold Mastery (`^` / `>>` Button in Inventory):**
   - Any unmastered owned item (`MasteryXP < MasteryTargetXP`) can be mastered immediately in the Inventory menu by paying Gold proportional to its **remaining unearned XP** and item tier ratio:
     $$\text{GoldToMaster}(\text{Item}) = \left\lceil \left(\text{MasteryTargetXP} - \text{MasteryXP}\right) \times \max\!\left(2.5,\; \frac{0.50 \times \text{ItemPrice}}{\text{BaseMasteryXP}}\right) \right\rceil$$
   - **Crucial IB1 Rule:** Paying Gold to master an item **feeds `100%` of that remaining XP (`MasteryTargetXP - MasteryXP`) directly into Siris's Character Level XP Bar**, triggering Character Level-Ups (`+2 Skill Points` + Full Heal) in addition to the item's **`+1 Mastery Skill Point`**!
   - **Master-and-Sell Net Cost Trick:** Since mastering an item raises its sellback value from `25%` to `50%` of `ItemPrice` (`+0.25 * ItemPrice` refund), players in late Bloodlines routinely buy cheap/mid-tier unmastered store gear, pay Gold to master it for `+1 Skill Point` + Character XP, and sell it back at `50%` value!
2. **Store Buy & Sell Rules:**
   - **Buy Price:** Fixed `Price (Gold)` in Tables 1–5 (does **not** inflate in NG+).
   - **Sell Price (Unmastered):** `floor(0.25 * Price)`.
   - **Sell Price (Mastered):** `floor(0.50 * Price)`.
   - **Equipped Item Lock:** You **cannot** sell your currently equipped Weapon, Shield, Helmet, or Armor (you must equip another owned item in that slot first; if you own only 1 Magic Ring, selling it unequips the Ring slot back to `None`).
   - **Starter Gear Re-Purchase:** If you sell `Steel Sword`, `Wooden Shield`, `Steel Helm`, or `Leather Armor` after upgrading, they remain available in the Store at their canonical prices (`320g`, `60g`, `210g`, `1,900g`).
3. **Character Stat Redistribution (`Reset Stats` Button):**
   - Located on the Character Stats screen; refunds **100% of spent Skill Points** (preserving innate Level 1 baseline `2 / 10 / 10 / 10` and gear bonuses) so the player can re-spec freely.
   - **Exponential Gold Cost:**
     $$\text{RestatGoldCost}(R) = 100{,}000 \times 2^{R}$$
     where `R = 0` is the first reset (`100,000 Gold`), second reset is `200,000 Gold`, third is `400,000 Gold`, fourth is `800,000 Gold` (`R` resets to `0` upon starting `NewGame+`).

---

### 6.4 The 4 Core Stats — Exact Starting Values & Per-Point Gains

Synchronized 1:1 with `01_combat_and_controls.md` Section 6.1:

| Core Stat | Innate Base (`Lv 1` Naked) | BL1 Starter Gear Bonus | BL1 Level 1 Total | Gain Per `+1` Skill Point Allocated | Exact Runtime Formula |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`Health`** | `2` (`120 HP`) | `+2` (`Steel Helm`) + `+6` (`Leather Armor`) = `+8` | **`10`** (**`600 HP`**) | **`+60 MaxHP`** | `MaxPlayerHP = 60 * (2 + AllocatedHealthPts + GearHealth)` |
| **`Attack`** | `10` | `+4` (`Steel Sword`) | **`14`** | **`+1 Physical Damage`** per `1.0x` slash (`+2` on Stab/Huge, `+2.5` Mega, `+3` Ultra) | `RawSlashDmg = 10 + AllocatedAttackPts + GearAttack` |
| **`Shield`** | `10` | `+9` (`Wooden Shield`) | **`19`** | **`+1 Shield Durability Point`** | `MaxShieldHP = 10 + AllocatedShieldPts + GearShield` *(Regens `100%` free after every fight)* |
| **`Magic`** | `10` | `+0` *(until 1st Ring bought)* | **`10`** | **`+1%` Spell Potency** (for every pt above `10`) **+ `-0.54%` Base Cooldown** (`1/185`) | `SpellMult = 1.00 + 0.01 * max(0, TotalMagic - 10)`<br>`T_cd = max(1.5s, BaseCD * (1 - TotalMagic / 185))` |

---

### 6.5 Passive Equipment Enchantment Multipliers (`+` to `++++`)

Helmets, Weapons, Shields, and Armors carry six distinct passive enchantment tags. Note the critical distinction between **`XP+`** (global battle XP multiplier) and **`XPGain+`** (slot mastery XP accelerator):

| Enchantment Tag | Found On Categories | Tier `+` | Tier `++` | Tier `+++` | Tier `++++` | Exact Mathematical Effect in Engine |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **`Gold+`** | Helmets | `+15%` | `+30%` | `+50%` | — | Multiplies **Gold amount** yielded by defeated Titans, Gold Bags, and Chests: `GoldEarned = floor(BaseGold * (1 + GoldBonus))`. |
| **`GoldDrop+`** | Helmets (`Titanium Horn`, `Gladius`, `Vim`) | `+10%` | `+20%` | — | — | Increases spawn probability `P(Spawn)` of random world Gold Bags across the 31 castle pickup anchors at Bloodline start. |
| **`LifeDrop+`** | Helmets (`Steel Helm`, `Iron Skull`, `Oroku`, `Shadow`, `Dark Fusion`) | `+8%` | `+16%` | — | — | Increases conversion rate of world pickup anchors into **Health Potions** (`P_potion = 0.20 + Bonus`) at Bloodline start. |
| **`ItemDrop+`** | Helmets (`Plated Crown`, `Mana Crown`, `Fusion Helmet`) | `+4%` | `+8%` | `+14%` | `+25%` | Increases roll probability of receiving a **free unowned Equipment piece** from world Treasure Chests and defeated Titans. |
| **`XP+`** | Helmets (`Mighty Helm`, `Adamantine`, `Kaldan`, `Conqueror`) | `+15%` | `+30%` | `+50%` | — | Global Post-Battle `TotalXP` multiplier (`M_XP_Gear` in `01_combat_and_controls.md` Sec 7.3), boosting **all 5 equipped slots**! |
| **`XPGain+`** | Weapons (`Bronze Axe`, `Oathborn`, `Saw Tooth`, `Ruin`), Shields (`Grummun`, `The Wall`, `Elith`), Helmets (`Raulum`, `Libertine`, `Devil's Crown`), Armors (`Iron`, `Omega`, `Dark Omega`) | **`1.25x`** | **`1.50x`** | **`2.00x`** | — | Accelerates `SlotShareXP_i` absorbed by **that specific item** (`SlotShareXP_i = floor((TotalXP / N) * M_ItemXPGain)`), mastering it & feeding Character XP up to `2x` faster! *(Fixes an early v1.0 display quirk so `XPGain+` works reliably on every item).* |

---

### 6.6 Potions & Bloodline Gold Scaling Economy

Synchronized 1:1 with `03_world_story_and_progression.md` Section 2.2:

1. **Health Potions Economy:**
   - **Strictly Out-of-Combat Usage:** IB1 has **no** mid-battle potion button. Health Potions are consumed solely between fights via the Character/Inventory screen (or exploration HUD shortcut) to restore `PlayerHP` before tapping the red Crossed-Swords engage icon.
   - **World Health Vials:** Glowing crimson/blue glass flasks spawned at castle pickup anchors (`~2` per Bloodline baseline, boosted by `LifeDrop+` / `LifeDrop++`) or inside Treasure Chests (`20–22%` roll); restore **`100%` Full `MaxPlayerHP`** (or `50% MaxHP` for Small Store Vials).
   - **Store Purchase Option:** To prevent soft-locks before multi-fight boss gauntlets, the Store offers `Small Heal Potion` (`150 Gold`, restores `50% MaxHP`) and `Full Heal Potion` (`500 Gold`, restores `100% MaxHP`), scaling by `+25%` per NG+ cycle (`Carry Cap = 5` in strict classic v1.0 mode, expandable to `99` in QoL/v1.4 inventory stack).
2. **Post-Battle Titan Gold Drop Formula:**
   Every defeated Titan awards Gold on the Victory Screen alongside `TotalXP`, scaling with `TitanLevel`, effective Bloodline `B_eff = B + 10 * C`, Overkill `Finishing Bonus!` slashes, and equipped `Gold+` helmet bonus:
   $$\text{BattleGoldDrop} = \left\lfloor \left(40 + 28 \times \text{TitanLevel} + 8 \times \text{TitanLevel}^{1.35} + \text{OverkillGold}\right) \times \left(1 + \text{GoldPlusBonus}\right) \right\rfloor$$
   - **Bloodline 1 (`TitanLevel 1–8`):** Yields **`75 – 450 Gold`** per regular Titan (`~2,000 Gold` on Dark Knight / Raidriar), pacing the player cleanly through `Talon` (`450g`), `Shattered Circle` (`490g`), `Iron Guard` (`200g`), and `Leather/Bronze Armor` across Bloodlines 1–2.
   - **Bloodline 5 (`TitanLevel 25–45`):** Yields **`1,400 – 4,200 Gold`** per Titan.
   - **Dungeon Deathless Kings & Negative/High Bloodlines (`TitanLevel 100–250+`):** Yields **`8,000 – 35,000+ Gold`** per boss (plus `2,000 – 15,000 Gold` Soul Cell chests and `50%` sellback of duplicate/mastered drops), financing `The Infinity Blade` (`514,900g`), `Omega Armor XOS-7` (`1,250,600g`), and `X-SC2` (`2,490,000g`).
