export const LIGHTING_ZONES = Object.freeze({ZONE_A_EXTERIOR:{id:"ZONE_A_EXTERIOR",name:"Shingle and Causeway Overcast",/* docs/WORLD_MAP.md 6 / 9.18: exterior key light is cold overcast (6500-7000 K, ~#A3B1B2); only the Light is warm */sunDir:[0.58,0.64,-0.5],sunColor:[1.12,1.21,1.22],shadowSkyColor:[0.24,0.36,0.48],rimColor:[0.84,0.92,0.96],rimStrength:0.72,rimExponent:3,fogColor:[0.74,0.79,0.84],fogDensity:0.0065,godRays:true},ZONE_B_GREAT_HALL:{id:"ZONE_B_GREAT_HALL",name:"Hull-Roofed Halls, Whale-Oil Light",sunDir:[0.32,0.78,-0.54],sunColor:[1.05,0.86,0.62],shadowSkyColor:[0.14,0.24,0.32],rimColor:[0.58,0.82,0.96],rimStrength:0.8,rimExponent:3,fogColor:[0.16,0.22,0.28],fogDensity:0.014,godRays:true},ZONE_C_THRONE_PEAK:{id:"ZONE_C_THRONE_PEAK",name:"Lantern Gallery, Night Beams",sunDir:[0.18,0.84,-0.51],sunColor:[1.42,1.38,1.32],shadowSkyColor:[0.26,0.34,0.46],rimColor:[0.85,0.94,1],rimStrength:0.92,rimExponent:2.8,fogColor:[0.68,0.74,0.82],fogDensity:0.005,godRays:true},ZONE_D_DUNGEON_SCIFI:{id:"ZONE_D_DUNGEON_SCIFI",name:"The Throat, Black Water and Root-Glow",sunDir:[0,0.95,-0.31],sunColor:[0.78,0.96,1.18],shadowSkyColor:[0.08,0.16,0.24],rimColor:[0,0.85,1],rimStrength:1.05,rimExponent:2.6,fogColor:[0.05,0.11,0.16],fogDensity:0.018,godRays:false}});
export const WORLD_ENCHANTMENT_BONUSES = Object.freeze({goldPlus:{none:0,"+":0.15,"++":0.3,"+++":0.5},goldDrop:{none:0,"+":0.1,"++":0.2},lifeDrop:{none:0,"+":0.08,"++":0.16},itemDrop:{none:0,"+":0.04,"++":0.08,"+++":0.14,"++++":0.25}});
export const CASTLE_NODES = Object.freeze({
NODE_00:{"id":"NODE_00","name":"Deck of the Patient Wren (Prologue — the Night of the Wreck)","zone":"ZONE_C_THRONE_PEAK","modelPath":"assets/models/arenas/node_00_prologue_throne.glb","musicExplorationTrack":"track_01","musicCombatTrack":"track_10","arenaGeometryRecipe":{"archetype":"circular_sanctuary_dais","radiusM":14,"heightM":22,"features":["shattered_gothic_ribs","rose_window_ruins","monolithic_throne","lancet_storm_sky"]},"entrySpline":{"durationSec":4.2,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.65,14],[0,1.68,9.5],[0,1.7,5.2],[0,1.7,2.2]],"lookAtPoints":[[0,2.4,-9],[0,2.2,-8.5],[0,2,-7.5],[0,1.95,-6]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":45,"idlePitchDownDeg":-15,"idlePitchUpDeg":24,"inspectYawDeg":30,"inspectPitchDeg":15},"encounter":{"encounterIndex":0,"isTutorial":true,"isBoss":true,"fixedFoeId":"foe_17","foePool":["foe_17"],"baseLevelBL1":20,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2],"scriptedFollowupCutscene":"SCENE_01B_BOARDING"},"chest":null,"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_00_rose_ruins","label":"Stove-In Stern Light","panHint":"Broken stern window looking aft at the wheel & the steady light off the bow","worldAnchor":[-2.2,0.88,-2.1],"heroPos":[-2.2,0,-2.1],"cameraEye":[-2.75,1.72,-0.55],"cameraLookAt":[0.0,3.45,-9.0]}],"outgoingLinks":[{"id":"link_00_to_01","targetNodeId":"NODE_01","label":"The First Ebb","forkId":null,"worldAnchor":[0,1.55,-6.0],"condition":"prologue_completed"}]},
NODE_01:{"id":"NODE_01","name":"The Shingle","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_01_river_bridge.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_03","arenaGeometryRecipe":{"archetype":"coastal_arch_bridge","widthM":6.5,"lengthM":26,"features":["rushing_creek","mossy_parapets","cliffside_cairn","distant_curtain_wall"]},"entrySpline":{"durationSec":4.5,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[-1.8,1.6,15],[-0.8,1.68,10.2],[0,1.72,5.8],[0,1.72,2.4]],"lookAtPoints":[[0.4,2.2,4],[0.2,2,0],[0,1.9,-2.5],[0,1.85,-3.2]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.8,"damageScale":0.5,"animRateScale":1},"encounterIndex":1,"isTutorial":false,"isBoss":false,"fixedFoeIdBL1":"foe_09","fixedFoeId":null,"foePool":["foe_09","foe_01","foe_06"],"baseLevelBL1":1,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_01","position":[-1.65,0.3,-3.8],"baseProb":0.85,"panHint":"Weeded rib timber at the west tideline"},{"id":"anchor_02","position":[1.65,0.32,-4.5],"baseProb":0.8,"panHint":"East wreck-rib ledge above the surf"}],"vantagePoints":[{"id":"vp_01_west_parapet","label":"West Tideline","panHint":"West tideline overlooking the surf through the ribs of the Patient Wren","worldAnchor":[-1.75,0.88,-1.95],"heroPos":[-1.75,0,-1.95],"cameraEye":[-1.35,1.76,-0.75],"cameraLookAt":[-5.8,0.95,-5.8]},{"id":"vp_01_east_cairn","label":"Wreck-Rib Ledge","panHint":"East hull rib framing Garrow Stack & the stern-built gate above","worldAnchor":[1.75,0.88,-2.15],"heroPos":[1.75,0,-2.15],"cameraEye":[2.25,1.72,-0.62],"cameraLookAt":[-0.8,3.85,-13.6]}],"outgoingLinks":[{"id":"link_01_to_02","targetNodeId":"NODE_02","label":"Advance to the Chain Gate","forkId":null,"worldAnchor":[0,1.45,-7.5],"condition":"auto_after_victory"}]},
NODE_02:{"id":"NODE_02","name":"The Causeway and Chain Gate","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_02_drawbridge_tree.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"drawbridge_gatehouse_courtyard_edge","widthM":14,"lengthM":24,"features":["heavy_chain_drawbridge","portcullis_gatehouse","gnarled_hanging_tree","suspended_iron_cages","stone_well"]},"entrySpline":{"durationSec":5,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,13.5],[0,1.72,8.8],[0,1.72,4.6],[0,1.72,2]],"lookAtPoints":[[0,2.8,-4],[1.2,2.5,-3.5],[0.2,1.9,-3],[0,1.85,-2.5]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":75,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.85,"damageScale":0.7,"animRateScale":0.9},"encounterIndex":2,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_01","foe_14","foe_19","foe_16"],"baseLevelBL1":2,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":{"id":"chest_01","chestNumber":1,"type":"free_wooden","position":[-2.6,0.235,-4.8],"panHint":"Left causeway stones before the stern-gate arch","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[{"id":"anchor_03","position":[1.75,0.28,-6.2],"baseProb":0.82,"panHint":"Weeded capstan head before the Gibbet Mast"},{"id":"anchor_04","position":[-1.55,0.28,-6.1],"baseProb":0.82,"panHint":"West gate salvage crate"},{"id":"anchor_05","position":[1.35,0.28,-3.8],"baseProb":0.85,"panHint":"East causeway mooring bollard"}],"vantagePoints":[{"id":"vp_02_gatehouse_arch","label":"Stern-Gate Alcove","panHint":"West gate alcove framing the Gibbet Mast & its iron lantern cages","worldAnchor":[-1.9,0.88,-1.85],"heroPos":[-1.9,0,-1.85],"cameraEye":[-2.35,1.72,-0.45],"cameraLookAt":[4.45,3.85,-6.45]},{"id":"vp_02_hanging_tree","label":"Tide Well Overlook","panHint":"East causeway overlook beside the Tide Well & the foot of the Gibbet Mast","worldAnchor":[1.85,0.88,-1.95],"heroPos":[1.85,0,-1.95],"cameraEye":[1.25,1.76,-0.65],"cameraLookAt":[3.05,1.45,-4.55]}],"outgoingLinks":[{"id":"link_02_to_03A","targetNodeId":"NODE_03A","label":"Enter the Stern Gate","forkId":"FORK_A","worldAnchor":[0,1.6,-8.0],"condition":"always"},{"id":"link_02_to_12","targetNodeId":"NODE_12","label":"Drop Down the Tide Well","forkId":"FORK_A","worldAnchor":[3.05,1.05,-4.55],"condition":"ebb_gte_2"}]},
NODE_03A:{"id":"NODE_03A","name":"Stern Gate Passage","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_03a_courtyard_arch.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"vaulted_arcade_threshold","widthM":12,"lengthM":16,"features":["shaded_gate_tunnel","romanesque_side_archway","courtyard_vista_framing"]},"entrySpline":{"durationSec":3.6,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,9.5],[0,1.72,5.5],[0,1.72,2.5]],"lookAtPoints":[[0,1.9,-4],[0.5,1.85,-5],[0,1.85,-6.5]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":65,"idlePitchDownDeg":-18,"idlePitchUpDeg":26,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":null,"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_06","position":[2.15,0.3,-5.2],"baseProb":0.85,"panHint":"Side-arch hull-rib plinth"}],"vantagePoints":[{"id":"vp_03a_west_arcade","label":"West Hull Vault","panHint":"Shaded west hull vault framing the open Stern Gate & the Garrowlight above","worldAnchor":[-1.85,0.88,-2.2],"heroPos":[-1.85,0,-2.2],"cameraEye":[-2.35,1.72,-0.65],"cameraLookAt":[0.0,2.55,-9.4]},{"id":"vp_03a_loggia_peek","label":"Side Archway Threshold","panHint":"East threshold peering through the open quarter-gallery archway","worldAnchor":[1.65,0.88,-2.3],"heroPos":[1.65,0,-2.3],"cameraEye":[1.15,1.72,-1.05],"cameraLookAt":[4.8,2.15,-5.6]}],"outgoingLinks":[{"id":"link_03A_to_03B","targetNodeId":"NODE_03B","label":"Explore the Quarter Gallery","forkId":"COURTYARD_DETOUR","worldAnchor":[2.85,1.55,-5.5],"condition":"balcony1_not_visited_this_run"},{"id":"link_03A_to_04","targetNodeId":"NODE_04","label":"Challenge the Yard Wrecker","forkId":"COURTYARD_DETOUR","worldAnchor":[0,1.55,-7.2],"condition":"always"}]},
NODE_03B:{"id":"NODE_03B","name":"Quarter Gallery","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_03b_balcony_1.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_06","arenaGeometryRecipe":{"archetype":"cliffside_stone_loggia","widthM":8,"lengthM":12,"features":["crumbling_balustrade","ivy_columns","river_gorge_drop_vista"]},"entrySpline":{"durationSec":3.8,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[-3.5,1.72,6.5],[-1.2,1.72,4],[0,1.72,1.9]],"lookAtPoints":[[0,1.9,-1.5],[0,1.85,-2.5],[0,1.8,-3]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":1,"damageScale":1,"animRateScale":1},"encounterIndex":3,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_02","foe_03","foe_01"],"baseLevelBL1":3,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":{"id":"chest_02","chestNumber":2,"type":"guarded_ornate","position":[-2.2,0.054,-5.4],"panHint":"Left gallery boards behind the Quarter Gallery chest guard","autoOpenOnVictory":true},"tide_door":null,"pickupAnchors":[{"id":"anchor_07","position":[2.2,0.3,-5.3],"baseProb":0.85,"panHint":"Sea-facing gallery rail plinth"},{"id":"anchor_08","position":[1.45,0.28,-3.7],"baseProb":0.8,"panHint":"Inner mast-stub pedestal"}],"vantagePoints":[{"id":"vp_03b_gorge_balustrade","label":"Stern Gallery Rail","panHint":"Open stern gallery overlooking the reef & the lantern far above","worldAnchor":[1.75,0.88,-1.9],"heroPos":[1.75,0,-1.9],"cameraEye":[1.25,1.72,-0.65],"cameraLookAt":[4.8,2.85,-8.2]},{"id":"vp_03b_ivy_loggia","label":"Kelp-Hung Gallery","panHint":"Gallery view of the kelp-hung hulls & the open return door","worldAnchor":[-1.65,0.88,-2.0],"heroPos":[-1.65,0,-2.0],"cameraEye":[1.45,1.72,-0.95],"cameraLookAt":[-4.2,2.95,-5.4]}],"outgoingLinks":[{"id":"link_03B_to_04","targetNodeId":"NODE_04","label":"Return to Figurehead Yard","forkId":null,"worldAnchor":[-2.15,1.55,-5.4],"condition":"auto_after_victory"}]},
NODE_04:{"id":"NODE_04","name":"Figurehead Yard","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_04_statue_courtyard.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"cloister_statue_square","widthM":18,"lengthM":20,"features":["sovereign_colossus_statue","weathered_colonnades","cracked_flagstones","overgrown_shrubs"]},"entrySpline":{"durationSec":4,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,9],[0,1.72,5.2],[0,1.72,2]],"lookAtPoints":[[0,3.2,-3.5],[0,2.2,-3],[0,1.85,-2.4]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":75,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":1,"damageScale":1,"animRateScale":1,"excludeFoeIds":["foe_22"]},"encounterIndex":4,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_10","foe_11","foe_05","foe_22"],"baseLevelBL1":3,"playerCombatPos":[0,0,0.98],"foeSpawnPos":[0,0,-1.37]},"chest":{"id":"chest_03","chestNumber":3,"type":"free_wooden","position":[2.3,0.038,-4.8],"panHint":"Right yard boards beside the tallest figurehead","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[{"id":"anchor_09","position":[-2.25,0.3,-5.2],"baseProb":0.85,"panHint":"West yard pedestal beside a figurehead"},{"id":"anchor_10","position":[1.55,0.3,-6.1],"baseProb":0.8,"panHint":"East figurehead offering plinth"},{"id":"anchor_11","position":[-1.4,0.28,-3.8],"baseProb":0.82,"panHint":"Foreground yard ballast block"}],"vantagePoints":[{"id":"vp_04_statue_plinth","label":"Great Figurehead Plinth","panHint":"West yard plinth framing the great figurehead & the bolted faces above","worldAnchor":[-2.05,0.88,-2.05],"heroPos":[-2.05,0,-2.05],"cameraEye":[-2.55,1.72,-0.55],"cameraLookAt":[1.55,3.15,-7.8]},{"id":"vp_04_cloister_colonnade","label":"Yard Colonnade","panHint":"East yard colonnade overlooking the open Ropewalk arch","worldAnchor":[2.05,0.88,-2.15],"heroPos":[2.05,0,-2.15],"cameraEye":[2.55,1.72,-0.6],"cameraLookAt":[-2.1,2.65,-8.8]}],"outgoingLinks":[{"id":"link_04_to_05","targetNodeId":"NODE_05","label":"Cross The Ropewalk","forkId":null,"worldAnchor":[-1.85,1.55,-8.5],"condition":"always"}]},
NODE_05:{"id":"NODE_05","name":"The Ropewalk","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_05_long_bridge.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_06","arenaGeometryRecipe":{"archetype":"abyss_viaduct_span","widthM":7.2,"lengthM":32,"features":["flying_buttresses","gargoyle_plinths","whipping_banners","chasm_waterfalls"]},"entrySpline":{"durationSec":5.4,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,16],[0,1.72,10.5],[0,1.72,5.5],[0,1.72,2]],"lookAtPoints":[[0,2.6,2],[-0.8,2.2,-1],[0,1.95,-2.2],[0,1.85,-2.5]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":1,"damageScale":0.9,"animRateScale":1},"encounterIndex":5,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_20","foe_15","foe_11","foe_13"],"baseLevelBL1":4,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_12","position":[-1.65,0.3,-4.2],"baseProb":0.82,"panHint":"West ropewalk bobbin plinth"},{"id":"anchor_13","position":[1.45,0.3,-6.2],"baseProb":0.85,"panHint":"Far east ropewalk rail ledge"},{"id":"anchor_14","position":[1.7,0.3,-4.3],"baseProb":0.8,"panHint":"Mid-east ropewalk cable drum"}],"vantagePoints":[{"id":"vp_05_gargoyle_buttress","label":"Cable Buttress","panHint":"West ropewalk buttress framing the spinning frames & the basalt stair turret","worldAnchor":[-1.8,0.88,-2.1],"heroPos":[-1.8,0,-2.1],"cameraEye":[-1.45,1.72,-0.6],"cameraLookAt":[-3.72,2.35,-10.0]},{"id":"vp_05_banner_parapet","label":"Ropewalk Rail","panHint":"East ropewalk rail facing the Auction Floor doors & the drop between the columns","worldAnchor":[1.8,0.88,-2.25],"heroPos":[1.8,0,-2.25],"cameraEye":[2.15,1.72,-0.7],"cameraLookAt":[1.85,2.75,-11.4]}],"outgoingLinks":[{"id":"link_05_to_06","targetNodeId":"NODE_06","label":"Enter the Auction Floor","forkId":"FORK_B","worldAnchor":[1.65,1.75,-8.6],"condition":"always"},{"id":"link_05_to_07","targetNodeId":"NODE_07","label":"Ascend Side Stairway","forkId":"FORK_B","worldAnchor":[-2.65,1.85,-7.4],"condition":"always"}]},
NODE_06:{"id":"NODE_06","name":"The Auction Floor","zone":"ZONE_B_GREAT_HALL","modelPath":"assets/models/arenas/node_06_lower_hall.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"rib_vaulted_great_hall","widthM":16,"lengthM":22,"heightM":14,"features":["bronze_studded_doors","rib_vault_pillars","teal_light_shafts","shattered_braziers"]},"entrySpline":{"durationSec":4.4,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,11],[0,1.72,6.5],[0,1.72,2.4]],"lookAtPoints":[[0,2.8,-2],[0,2.4,-2.5],[0,2.2,-2.8]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":75,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.8,"damageScale":0.7,"animRateScale":1},"encounterIndex":6,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_22","foe_24","foe_26"],"baseLevelBL1":5,"playerCombatPos":[0,0,1.1],"foeSpawnPos":[0,0,-1.65]},"chest":{"id":"chest_04","chestNumber":4,"type":"free_wooden","position":[-2.6,0.047,-5.8],"panHint":"Left hull-rib hall boards beyond the hall Hulk","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[{"id":"anchor_15","position":[2.55,0.3,-5.9],"baseProb":0.85,"panHint":"East hull-nave lot pedestal"},{"id":"anchor_16","position":[-1.35,0.3,-6.2],"baseProb":0.82,"panHint":"Lamp-lit west mast plinth"}],"vantagePoints":[{"id":"vp_06_west_brazier","label":"West Hull-Rib Aisle","panHint":"Lamp-lit west aisle framing the open Bidders Stair & the chalked lots","worldAnchor":[-2.1,0.88,-2.2],"heroPos":[-2.1,0,-2.2],"cameraEye":[-1.75,1.72,-0.75],"cameraLookAt":[-4.4,2.65,-7.6]},{"id":"vp_06_east_nave","label":"Bidders Gallery","panHint":"East bidders gallery facing the open copper-studded hoist door","worldAnchor":[2.1,0.88,-2.35],"heroPos":[2.1,0,-2.35],"cameraEye":[2.55,1.72,-0.78],"cameraLookAt":[1.45,2.65,-10.4]}],"outgoingLinks":[{"id":"link_06_to_07","targetNodeId":"NODE_07","label":"Climb the Bidders Stair","forkId":"FORK_C","worldAnchor":[-3.85,2.05,-7.5],"condition":"always"},{"id":"link_06_to_09","targetNodeId":"NODE_09","label":"Hoist Door (Shortcut to the Oil Hoist)","forkId":"FORK_C","worldAnchor":[1.65,1.65,-8.8],"condition":"always"}]},
NODE_07:{"id":"NODE_07","name":"Bidders' Stair","zone":"ZONE_B_GREAT_HALL","modelPath":"assets/models/arenas/node_07_central_stairway.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"ascending_gothic_stair_gallery","widthM":8.5,"lengthM":20,"features":["spiraling_stone_steps","open_lancet_cloud_cutouts","warm_rim_shafts"]},"entrySpline":{"durationSec":4.6,"bobFreqHz":1.9,"bobAmpY":0.028,"controlPoints":[[-1.5,0.2,10],[-0.6,1,6.2],[0,1.72,2]],"lookAtPoints":[[0.4,2.6,1],[0.2,2.2,-1.5],[0,1.9,-2.3]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":60,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.9,"damageScale":0.85,"animRateScale":1},"encounterIndex":7,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_09","foe_04","foe_15"],"baseLevelBL1":6,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_17","position":[1.85,0.36,-5.2],"baseProb":0.85,"panHint":"East stair newel pedestal"},{"id":"anchor_18","position":[-1.85,0.36,-5.2],"baseProb":0.82,"panHint":"West stair newel pedestal"}],"vantagePoints":[{"id":"vp_07_lancet_window","label":"Stern-Light Gallery","panHint":"Open west row of stern lights overlooking the storm-lit sea horizon","worldAnchor":[-1.75,0.88,-2.0],"heroPos":[-1.75,0,-2.0],"cameraEye":[-1.1,1.72,-0.65],"cameraLookAt":[-5.8,2.65,-5.2]},{"id":"vp_07_stair_newel","label":"Bidders Stair Newel","panHint":"Carved newel framing the rising steps & a glazed stern window","worldAnchor":[1.75,0.88,-2.15],"heroPos":[1.75,0,-2.15],"cameraEye":[2.2,1.72,-0.6],"cameraLookAt":[0.0,3.65,-11.4]}],"outgoingLinks":[{"id":"link_07_to_08","targetNodeId":"NODE_08","label":"Step onto the Gallery of Bells","forkId":null,"worldAnchor":[0.0,2.35,-8.2],"condition":"always"}]},
NODE_08:{"id":"NODE_08","name":"The Gallery of Bells","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/node_08_balcony_2.glb","musicExplorationTrack":"track_05","musicCombatTrack":"track_06","arenaGeometryRecipe":{"archetype":"high_tower_battlement_terrace","widthM":11,"lengthM":14,"features":["semicircular_parapet","cloud_sea_horizon","iron_braziers","ornate_upper_keep_portal"]},"entrySpline":{"durationSec":3.9,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[-2.8,1.72,7.5],[-0.9,1.72,4.4],[0,1.72,2]],"lookAtPoints":[[0.5,2.1,-1.5],[0.2,1.95,-2.2],[0,1.85,-2.4]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":60,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.85,"damageScale":0.75,"animRateScale":1},"encounterIndex":8,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_12","foe_10","foe_04","foe_23","foe_16"],"baseLevelBL1":7,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":{"id":"chest_05","chestNumber":5,"type":"guarded_ornate","position":[-2.3,0.02,-5],"panHint":"Left bell-gallery boards guarded by the gallery wrecker","autoOpenOnVictory":true},"tide_door":null,"pickupAnchors":[{"id":"anchor_19","position":[2.25,0.3,-5.0],"baseProb":0.85,"panHint":"East bell-gallery plinth"},{"id":"anchor_20","position":[-1.3,0.3,-5.9],"baseProb":0.82,"panHint":"Oil Stair door side pedestal"}],"vantagePoints":[{"id":"vp_08_cloud_parapet","label":"Sea-Fog Rail","panHint":"High gallery rail overlooking the hung bells & the fog bank below","worldAnchor":[1.9,0.88,-1.95],"heroPos":[1.9,0,-1.95],"cameraEye":[1.45,1.74,-0.65],"cameraLookAt":[4.8,2.35,-6.8]},{"id":"vp_08_keep_brazier","label":"Wren Bell Bracket","panHint":"West bell bracket facing the open Oil Stair door","worldAnchor":[-1.9,0.88,-2.05],"heroPos":[-1.9,0,-2.05],"cameraEye":[-2.35,1.72,-0.5],"cameraLookAt":[0.0,2.75,-8.2]}],"outgoingLinks":[{"id":"link_08_to_09","targetNodeId":"NODE_09","label":"Enter the Oil Stair & Hoist","forkId":null,"worldAnchor":[0.0,1.75,-7.2],"condition":"always"}]},
NODE_09:{"id":"NODE_09","name":"The Oil Stair and Hoist","zone":"ZONE_B_GREAT_HALL","modelPath":"assets/models/arenas/node_09_atrium_elevator.glb","musicExplorationTrack":"track_09","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"cylindrical_tower_lift_shaft","radiusM":10.5,"heightM":28,"features":["octagonal_chain_elevator","counterweight_gears","downward_dungeon_stair_mouth"]},"entrySpline":{"durationSec":4.5,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,7.6],[0,1.72,5],[0,1.72,2.4]],"lookAtPoints":[[0,2.8,-2],[0,2.4,-2.5],[0,2.2,-2.8]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":65,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.65,"damageScale":0.55,"animRateScale":1},"encounterIndex":9,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_26","foe_27","foe_24","foe_22"],"baseLevelBL1":8,"playerCombatPos":[0,0,1.1],"foeSpawnPos":[0,0,-1.65]},"chest":{"id":"chest_06","chestNumber":6,"type":"guarded_ornate","position":[2.7,0.02,-6],"panHint":"Right stair landing beyond the hoist shaft","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[{"id":"anchor_21","position":[-2.55,0.3,-5.4],"baseProb":0.85,"panHint":"West counterweight gear plinth"},{"id":"anchor_22","position":[1.45,0.3,-6.2],"baseProb":0.82,"panHint":"Rear stair landing pedestal"}],"vantagePoints":[{"id":"vp_09_counterweight_ring","label":"Counterweight Chain Ring","panHint":"West walkway framing the counterweight gears & the open Weeded Stair","worldAnchor":[-2.1,0.88,-2.25],"heroPos":[-2.1,0,-2.25],"cameraEye":[-1.85,1.72,-0.68],"cameraLookAt":[-4.05,4.85,-3.7]},{"id":"vp_09_lift_chain_rim","label":"Hoist Shaft Rim","panHint":"East hoist rim framing the chain-hung oil hoist & overhead gantry gears","worldAnchor":[2.1,0.88,-2.35],"heroPos":[2.1,0,-2.35],"cameraEye":[2.55,1.72,-0.78],"cameraLookAt":[0,3.45,-3.8]}],"outgoingLinks":[{"id":"link_09_to_10","targetNodeId":"NODE_10","label":"Ride the Hoist to the Watch Room","forkId":"FORK_D","worldAnchor":[0,1.15,-3.2],"condition":"always"},{"id":"link_09_to_14A","targetNodeId":"NODE_14A","label":"Descend the Weeded Stair to the Throat","forkId":"FORK_D","worldAnchor":[-3.35,1.35,-6.2],"condition":"always"}]},
NODE_10:{"id":"NODE_10","name":"The Watch Room","zone":"ZONE_C_THRONE_PEAK","modelPath":"assets/models/arenas/node_10_throne_antechamber.glb","musicExplorationTrack":"track_09","musicCombatTrack":"track_10","arenaGeometryRecipe":{"archetype":"royal_marble_processional_gallery","widthM":12,"lengthM":24,"features":["white_marble_floor","monolithic_knight_statues","crimson_gold_keeper_banners","grand_dais_steps"]},"entrySpline":{"durationSec":5.2,"bobFreqHz":1.9,"bobAmpY":0.022,"controlPoints":[[0,-2.5,13],[0,1.72,11.5],[0,1.72,6.2],[0,1.72,2]],"lookAtPoints":[[0,2.5,0],[0,2.3,-2],[0,2.1,-2.5],[0,2,-2.5]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.5,"damageScale":0.5,"animRateScale":1},"encounterIndex":10,"isTutorial":false,"isBoss":true,"fixedFoeId":"foe_17","foePool":["foe_17"],"baseLevelBL1":12,"playerCombatPos":[0,0,0.98],"foeSpawnPos":[0,0,-1.37]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_23","position":[-2.05,0.3,-6.3],"baseProb":0.82,"panHint":"West watch-room lamp pedestal"},{"id":"anchor_24","position":[1.85,0.3,-6.3],"baseProb":0.85,"panHint":"East oilskin-rack pedestal"}],"vantagePoints":[{"id":"vp_10_west_knight_statue","label":"West Spare Lens","panHint":"Whitewashed aisle framing the spare lenses on their stands & hung oilskins","worldAnchor":[-2.05,0.88,-2.15],"heroPos":[-2.05,0,-2.15],"cameraEye":[-1.75,1.72,-0.6],"cameraLookAt":[-3.85,2.65,-5.2]},{"id":"vp_10_east_banner_aisle","label":"Log-Book Aisle","panHint":"Shelved log-books facing the lamp stair & the open lantern-room door","worldAnchor":[2.05,0.88,-2.25],"heroPos":[2.05,0,-2.25],"cameraEye":[2.55,1.72,-0.7],"cameraLookAt":[0.0,2.95,-11.0]}],"outgoingLinks":[{"id":"link_10_to_11","targetNodeId":"NODE_11","label":"Climb to the Lantern","forkId":null,"worldAnchor":[0.0,2.2,-9.0],"condition":"auto_after_victory"}]},
NODE_11:{"id":"NODE_11","name":"The Lantern","zone":"ZONE_C_THRONE_PEAK","modelPath":"assets/models/arenas/node_11_throne_room.glb","musicExplorationTrack":"track_09","musicCombatTrack":"track_11","arenaGeometryRecipe":{"archetype":"circular_sanctuary_dais","radiusM":14,"heightM":22,"features":["shattered_gothic_ribs","rose_window_ruins","monolithic_throne","throne_hologram_console","global_garrow_beacons_hologram"]},"entrySpline":{"durationSec":4.8,"bobFreqHz":1.9,"bobAmpY":0.02,"controlPoints":[[0,1.72,11.2],[0,1.72,7.8],[0,1.72,4.5],[0,1.72,1.9]],"lookAtPoints":[[0,2.8,-8.5],[0,2.5,-7],[0,2.1,-4],[0,1.95,-2.3]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":11,"isTutorial":false,"isBoss":true,"fixedFoeId":"foe_07","foePool":["foe_07"],"baseLevelBL1":50,"midFightChoiceThresholdHP":0.33,"diegeticChoices":{"joinKeeper":{"id":"CHOICE_TEND_LIGHT","worldAnchor":[0,1.55,-2.8],"label":"Tend the Light"},"reclaimSword":{"id":"CHOICE_BREAK_LENS","worldAnchor":[0.65,0.12,0.45],"label":"Break the Lens"}},"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_25","position":[2.25,0.3,-5.0],"baseProb":0.85,"panHint":"East lens-gallery rail plinth"}],"vantagePoints":[{"id":"vp_11_sanctuary_west","label":"Storm Pane Rim","panHint":"Cracked west storm pane framing the great lamp & the turning lens","worldAnchor":[-2.15,0.88,-2.05],"heroPos":[-2.15,0,-2.05],"cameraEye":[-2.65,1.72,-0.5],"cameraLookAt":[0.0,3.45,-9.0]},{"id":"vp_11_sanctuary_east","label":"Lamp Steps Overlook","panHint":"East lamp steps framing the brass lens gearing & the open gallery","worldAnchor":[2.15,0.88,-2.15],"heroPos":[2.15,0,-2.15],"cameraEye":[2.65,1.72,-0.6],"cameraLookAt":[-4.2,2.85,-7.8]}],"outgoingLinks":[]},
NODE_12:{"id":"NODE_12","name":"The Sump","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_12_prison_well.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"subterranean_well_cellblock","widthM":11,"lengthM":18,"features":["overhead_well_shaft_light","iron_barred_cells","hanging_shackles","wet_cistern_stones"]},"entrySpline":{"durationSec":4.2,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,4.2,6.8],[0,1.72,5.6],[0,1.72,3.8],[0,1.72,2.2]],"lookAtPoints":[[0,1.5,4],[0,1.9,0],[0,2.2,-2.2],[0,2.2,-2.8]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":60,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":12,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_26","foe_23","foe_24"],"baseLevelBL1":6,"playerCombatPos":[0,0,1.1],"foeSpawnPos":[0,0,-1.65]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_26","position":[-1.95,0.28,-6.0],"baseProb":0.85,"panHint":"West barred-locker bench"},{"id":"anchor_27","position":[1.85,0.28,-6.0],"baseProb":0.85,"panHint":"East sump well-light plinth"}],"vantagePoints":[{"id":"vp_12_west_cells","label":"Barred Sump Lockers","panHint":"Iron-barred west lockers, hanging shackles & stacked ship bells","worldAnchor":[-1.85,0.88,-2.35],"heroPos":[-1.85,0,-2.35],"cameraEye":[-1.45,1.72,-1.95],"cameraLookAt":[-4.6,2.15,-5.4]},{"id":"vp_12_east_cistern","label":"Well-Shaft Sump","panHint":"Wet sump lit by the overhead Tide Well shaft & the open Bilgeway arch","worldAnchor":[1.85,0.88,-2.35],"heroPos":[1.85,0,-2.35],"cameraEye":[1.55,1.72,-1.95],"cameraLookAt":[0.0,2.85,-7.8]}],"outgoingLinks":[{"id":"link_12_to_13","targetNodeId":"NODE_13","label":"Advance into The Bilgeway","forkId":null,"worldAnchor":[0.0,1.55,-7.5],"condition":"auto_after_victory"}]},
NODE_13:{"id":"NODE_13","name":"The Bilgeway","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_13_dungeon_corridor.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_06","arenaGeometryRecipe":{"archetype":"catacomb_vault_hallway","widthM":8,"lengthM":22,"features":["skull_niches","floor_iron_grates","amber_wall_sconces","lamp_court_relief_archway"]},"entrySpline":{"durationSec":4.3,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,11],[0,1.72,6.4],[0,1.72,2]],"lookAtPoints":[[0,1.85,1],[0.4,1.85,-1.5],[0,1.85,-2.2]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":65,"idlePitchDownDeg":-18,"idlePitchUpDeg":26,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":13,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_19","foe_20"],"baseLevelBL1":8,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":{"id":"chest_07","chestNumber":7,"type":"free_wooden","position":[2.1,0.053,-5.6],"panHint":"Right bilgeway boards","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[{"id":"anchor_28","position":[-2.05,0.3,-5.5],"baseProb":0.85,"panHint":"West name-board niche ledge"},{"id":"anchor_29","position":[1.4,0.28,-4.1],"baseProb":0.82,"panHint":"East bilge grate plinth"}],"vantagePoints":[{"id":"vp_13_skull_niche","label":"Name-Board Niche","panHint":"Lamp-lit niches stacked with the name-boards of wrecks & iron wall sconces","worldAnchor":[-1.75,0.88,-2.25],"heroPos":[-1.75,0,-2.25],"cameraEye":[-1.25,1.72,-1.95],"cameraLookAt":[-3.85,1.65,-4.8]},{"id":"vp_13_lamp_court_relief","label":"Iron Grate Sconce","panHint":"Glowing bilge grates leading to the weeded bronze Tide Door","worldAnchor":[1.75,0.88,-2.25],"heroPos":[1.75,0,-2.25],"cameraEye":[1.45,1.72,-1.95],"cameraLookAt":[0.0,2.55,-9.4]}],"outgoingLinks":[{"id":"link_13_to_14A","targetNodeId":"NODE_14A","label":"Enter The Tide Door","forkId":null,"worldAnchor":[0.0,1.6,-8.0],"condition":"always"}]},
NODE_14A:{"id":"NODE_14A","name":"The Tide Door","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_14a_tide_door.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_08","arenaGeometryRecipe":{"archetype":"hybrid_stone_scifi_rotunda_hub","radiusM":12.5,"heightM":16,"features":["central_relic_blade_tide_door","cyan_floor_conduits","left_throat_vault_door","center_throat_vault_door","right_throat_vault_door","root_vault_blast_door","upward_elevator_staircase"]},"entrySpline":{"durationSec":4,"bobFreqHz":1.9,"bobAmpY":0.025,"controlPoints":[[0,1.72,8.2],[0,1.72,5.6],[0,1.72,3.2]],"lookAtPoints":[[0,1.4,-1.5],[0,1.35,-1.5],[0,1.3,-1.5]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":75,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":null,"chest":null,"tide_door":{"id":"tide_door_relic_blade","requiredItemId":"wpn_43","position":[0,0.22,-1.5],"lockedInspectionText":"A weeded bronze lock with a keyway the shape of a prism shard. Dead Reckoning would fit.","unlockCutsceneId":"SCENE_07A_TIDE_DOOR","unlocksNodes":["NODE_15","NODE_16","NODE_17"]},"pickupAnchors":[{"id":"anchor_30","position":[2.05,0.28,-3.7],"baseProb":0.88,"panHint":"East tide-channel plinth"}],"vantagePoints":[{"id":"vp_14a_west_conduit","label":"West Tide Channel","panHint":"Faintly glowing tide channels framing the Tide Door lock & the Brine Cistern hatch","worldAnchor":[-2.35,0.88,-2.45],"heroPos":[-2.35,0,-2.45],"cameraEye":[-2.05,1.72,-2.15],"cameraLookAt":[-2.65,2.05,-7.4]},{"id":"vp_14a_east_conduit","label":"East Door Ring","panHint":"Inlaid Skerrant tally rings framing the way to the Root & the Counting Vault and Windlass Pit hatches","worldAnchor":[2.35,0.88,-2.45],"heroPos":[2.35,0,-2.45],"cameraEye":[2.05,1.72,-2.15],"cameraLookAt":[2.65,2.05,-7.4]}],"outgoingLinks":[{"id":"link_14A_to_14B","targetNodeId":"NODE_14B","label":"Climb the Weeded Stair to the Oil Hoist","forkId":"DUNGEON_HUB","worldAnchor":[-4.45,1.75,-6.5],"condition":"always"},{"id":"link_14A_to_15","targetNodeId":"NODE_15","label":"Enter The Counting Vault","forkId":"DUNGEON_HUB","worldAnchor":[2.25,1.75,-7.6],"condition":"tide_door_unlocked_and_tallywife_alive"},{"id":"link_14A_to_16","targetNodeId":"NODE_16","label":"Enter The Windlass Pit","forkId":"DUNGEON_HUB","worldAnchor":[4.45,1.75,-6.5],"condition":"tide_door_unlocked_and_windlass_alive"},{"id":"link_14A_to_17","targetNodeId":"NODE_17","label":"Enter The Brine Cistern","forkId":"DUNGEON_HUB","worldAnchor":[-2.25,1.75,-7.6],"condition":"tide_door_unlocked_and_briner_alive"},{"id":"link_14A_to_18","targetNodeId":"NODE_18","label":"Enter The Root","forkId":"DUNGEON_HUB","worldAnchor":[0.0,2.15,-8.8],"condition":"all_throat_vaults_cleared"}]},
NODE_14B:{"id":"NODE_14B","name":"Weeded Stair","zone":"ZONE_B_GREAT_HALL","modelPath":"assets/models/arenas/node_14b_dungeon_stairs.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"claustrophobic_stone_stairwell","widthM":6.5,"lengthM":18,"features":["steep_worn_steps","iron_wall_torches","low_vault_arches"]},"entrySpline":{"durationSec":3.8,"bobFreqHz":1.9,"bobAmpY":0.028,"controlPoints":[[0,1.48,8.2],[0,1.62,5.0],[0,1.72,2.0]],"lookAtPoints":[[0,2.2,1],[0,2,-1.5],[0,1.9,-2.2]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":50,"idlePitchDownDeg":-18,"idlePitchUpDeg":26,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"firstEbbTuning":{"hpScale":0.8,"damageScale":0.7,"animRateScale":1},"encounterIndex":14,"isTutorial":false,"isBoss":false,"fixedFoeId":null,"foePool":["foe_23","foe_13","foe_05"],"baseLevelBL1":9,"playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":null,"tide_door":null,"pickupAnchors":[{"id":"anchor_31","position":[1.65,0.34,-5.1],"baseProb":0.85,"panHint":"Stairwell torch-landing plinth"}],"vantagePoints":[{"id":"vp_14b_torch_landing","label":"Torch-Lit Landing","panHint":"Worn stair landing framing iron cresset braziers & catenary vault chains","worldAnchor":[-1.55,0.88,-1.95],"heroPos":[-1.55,0,-1.95],"cameraEye":[-1.25,1.72,-0.4],"cameraLookAt":[-3.1,2.25,-5.4]},{"id":"vp_14b_upper_riser","label":"East Vault Arch","panHint":"East stair riser peering up worn steps into the open Oil Stair door","worldAnchor":[1.55,0.88,-2.1],"heroPos":[1.55,0,-2.1],"cameraEye":[1.95,1.72,-0.55],"cameraLookAt":[0.0,3.25,-10.8]}],"outgoingLinks":[{"id":"link_14B_to_09","targetNodeId":"NODE_09","label":"Emerge at the Oil Hoist","forkId":null,"worldAnchor":[0.0,2.35,-7.6],"condition":"auto_after_victory"}]},
NODE_15:{"id":"NODE_15","name":"The Counting Vault","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_15_counting_vault.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_08","arenaGeometryRecipe":{"archetype":"lampfire_containment_cylinder","radiusM":9,"heightM":14,"features":["cyan_lampfire_suppression_conduits","obsidian_metallic_ribs","frost_shadow_mist"]},"entrySpline":{"durationSec":3.8,"bobFreqHz":1.9,"bobAmpY":0.024,"controlPoints":[[0,1.72,6.6],[0,1.72,4.3],[0,1.72,1.9]],"lookAtPoints":[[0,2.2,-2],[0,1.95,-2.2],[0,1.85,-2.2]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":15,"isTutorial":false,"isBoss":true,"throatVaultKey":"tallywife","fixedFoeId":"foe_21","foePool":["foe_21"],"baseLevelBL1":50,"preFightCutsceneId":"SCENE_07B_TALLYWIFE","guaranteedDropItemId":"rng_17","playerCombatPos":[0,0,0.85],"foeSpawnPos":[0,0,-1.2]},"chest":{"id":"chest_08","chestNumber":8,"type":"guarded_ornate","position":[2.3,0.041,-4.8],"panHint":"Vault chest unlocked upon defeating the Tallywife","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_15_lampfire_west","label":"West Ledger Rack","panHint":"West ledger rack facing the bead frames & chalked lots of the Tallywife","worldAnchor":[-1.95,0.88,-2.35],"heroPos":[-1.95,0,-2.35],"cameraEye":[-1.65,1.72,-2.05],"cameraLookAt":[-3.3,2.55,-7.35]},{"id":"vp_15_reliquary_arc","label":"Cold Strongbox Rim","panHint":"East strongbox ring framing the counting floor & the east bead frame","worldAnchor":[1.95,0.88,-2.35],"heroPos":[1.95,0,-2.35],"cameraEye":[1.65,1.72,-2.05],"cameraLookAt":[3.3,2.55,-7.35]}],"outgoingLinks":[{"id":"link_15_to_14A","targetNodeId":"NODE_14A","label":"Return to the Tide Door","forkId":null,"worldAnchor":[0.0,1.55,-6.5],"condition":"always"}]},
NODE_16:{"id":"NODE_16","name":"The Windlass Pit","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_16_windlass_pit.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_08","arenaGeometryRecipe":{"archetype":"giant_lampfire_containment_vault","radiusM":12,"heightM":18,"features":["snapped_foe_chains","scorched_lampfire_emitters","cracked_megalith_slabs"]},"entrySpline":{"durationSec":4,"bobFreqHz":1.9,"bobAmpY":0.024,"controlPoints":[[0,1.72,7.6],[0,1.72,4.9],[0,1.72,2.3]],"lookAtPoints":[[0,3,-2.5],[0,2.5,-2.8],[0,2.05,-2.9]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":16,"isTutorial":false,"isBoss":true,"throatVaultKey":"windlass","fixedFoeId":"foe_25","foePool":["foe_25"],"baseLevelBL1":100,"preFightCutsceneId":"SCENE_07C_WINDLASS","guaranteedDropItemId":"shd_25","playerCombatPos":[0,0,1.1],"foeSpawnPos":[0,0,-1.65]},"chest":{"id":"chest_09","chestNumber":9,"type":"guarded_ornate","position":[-2.6,0.02,-6],"panHint":"Vault chest unlocked upon defeating the Windlass","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_16_foe_chains","label":"Snapped Chain Post","panHint":"West post framing the snapped yoke chains & the broken windlass drum","worldAnchor":[-2.15,0.88,-2.45],"heroPos":[-2.15,0,-2.45],"cameraEye":[-1.75,1.72,-2.1],"cameraLookAt":[-4.8,2.25,-4.4]},{"id":"vp_16_scorched_emitter","label":"Scorched Winch Brake","panHint":"East scorched brake overlooking the tide-gate floor & the return hatch","worldAnchor":[2.15,0.88,-2.45],"heroPos":[2.15,0,-2.45],"cameraEye":[1.75,1.72,-2.1],"cameraLookAt":[3.8,2.25,-8.2]}],"outgoingLinks":[{"id":"link_16_to_14A","targetNodeId":"NODE_14A","label":"Return to the Tide Door","forkId":null,"worldAnchor":[0.0,1.6,-6.8],"condition":"always"}]},
NODE_17:{"id":"NODE_17","name":"The Brine Cistern","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_17_brine_cistern.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_08","arenaGeometryRecipe":{"archetype":"golden_obsidian_lampfire_sanctum","radiusM":10.5,"heightM":16,"features":["golden_obsidian_pillars","violet_cyan_containment_arcs","imperial_soul_seal"]},"entrySpline":{"durationSec":4.1,"bobFreqHz":1.9,"bobAmpY":0.024,"controlPoints":[[0,1.72,6.6],[0,1.72,4.3],[0,1.72,2.0]],"lookAtPoints":[[0,2.4,-2.4],[0,2.2,-2.4],[0,2.1,-2.4]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":55,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":17,"isTutorial":false,"isBoss":true,"throatVaultKey":"briner","fixedFoeId":"foe_18","foePool":["foe_18"],"baseLevelBL1":150,"preFightCutsceneId":"SCENE_07D_BRINER","guaranteedDropItemId":"wpn_44","playerCombatPos":[0,0,0.98],"foeSpawnPos":[0,0,-1.37]},"chest":{"id":"chest_10","chestNumber":10,"type":"guarded_ornate","position":[2.2,0.03,-5.4],"panHint":"Vault chest unlocked upon defeating the Briner","autoOpenOnVictory":false},"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_17_obsidian_pillar","label":"Salt-Crusted Pillar","panHint":"West salt-crusted pillars & rows of sealed brine casks","worldAnchor":[-2.0,0.88,-2.35],"heroPos":[-2.0,0,-2.35],"cameraEye":[-1.65,1.72,-2.05],"cameraLookAt":[-4.8,2.85,-5.4]},{"id":"vp_17_imperial_seal","label":"Cistern Seal","panHint":"East walkway overlooking the great cistern lid & its oil lamps","worldAnchor":[2.0,0.88,-2.35],"heroPos":[2.0,0,-2.35],"cameraEye":[1.65,1.72,-2.05],"cameraLookAt":[0.0,4.65,-8.35]}],"outgoingLinks":[{"id":"link_17_to_14A","targetNodeId":"NODE_14A","label":"Return to the Tide Door","forkId":null,"worldAnchor":[0.0,1.55,-6.5],"condition":"always"}]},
NODE_18:{"id":"NODE_18","name":"The Root","zone":"ZONE_D_DUNGEON_SCIFI","modelPath":"assets/models/arenas/node_18_root.glb","musicExplorationTrack":"track_07","musicCombatTrack":"track_08","musicPhase2Track":"track_11","arenaGeometryRecipe":{"archetype":"scifi_lamp_court_cloning_bay","widthM":18,"lengthM":28,"heightM":14,"features":["white_titanium_lab_bulkheads","glowing_clone_stasis_pods","open_empty_keeper_pod","central_planetary_holo_emitter","earth_and_shattered_moon_hologram"]},"entrySpline":{"durationSec":5.2,"bobFreqHz":1.9,"bobAmpY":0.022,"controlPoints":[[0,1.72,13],[0,1.72,8.4],[0,1.72,4.8],[0,1.72,2.3]],"lookAtPoints":[[0,2.8,-3.5],[-1.5,2.5,-3.2],[0,2.6,-3],[0,2.5,-2.9]]},"panLimits":{"walkYawDeg":22,"walkPitchDeg":12,"idleYawDeg":60,"idlePitchDownDeg":-18,"idlePitchUpDeg":28,"inspectYawDeg":35,"inspectPitchDeg":15},"encounter":{"encounterIndex":18,"isTutorial":false,"isBoss":true,"fixedFoeId":"foe_28","phase2FoeId":"foe_08","zeroHealTransition":true,"preFightCutsceneId":"SCENE_08A_BELLMAN","phase2CutsceneId":"SCENE_08B_THE_ROOT","victoryCutsceneId":"SCENE_08C_DAWN_CAUSEWAY","foePool":["foe_28"],"baseLevelBL1":200,"playerCombatPos":[0,0,1.1],"foeSpawnPos":[0,0,-1.65]},"chest":null,"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_18_stasis_pods","label":"Black Water Shelf","panHint":"West rock shelf framing the pale glowing stalk rising out of black water","worldAnchor":[-2.25,0.88,-2.25],"heroPos":[-2.25,0,-2.25],"cameraEye":[-1.85,1.72,-0.6],"cameraLookAt":[-5.6,2.25,-4.8]},{"id":"vp_18_holo_emitter","label":"Bell Chamber Ledge","panHint":"East ledge framing the root-glow on the cave roof & the empty bell frame of the Bellman","worldAnchor":[2.25,0.88,-2.35],"heroPos":[2.25,0,-2.35],"cameraEye":[2.65,1.72,-0.7],"cameraLookAt":[0.4,2.45,-8.5]}],"outgoingLinks":[]},
ARENA_DRY_DOCK:{"id":"ARENA_DRY_DOCK","name":"The Dry Dock (Survivor & 1v1 Versus)","zone":"ZONE_A_EXTERIOR","modelPath":"assets/models/arenas/arena_dry_dock.glb","musicExplorationTrack":"track_02","musicCombatTrack":"track_04","arenaGeometryRecipe":{"archetype":"circular_gladiator_dry_dock","radiusM":13,"heightM":16,"features":["sand_and_flagstone_ring","tiered_stone_arches","iron_portcullis_gates","braziers"]},"entrySpline":{"durationSec":2,"bobFreqHz":1.9,"bobAmpY":0.02,"controlPoints":[[0,1.72,5],[0,1.72,3.2],[0,1.72,1.9]],"lookAtPoints":[[0,1.9,-2.2],[0,1.9,-2.2],[0,1.9,-2.2]]},"panLimits":{"walkYawDeg":15,"walkPitchDeg":10,"idleYawDeg":40,"idlePitchDownDeg":-12,"idlePitchUpDeg":20,"inspectYawDeg":30,"inspectPitchDeg":15},"encounter":{"encounterIndex":99,"isTutorial":false,"isBoss":false,"isArenaMode":true,"fixedFoeId":null,"foePool":["foe_01","foe_06","foe_09","foe_14","foe_02","foe_03","foe_04","foe_05","foe_10","foe_11","foe_12","foe_13","foe_15","foe_16","foe_19","foe_20","foe_22","foe_23","foe_24","foe_26","foe_27"],"milestoneBossPool":["foe_10","foe_26","foe_19","foe_17","foe_21","foe_25","foe_18","foe_07"],"baseLevelBL1":1,"playerCombatPos":[0,0,0.98],"foeSpawnPos":[0,0,-1.37]},"chest":null,"tide_door":null,"pickupAnchors":[],"vantagePoints":[{"id":"vp_arena_portcullis","label":"Basin Sluice Gate","panHint":"Drained ship basin framing the betting posts of the wreckers & the sluice gate","worldAnchor":[-2.1,0.88,-2.0],"heroPos":[-2.1,0,-2.0],"cameraEye":[-2.55,1.72,-0.45],"cameraLookAt":[0.0,2.85,-10.5]}],"outgoingLinks":[]}
});
export const CANONICAL_NODE_IDS = Object.freeze(Object.keys(CASTLE_NODES));
export function getNodeVantagePoints(nodeId) {
const node = CASTLE_NODES[nodeId];
if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
return Array.isArray(node.vantagePoints) ? node.vantagePoints : [];
}
export const POI_CATEGORIES = Object.freeze({
VANTAGE: 'VANTAGE',
LOOT: 'LOOT',
ROUTE: 'ROUTE',
DUEL: 'DUEL',
});
export const EXPLORATION_SWIPE_PAN_GAIN = Object.freeze({
yawDegPerPx: 0.16,
pitchDegPerPx: 0.10,
});
export function computeExplorationPanDeltaFromSwipe(
dxPx = 0,
dyPx = 0,
{ yawGain = EXPLORATION_SWIPE_PAN_GAIN.yawDegPerPx, pitchGain = EXPLORATION_SWIPE_PAN_GAIN.pitchDegPerPx } = {}
) {
const dx = Number(dxPx) || 0;
const dy = Number(dyPx) || 0;
return {
deltaYawDeg: dx * yawGain,
deltaPitchDeg: -dy * pitchGain,
};
}
export function getSkeletonKeyCount(slot) {
if (!slot || typeof slot !== 'object') return 0;
const raw =
slot.keyCount ??
slot.skeletonKeys ??
(typeof slot.keys === 'number' ? slot.keys : slot.potions?.keys) ??
0;
const n = Math.trunc(Number(raw));
return Number.isFinite(n) && n > 0 ? n : 0;
}
export function resolveEntryVantageSpec(nodeId) {
const node = CASTLE_NODES[nodeId];
if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
const end = sampleNodeCameraRail(nodeId, 1.0);
const eye = [...end.position];
const look = [...end.lookAt];
const fx = look[0] - eye[0];
const fz = look[2] - eye[2];
const fl = Math.hypot(fx, fz) || 1.0;
const nx = fx / fl;
const nz = fz / fl;
const rx = -nz;
const rz = nx;
const heroPos = [
+(eye[0] + nx * 1.65 - rx * 0.46).toFixed(3),
0.0,
+(eye[2] + nz * 1.65 - rz * 0.46).toFixed(3),
];
return Object.freeze({
id: 'entry',
label: 'Entry Threshold',
panHint: `Entry vantage of ${node.name}`,
isEntryReturn: true,
worldAnchor: Object.freeze([heroPos[0], 0.88, heroPos[2]]),
heroPos: Object.freeze(heroPos),
cameraEye: Object.freeze(eye),
cameraLookAt: Object.freeze(look),
});
}
export function getNodeVantageWaypoints(nodeId, { activeVantageId = 'entry' } = {}) {
const raw = getNodeVantagePoints(nodeId);
const list = raw
.filter((vp) => vp.id !== activeVantageId)
.map((vp) =>
Object.freeze({
id: vp.id,
label: vp.label,
panHint: vp.panHint || '',
isEntryReturn: false,
worldAnchor: Object.freeze([...vp.worldAnchor]),
heroPos: Object.freeze([...vp.heroPos]),
cameraEye: Object.freeze([...vp.cameraEye]),
cameraLookAt: Object.freeze([...vp.cameraLookAt]),
})
);
if (activeVantageId && activeVantageId !== 'entry') {
list.push(resolveEntryVantageSpec(nodeId));
}
return list;
}
export const NODE_NAV_ENVELOPES = Object.freeze({
NODE_00:{maxX:5.2,minZ:-5.4,maxZ:6.0,obs:[]},
NODE_01:{maxX:2.45,minZ:-6.8,maxZ:5.5,obs:[]},
NODE_02:{maxX:3.6,minZ:-6.8,maxZ:5.0,obs:[[3.05,-4.55,1.34],[-2.95,-3.35,0.78],[2.95,-3.35,0.78]]},
NODE_03A:{maxX:3.6,minZ:-6.5,maxZ:4.5,obs:[]},
NODE_03B:{maxX:2.75,minZ:-5.8,maxZ:4.2,obs:[]},
NODE_04:{maxX:4.4,minZ:-7.6,maxZ:4.8,obs:[[1.55,-7.8,1.42]]},
NODE_05:{maxX:2.65,minZ:-7.6,maxZ:5.5,obs:[]},
NODE_06:{maxX:4.4,minZ:-7.8,maxZ:5.0,obs:[]},
NODE_07:{maxX:2.65,minZ:-5.35,maxZ:4.5,obs:[]},
NODE_08:{maxX:3.4,minZ:-6.3,maxZ:4.2,obs:[]},
NODE_09:{maxX:4.1,minZ:-6.2,maxZ:4.8,obs:[[-4.09,-3.71,0.68],[4.09,-3.71,0.68],[-4.09,1.31,0.68],[4.09,1.31,0.68]]},
NODE_10:{maxX:3.8,minZ:-7.2,maxZ:5.0,obs:[]},
NODE_11:{maxX:5.2,minZ:-5.6,maxZ:5.5,obs:[]},
NODE_12:{maxX:3.5,minZ:-6.6,maxZ:4.8,obs:[]},
NODE_13:{maxX:2.75,minZ:-6.8,maxZ:4.8,obs:[]},
NODE_14A:{maxX:4.6,minZ:-6.9,maxZ:5.2,obs:[[0,-1.5,1.72]]},
NODE_14B:{maxX:2.35,minZ:-5.35,maxZ:4.5,obs:[]},
NODE_15:{maxX:3.9,minZ:-5.8,maxZ:4.5,obs:[]},
NODE_16:{maxX:4.4,minZ:-6.2,maxZ:4.8,obs:[]},
NODE_17:{maxX:4.0,minZ:-5.8,maxZ:4.5,obs:[]},
NODE_18:{maxX:3.8,minZ:-6.8,maxZ:5.2,obs:[]},
ARENA_DRY_DOCK:{maxX:4.8,minZ:-5.8,maxZ:4.5,obs:[]}
});
function _pushOutOfObs(px, pz, obsList, maxX, minZ, maxZ, skipTarget = null) {
let x = Math.max(-maxX, Math.min(maxX, px));
let z = Math.max(minZ, Math.min(maxZ, pz));
for (const [ox, oz, rad] of obsList) {
if (skipTarget && Math.hypot(skipTarget[0] - ox, skipTarget[2] - oz) < 0.35) {
const dT = Math.hypot(x - ox, z - oz) || 1e-3;
if (dT < 1.52) {
x = ox + ((x - ox) / dT) * 1.52;
z = oz + ((z - oz) / dT) * 1.52;
}
continue;
}
const dx = x - ox;
const dz = z - oz;
const d = Math.hypot(dx, dz);
if (d < rad) {
const inv = d > 1e-3 ? 1 / d : 1;
x = ox + (d > 1e-3 ? dx * inv : 1) * rad;
z = oz + (d > 1e-3 ? dz * inv : 0) * rad;
}
}
return [Math.max(-maxX, Math.min(maxX, x)), Math.max(minZ, Math.min(maxZ, z))];
}
function _deflectMidpointsAroundObs(p0, p1, p2, pEnd, obsList, maxX, minZ, maxZ) {
let m1 = [...p1];
let m2 = [...p2];
for (const [ox, oz, rad] of obsList) {
const abx = pEnd[0] - p0[0];
const abz = pEnd[2] - p0[2];
const ab2 = abx * abx + abz * abz;
if (ab2 < 1e-4) continue;
const tProj = Math.max(0, Math.min(1, ((ox - p0[0]) * abx + (oz - p0[2]) * abz) / ab2));
const cx = p0[0] + abx * tProj;
const cz = p0[2] + abz * tProj;
const dist = Math.hypot(cx - ox, cz - oz);
if (dist < rad + 0.12) {
const avgX = 0.5 * (p0[0] + pEnd[0]);
let side = avgX >= ox ? 1 : -1;
if (Math.abs(ox + side * (rad + 0.45)) > maxX) side = -side;
const detourX = Math.max(-maxX, Math.min(maxX, ox + side * (rad + 0.48)));
m1[0] = m1[0] * 0.25 + detourX * 0.75;
m2[0] = m2[0] * 0.25 + detourX * 0.75;
m1[2] = Math.max(minZ, Math.min(maxZ, p0[2] + abz * 0.34));
m2[2] = Math.max(minZ, Math.min(maxZ, p0[2] + abz * 0.68));
}
}
m1[0] = Math.max(-maxX, Math.min(maxX, m1[0]));
m2[0] = Math.max(-maxX, Math.min(maxX, m2[0]));
m1[2] = Math.max(minZ, Math.min(maxZ, m1[2]));
m2[2] = Math.max(minZ, Math.min(maxZ, m2[2]));
return [m1, m2];
}
export function buildGuidedPoiWalkPlan({
nodeId = null,
startHeroPos = [0, 0, 0.8],
startEye = [0, 1.72, 2.2],
startLookAt = [0, 1.85, -2.5],
poiCategory = POI_CATEGORIES.VANTAGE,
targetPos = [0, 0, -2.0],
targetEye = null,
targetLookAt = null,
standoffPos = null,
walkSpeedMps = 3.25,
} = {}) {
const env = (nodeId && NODE_NAV_ENVELOPES[nodeId]) || { maxX: 4.5, minZ: -7.2, maxZ: 5.5, obs: [] };
const s0 = [Number(startHeroPos[0]) || 0, Number(startHeroPos[1]) || 0, Number(startHeroPos[2]) || 0];
const e0 = [Number(startEye[0]) || 0, Number(startEye[1]) || 1.72, Number(startEye[2]) || 2.2];
const l0 = [Number(startLookAt[0]) || 0, Number(startLookAt[1]) || 1.65, Number(startLookAt[2]) || -2.4];
const tp = [Number(targetPos[0]) || 0, Number(targetPos[1]) || 0, Number(targetPos[2]) || -2.0];
let sEnd;
let faceEnd;
if (poiCategory === POI_CATEGORIES.VANTAGE) {
sEnd = [tp[0], 0.0, tp[2]];
faceEnd = targetLookAt ? [targetLookAt[0], 0.0, targetLookAt[2]] : [0, 0, tp[2] - 3.2];
} else if (poiCategory === POI_CATEGORIES.DUEL && Array.isArray(standoffPos)) {
sEnd = [standoffPos[0], standoffPos[1] ?? 0.0, standoffPos[2]];
faceEnd = [tp[0], 0.0, tp[2]];
} else {
const rawDx = tp[0] - s0[0];
const rawDz = tp[2] - s0[2];
const rawDist = Math.hypot(rawDx, rawDz);
const ux = rawDist > 1e-3 ? rawDx / rawDist : 0.0;
const uz = rawDist > 1e-3 ? rawDz / rawDist : -1.0;
const stopBackM = poiCategory === POI_CATEGORIES.ROUTE ? 1.15 : 0.88;
const clampedWalkM =
poiCategory === POI_CATEGORIES.ROUTE
? Math.max(1.55, Math.min(4.75, rawDist - stopBackM))
: Math.max(0.55, Math.min(5.25, rawDist - stopBackM));
sEnd = [s0[0] + ux * clampedWalkM, 0.0, s0[2] + uz * clampedWalkM];
faceEnd = [tp[0], 0.0, tp[2]];
}
if (poiCategory !== POI_CATEGORIES.VANTAGE && poiCategory !== POI_CATEGORIES.DUEL) {
const [cxEnd, czEnd] = _pushOutOfObs(sEnd[0], sEnd[2], env.obs, env.maxX, env.minZ, env.maxZ, tp);
sEnd = [cxEnd, 0.0, czEnd];
}
let walkDx = sEnd[0] - s0[0];
let walkDz = sEnd[2] - s0[2];
let walkDist = Math.hypot(walkDx, walkDz);
if (poiCategory === POI_CATEGORIES.DUEL && walkDist < 1.15) {
const fDx = faceEnd[0] - sEnd[0];
const fDz = faceEnd[2] - sEnd[2];
const fLen = Math.hypot(fDx, fDz) || 1.0;
s0[0] = sEnd[0] - (fDx / fLen) * 1.25;
s0[2] = sEnd[2] - (fDz / fLen) * 1.25;
walkDx = sEnd[0] - s0[0];
walkDz = sEnd[2] - s0[2];
walkDist = Math.hypot(walkDx, walkDz);
}
const fEndX = faceEnd[0] - sEnd[0];
const fEndZ = faceEnd[2] - sEnd[2];
const fEndLen = Math.hypot(fEndX, fEndZ) || 1.0;
const fnx = fEndX / fEndLen;
const fnz = fEndZ / fEndLen;
const frx = -fnz;
const frz = fnx;
const camMaxX = env.maxX + 0.38;
const rawEEnd = targetEye
? [...targetEye]
: poiCategory === POI_CATEGORIES.LOOT
? [
+(sEnd[0] * 0.62 + frx * 0.35).toFixed(3),
1.76,
+Math.max(sEnd[2] + 2.25, 0.55).toFixed(3),
]
: [
sEnd[0] - fnx * 1.65 + frx * 0.46,
1.70,
sEnd[2] - fnz * 1.65 + frz * 0.46,
];
const eEnd = targetEye
? rawEEnd
: [
+Math.max(-camMaxX, Math.min(camMaxX, rawEEnd[0])).toFixed(3),
rawEEnd[1],
+Math.max(env.minZ - 0.5, Math.min(env.maxZ + 1.8, rawEEnd[2])).toFixed(3),
];
const lEnd = targetLookAt
? [...targetLookAt]
: poiCategory === POI_CATEGORIES.LOOT
? [
+(tp[0] * 0.68).toFixed(3),
Math.max(1.05, tp[1] + 0.72),
tp[2],
]
: [
tp[0],
Math.max(1.45, tp[1] + 0.35),
tp[2],
];
const latX = walkDist > 0.2 ? -walkDz / walkDist : 1.0;
const latZ = walkDist > 0.2 ? walkDx / walkDist : 0.0;
const arcSign = sEnd[0] >= s0[0] ? 1 : -1;
const arcMag = Math.min(0.18, walkDist * 0.05) * arcSign;
let s1 = [s0[0] + walkDx * 0.34 + latX * arcMag, 0.0, s0[2] + walkDz * 0.34 + latZ * arcMag];
let s2 = [s0[0] + walkDx * 0.70 + latX * arcMag * 0.5, 0.0, s0[2] + walkDz * 0.70 + latZ * arcMag * 0.5];
[s1, s2] = _deflectMidpointsAroundObs(s0, s1, s2, sEnd, env.obs, env.maxX, env.minZ, env.maxZ);
let e1 = [e0[0] + (eEnd[0] - e0[0]) * 0.36, e0[1] + (eEnd[1] - e0[1]) * 0.36, e0[2] + (eEnd[2] - e0[2]) * 0.36];
let e2 = [e0[0] + (eEnd[0] - e0[0]) * 0.72, e0[1] + (eEnd[1] - e0[1]) * 0.72, e0[2] + (eEnd[2] - e0[2]) * 0.72];
[e1, e2] = _deflectMidpointsAroundObs(e0, e1, e2, eEnd, env.obs, camMaxX, env.minZ - 0.5, env.maxZ + 2.0);
const l1 = [l0[0] + (lEnd[0] - l0[0]) * 0.48, l0[1] + (lEnd[1] - l0[1]) * 0.45, l0[2] + (lEnd[2] - l0[2]) * 0.48];
const l2 = [l0[0] + (lEnd[0] - l0[0]) * 0.82, l0[1] + (lEnd[1] - l0[1]) * 0.80, l0[2] + (lEnd[2] - l0[2]) * 0.82];
const pathLen = Math.hypot(s1[0] - s0[0], s1[2] - s0[2]) + Math.hypot(s2[0] - s1[0], s2[2] - s1[2]) + Math.hypot(sEnd[0] - s2[0], sEnd[2] - s2[2]);
const rawDuration = pathLen / Math.max(1.2, walkSpeedMps);
const durationSec = +Math.max(0.92, Math.min(1.85, rawDuration)).toFixed(3);
return {
poiCategory,
distanceM: +pathLen.toFixed(3),
durationSec,
heroPoints: [s0, s1, s2, sEnd],
eyePoints: [e0, e1, e2, eEnd],
lookPoints: [l0, l1, l2, lEnd],
endHeroPos: sEnd,
endFaceTarget: faceEnd,
endEye: eEnd,
endLookAt: lEnd,
};
}
export const MAX_LOOT_UPPER_ROUTE = Object.freeze([
'NODE_01',
'NODE_02',
'NODE_03A',
'NODE_03B',
'NODE_04',
'NODE_05',
'NODE_06',
'NODE_07',
'NODE_08',
'NODE_09',
'NODE_10',
'NODE_11'
]);
export function createSeededRng(seed = 1) {
let state = (seed >>> 0) || 0x9e3779b9;
return function nextRandom() {
state = (state + 0x6d2b79f5) >>> 0;
let t = state;
t = Math.imul(t ^ (t >>> 15), t | 1);
t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
}
export function evaluateCatmullRom3D(points, tRaw) {
if (!Array.isArray(points) || points.length === 0) return [0, 0, 0];
if (points.length === 1 || tRaw <= 0) return [...points[0]];
if (tRaw >= 1) return [...points[points.length - 1]];
const t = Math.max(0, Math.min(1, tRaw));
const segCount = points.length - 1;
const scaled = t * segCount;
const segIdx = Math.min(segCount - 1, Math.floor(scaled));
const u = scaled - segIdx;
const u2 = u * u;
const u3 = u2 * u;
const p0 = points[Math.max(0, segIdx - 1)];
const p1 = points[segIdx];
const p2 = points[Math.min(points.length - 1, segIdx + 1)];
const p3 = points[Math.min(points.length - 1, segIdx + 2)];
const out = [0, 0, 0];
for (let axis = 0; axis < 3; axis++) {
const v0 = p0[axis];
const v1 = p1[axis];
const v2 = p2[axis];
const v3 = p3[axis];
out[axis] = 0.5 * (
(2 * v1) +
(-v0 + v2) * u +
(2 * v0 - 5 * v1 + 4 * v2 - v3) * u2 +
(-v0 + 3 * v1 - 3 * v2 + v3) * u3
);
}
return out;
}
export function sampleNodeCameraRail(nodeId, tNormalized, elapsedSec = null) {
const node = CASTLE_NODES[nodeId];
if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
const spline = node.entrySpline;
const clampedT = Math.max(0, Math.min(1, tNormalized));
const pos = evaluateCatmullRom3D(spline.controlPoints, clampedT);
const lookAt = evaluateCatmullRom3D(spline.lookAtPoints, clampedT);
const time = elapsedSec !== null ? elapsedSec : clampedT * spline.durationSec;
const envelope = (clampedT <= 0 || clampedT >= 1) ? 0 : Math.sin(Math.PI * clampedT);
const bobY = spline.bobAmpY * Math.sin(2 * Math.PI * spline.bobFreqHz * time) * envelope;
const bobX = 0.012 * Math.cos(Math.PI * spline.bobFreqHz * time) * envelope;
return {
position: [pos[0] + bobX, pos[1] + bobY, pos[2]],
lookAt,
fovDeg: 52
};
}
export function clampNodeLookPan(nodeId, mode, yawDeg, pitchDeg) {
const node = CASTLE_NODES[nodeId];
if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
const lim = node.panLimits;
if (mode === 'walk') {
return {
yawDeg: Math.max(-lim.walkYawDeg, Math.min(lim.walkYawDeg, yawDeg)),
pitchDeg: Math.max(-lim.walkPitchDeg, Math.min(lim.walkPitchDeg, pitchDeg))
};
}
if (mode === 'inspect') {
return {
yawDeg: Math.max(-lim.inspectYawDeg, Math.min(lim.inspectYawDeg, yawDeg)),
pitchDeg: Math.max(-lim.inspectPitchDeg, Math.min(lim.inspectPitchDeg, pitchDeg))
};
}
return {
yawDeg: Math.max(-lim.idleYawDeg, Math.min(lim.idleYawDeg, yawDeg)),
pitchDeg: Math.max(lim.idlePitchDownDeg, Math.min(lim.idlePitchUpDeg, pitchDeg))
};
}
export function getAvailableOutgoingLinks(nodeId, runState = {}) {
const node = CASTLE_NODES[nodeId];
if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
const ebb = runState.ebb ?? 1;
const visitedNodes = new Set(runState.visitedNodes ?? []);
const tideDoorOpen = Boolean(runState.tideDoorOpen);
const throatVaults = runState.throatBossesCleared ?? { tallywife: false, windlass: false, briner: false };
return node.outgoingLinks.filter((link) => {
switch (link.condition) {
case 'always':
case 'auto_after_victory':
case 'prologue_completed':
return true;
case 'ebb_gte_2':
return ebb >= 2 || ebb < 0 || (runState.ngPlusCycle ?? 0) >= 1;
case 'balcony1_not_visited_this_run':
return !visitedNodes.has('NODE_03B');
case 'tide_door_unlocked_and_tallywife_alive':
return tideDoorOpen && !throatVaults.tallywife;
case 'tide_door_unlocked_and_windlass_alive':
return tideDoorOpen && !throatVaults.windlass;
case 'tide_door_unlocked_and_briner_alive':
return tideDoorOpen && !throatVaults.briner;
case 'all_throat_vaults_cleared':
return tideDoorOpen && throatVaults.tallywife && throatVaults.windlass && throatVaults.briner;
default:
return false;
}
});
}
export function generateEbbPickups({
ebb = 1,
ngPlusCycle = 0,
goldDropTier = 'none',
lifeDropTier = 'none',
goldPlusTier = 'none',
seed = 101
} = {}) {
const rng = createSeededRng(seed);
const goldDropBonus = WORLD_ENCHANTMENT_BONUSES.goldDrop[goldDropTier] ?? 0;
const lifeDropBonus = WORLD_ENCHANTMENT_BONUSES.lifeDrop[lifeDropTier] ?? 0;
const goldPlusBonus = WORLD_ENCHANTMENT_BONUSES.goldPlus[goldPlusTier] ?? 0;
const absBL = ebb < 0 ? 7 + Math.abs(ebb) : Math.max(1, ebb);
const effectiveBL = absBL + 10 * Math.max(0, ngPlusCycle);
const spawnedByNode = {};
for (const nodeId of CANONICAL_NODE_IDS) {
const node = CASTLE_NODES[nodeId];
spawnedByNode[nodeId] = [];
for (const anchor of node.pickupAnchors) {
const pSpawn = Math.min(0.95, anchor.baseProb + goldDropBonus);
if (rng() <= pSpawn) {
const pPotion = Math.min(0.65, 0.20 + lifeDropBonus);
const isPotion = rng() < pPotion;
if (isPotion) {
spawnedByNode[nodeId].push({
anchorId: anchor.id,
nodeId,
kind: 'potion',
healFraction: 1.0,
position: [...anchor.position],
panHint: anchor.panHint,
collected: false
});
} else {
const baseRoll = 25 + rng() * 40;
const isLargePile = rng() < 0.10;
const pileMult = isLargePile ? 2.5 : 1.0;
const rawGold = baseRoll * pileMult * (1 + 0.35 * (effectiveBL - 1)) * (1 + goldPlusBonus);
const goldAmount = Math.max(25, Math.round(rawGold / 5) * 5);
spawnedByNode[nodeId].push({
anchorId: anchor.id,
nodeId,
kind: 'gold_bag',
isLargePile,
goldAmount,
position: [...anchor.position],
panHint: anchor.panHint,
collected: false
});
}
}
}
}
return spawnedByNode;
}
export function rollChestReward({
chestType = 'free_wooden',
ebb = 1,
ngPlusCycle = 0,
goldPlusTier = 'none',
itemDropTier = 'none',
unownedCandidateItemIds = [],
rng = Math.random
} = {}) {
const goldPlusBonus = WORLD_ENCHANTMENT_BONUSES.goldPlus[goldPlusTier] ?? 0;
const itemDropBonus = WORLD_ENCHANTMENT_BONUSES.itemDrop[itemDropTier] ?? 0;
const absBL = ebb < 0 ? 7 + Math.abs(ebb) : Math.max(1, ebb);
const effectiveBL = absBL + 10 * Math.max(0, ngPlusCycle);
const baseBag = 45 * (1 + 0.35 * (effectiveBL - 1));
const isOrnate = chestType === 'guarded_ornate';
const itemChance = (isOrnate ? 0.18 : 0.08) + itemDropBonus;
const potionChance = isOrnate ? 0.22 : 0.20;
const roll = rng();
if (roll < itemChance && unownedCandidateItemIds.length > 0) {
const pickIdx = Math.min(
unownedCandidateItemIds.length - 1,
Math.floor(rng() * unownedCandidateItemIds.length)
);
return {
rewardType: 'item',
itemId: unownedCandidateItemIds[pickIdx],
goldAmount: 0,
potionsAdded: 0
};
}
if (roll < itemChance + potionChance) {
return {
rewardType: 'potion',
itemId: null,
goldAmount: 0,
potionsAdded: isOrnate ? 2 : 1
};
}
const multMin = isOrnate ? 5.0 : 3.0;
const multSpan = isOrnate ? 3.0 : 2.0;
const goldMult = multMin + rng() * multSpan;
const goldAmount = Math.max(100, Math.round((baseBag * goldMult * (1 + goldPlusBonus)) / 5) * 5);
return {
rewardType: 'gold',
itemId: null,
goldAmount,
potionsAdded: 0
};
}
export function tryActivateDungeonTideDoor(ownedItemIds = []) {
const ownsRelic = ownedItemIds.includes('wpn_43');
if (!ownsRelic) {
return {
unlocked: false,
cutsceneId: null,
message: CASTLE_NODES.NODE_14A.tide_door.lockedInspectionText,
unlockedNodeIds: []
};
}
return {
unlocked: true,
cutsceneId: 'SCENE_07A_TIDE_DOOR',
message: 'Dead Reckoning turns in the bronze keyway, and the Tide Door groans open on the Throat.',
unlockedNodeIds: ['NODE_15', 'NODE_16', 'NODE_17']
};
}
export function evaluateEdgeTransitionRail(sourceNodeId, targetNodeId, tNormalized) {
const src = CASTLE_NODES[sourceNodeId];
const dst = CASTLE_NODES[targetNodeId];
if (!src || !dst) {
throw new Error(`Invalid castle edge ${sourceNodeId} -> ${targetNodeId}`);
}
const link = src.outgoingLinks.find((l) => l.targetNodeId === targetNodeId);
if (!link) {
throw new Error(`No outgoing link from ${sourceNodeId} to ${targetNodeId}`);
}
const u = Math.max(0, Math.min(1, Number(tNormalized) || 0));
const srcEnd = sampleNodeCameraRail(sourceNodeId, 1.0);
const dstStart = sampleNodeCameraRail(targetNodeId, 0.0);
const anchor = link.worldAnchor || [0, 1.4, -6.0];
const midEyeA = [
srcEnd.position[0] + (anchor[0] - srcEnd.position[0]) * 0.45,
srcEnd.position[1] * 0.65 + (anchor[1] + 0.22) * 0.35,
srcEnd.position[2] + (anchor[2] - srcEnd.position[2]) * 0.45,
];
const midEyeB = [
dstStart.position[0] * 0.65 + anchor[0] * 0.35,
dstStart.position[1] * 0.70 + (anchor[1] + 0.22) * 0.30,
dstStart.position[2] + 2.2,
];
const midLookA = [anchor[0], anchor[1] + 0.15, anchor[2] - 3.5];
const midLookB = [
dstStart.lookAt[0] * 0.7 + anchor[0] * 0.3,
dstStart.lookAt[1] * 0.7 + (anchor[1] + 0.15) * 0.3,
dstStart.lookAt[2],
];
const position = evaluateCatmullRom3D([srcEnd.position, midEyeA, midEyeB, dstStart.position], u);
const lookAt = evaluateCatmullRom3D([srcEnd.lookAt, midLookA, midLookB, dstStart.lookAt], u);
return {
sourceNodeId,
targetNodeId,
linkId: link.id,
t: u,
position,
lookAt,
fovDeg: 52,
};
}
export function auditAll22CastleRailsAndEdges60Hz(castleNodesJson = null, { fps = 60 } = {}) {
const allNodeIds = Object.keys(CASTLE_NODES);
let totalFrames = 0;
let nanCount = 0;
let gimbalFlipCount = 0;
let maxAbsDotWorldUp = 0;
let maxPannedAbsDotWorldUp = 0;
let minConsecutiveForwardDot = 1.0;
let auditedEdges = 0;
const evalForward = (pos, look) => {
for (const v of [...pos, ...look]) {
if (typeof v !== 'number' || !Number.isFinite(v)) {
nanCount += 1;
return null;
}
}
const dx = look[0] - pos[0];
const dy = look[1] - pos[1];
const dz = look[2] - pos[2];
const len = Math.hypot(dx, dy, dz);
if (!(len > 0.15) || !Number.isFinite(len)) {
nanCount += 1;
return null;
}
const fwd = [dx / len, dy / len, dz / len];
const absUp = Math.abs(fwd[1]);
if (absUp > maxAbsDotWorldUp) maxAbsDotWorldUp = absUp;
if (absUp >= 0.96) gimbalFlipCount += 1;
return fwd;
};
for (const nodeId of allNodeIds) {
const node = CASTLE_NODES[nodeId];
if (castleNodesJson?.nodes?.[nodeId]) {
const jn = castleNodesJson.nodes[nodeId];
if ((jn.outgoingLinks || []).length !== node.outgoingLinks.length) {
throw new Error(`Outgoing link count mismatch with castle_nodes.json on ${nodeId}`);
}
}
const durSec = Math.max(1.0, node.entrySpline?.durationSec || 3.5);
const steps = Math.max(60, Math.ceil(durSec * fps));
let prevFwd = null;
for (let i = 0; i <= steps; i += 1) {
const t = i / steps;
const sample = sampleNodeCameraRail(nodeId, t, t * durSec);
totalFrames += 1;
const fwd = evalForward(sample.position, sample.lookAt);
if (fwd && prevFwd) {
const d = prevFwd[0] * fwd[0] + prevFwd[1] * fwd[1] + prevFwd[2] * fwd[2];
if (d < minConsecutiveForwardDot) minConsecutiveForwardDot = d;
}
prevFwd = fwd;
}
const endSample = sampleNodeCameraRail(nodeId, 1.0);
const baseFwd = evalForward(endSample.position, endSample.lookAt);
if (baseFwd) {
const basePitchRad = Math.asin(Math.max(-1, Math.min(1, baseFwd[1])));
for (const mode of ['walk', 'idle', 'inspect']) {
for (const rawPitch of [-89, 89]) {
const clamped = clampNodeLookPan(nodeId, mode, 180, rawPitch);
const totalPitchRad = basePitchRad + (clamped.pitchDeg * Math.PI) / 180;
const pannedAbsDotUp = Math.abs(Math.sin(totalPitchRad));
if (pannedAbsDotUp > maxPannedAbsDotWorldUp) maxPannedAbsDotWorldUp = pannedAbsDotUp;
if (pannedAbsDotUp >= 0.96) gimbalFlipCount += 1;
}
}
}
for (const link of node.outgoingLinks) {
auditedEdges += 1;
let prevEdgeFwd = null;
const edgeSteps = Math.max(60, Math.ceil(2.0 * fps));
for (let s = 0; s <= edgeSteps; s += 1) {
const u = s / edgeSteps;
const edgeSample = evaluateEdgeTransitionRail(nodeId, link.targetNodeId, u);
totalFrames += 1;
const efwd = evalForward(edgeSample.position, edgeSample.lookAt);
if (efwd && prevEdgeFwd) {
const d = prevEdgeFwd[0] * efwd[0] + prevEdgeFwd[1] * efwd[1] + prevEdgeFwd[2] * efwd[2];
if (d < minConsecutiveForwardDot) minConsecutiveForwardDot = d;
}
prevEdgeFwd = efwd;
}
}
}
return {
nodesStepped: allNodeIds.length,
edgesStepped: auditedEdges,
totalFramesStepped: totalFrames,
nanCount,
gimbalFlipCount,
maxAbsDotWorldUp: Number(maxAbsDotWorldUp.toFixed(4)),
maxPannedAbsDotWorldUp: Number(maxPannedAbsDotWorldUp.toFixed(4)),
minConsecutiveForwardDot: Number(minConsecutiveForwardDot.toFixed(4)),
};
}
export const CASTLE_NODES_CATALOG = Object.freeze({
schemaVersion:"1.0.0",
gameTitle:"Ebbsworn",
garrowName:"Garrow Stack (the Garrowlight)",
totalCanonicalRooms:19,
totalCampaignSubNodes:21,
totalArenaNodes:1,
totalGraphNodes:22,
totalFixedChests:10,
totalPickupAnchors:31,
consumableKeysExist:false,
tideDoorKeyItemId:"wpn_43",
lightingZones:LIGHTING_ZONES,
maxLootUpperRoute:MAX_LOOT_UPPER_ROUTE,
nodes:CASTLE_NODES
});
