import {Vec3,Quat,SpringDamper1D,clamp,lerp,intersectRaySphere} from './engine/math.js';
import {GLTFInstance,uploadParsedGLB} from './engine/gltf_loader.js';
import {CAMERA_STATES,CameraChoreographer} from './engine/camera_rails.js';
import {EbbRenderer} from './engine/renderer_pbr.js';
import {deviceAssetStore} from './engine/device_asset_store.js';
import {UIManager,UI_SCREENS} from './ui/ui_manager.js';
import {CINEMA_AUDIO_TRANSITIONS,CUTSCENE_VO_TAIL_MARGIN_SEC,VEO_CINEMA_BEAT_DURATIONS,buildVeoAlignedLines,hasNativeCinemaAudio,resolveCinemaVideoSceneId} from './ui/cutscene_player.js';
import {WebAudioMixer,resolveGameAmbienceZone,resolveGameMusicTrack,resolveEquipFoleyCue} from './audio/webaudio_mixer.js';
import {ALL_ITEMS,ITEMS_BY_ID,getEffectiveItemSpec,isItemUnlockedInStore,} from './data/items_db.js';
import {getRingAvailableSpells} from './data/spells_db.js';
import {getFoeById,STAB_SOCKETS} from './data/enemies_db.js';
import {HERO_CAST_BODY} from './data/hero_body.js';
import {ATTACK_CHAINS} from './combat/enemy_ai.js';
import {CASTLE_NODES,POI_CATEGORIES,buildGuidedPoiWalkPlan,evaluateCatmullRom3D,getAvailableOutgoingLinks,getNodeVantageWaypoints,getSkeletonKeyCount,resolveEntryVantageSpec,} from './data/castle_graph.js';
import {CUTSCENES,VOICE_LINES,formatGenerationalCard,selectThroneConfrontationCutscene} from './data/dialogue_skerrant.js';
import {MEDIA_REGISTRY,findTriggeredCutsceneIds} from './data/media_registry.js';
import {ALL_ACHIEVEMENT_IDS,ACHIEVEMENTS_DB,evaluateAndUnlockAchievements,} from './game/achievements.js';
import {SaveSystem,STARTER_LOADOUT,PROLOGUE_LOADOUT,CAREER_STATS_STORAGE_PREFIX,migrateLegacyIdentityTokens} from './game/save_system.js';
import {beginCastleRun,completePrologueNormal,triggerSpringTideFromPrologue,restartEbbOne,computeNodeEncounterSpec,advanceToCastleNode,collectWorldPickup,openCastleChest,activateTideDoorInDungeon,recordNodeVictory,handlePlayerDeath,resolveKeeperMidFightChoice,completeKeeperVictory,completeRootVaultVictory,continueCurrentCycleAfterCantor,startNewGamePlus as startEbbNewGamePlus,SurvivorArenaSession,MultiplayerArenaMatch,ARENA_PLAYABLE_FOES,MP_PLAYABLE_FOES,} from './game/ebbs.js';
import {ANIMATION_MANIFEST,CLASH_STRAIN_CLIP_CANDIDATES,PARRY_COUNTER_SLASH_CANDIDATES,FOE_SHIELD_BASH_KICK_CANDIDATES,FOE_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES,resolveFoeBigMoveCandidates,RIG_DEATH_COLLAPSE_BY_RIG,resolveRigDeathCollapseCandidates,resolveRigDeathShockwaveSchedule,BOSS_INTRO_TAUNT_BY_FOE_ID,resolveBossIntroTauntCandidates,resolveDirectionalHitReactCandidates,} from './game/animation_manifest.js';
import {EQUIP_SLOTS,computePlayerTotals,xpRequiredForNextLevel,getItemMasteryTargetXP,isItemMasteredInCycle,computeBattleVictoryXP,distributeBattleXPToLoadout,masterItemWithGold,equipItem,buyStoreItem,sellInventoryItem,grantFreeItemDrop,allocateSkillPoint,resetAllocatedStats,useHealthPotion,restoreShieldBetweenBattles,computeBattleGoldDrop,} from './game/progression_xp.js';
import {DIR,DIR_VECTORS,DIR_ANIM_CLIPS,CombatInputController,clampSwipeSensitivity,} from './combat/gestures.js';
import {GamepadController,GAMEPAD_STICK_THRESHOLDS,GAMEPAD_BUTTONS,HAPTIC_RUMBLE_PRESETS,} from './input/gamepad_controller.js';
import {MagicRuneRecognizer} from './combat/magic_runes.js';
import {FIXED_DT,DUEL_STATES,CombatFSM,ArenaFoeController,WEAPON_WEIGHT_CLASSES,resolveWeaponWeightClass,resolveWeaponWeightProfile,STRIKE_CLIP_APEX_SPECS,resolveStrikeApexSpec,computeComboCrescendoProfile,COMBO_ESCALATION_SPARK_COUNTS,computeComboEscalationProfile,BOSS_ENRAGE_AURA_PALETTES,PROLOGUE_ENRAGE_OVERDRIVE_CHAIN,resolveBossEnrageAuraState,classifyShieldMaterial,HUMAN_PLAYABLE_WINDUP_CAPS_SEC,GIANT_WEAPON_STAGES,GIANT_DISARM_EVENTS,getGiantWeaponStage,DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,buildDualWieldTwinCombo,classifyFoeStrikeFloorTier,computeHumanPlayableWindupFloorSec,PERFECT_PARRY_RIPOSTE_SPEC,DODGE_COUNTER_FLANK_SPEC,STORE_ZOOM_MODES,SUB_BASS_IMPACT_TIERS,resolveSubBassImpactTier,CANONICAL_EIGHT_OCTANTS,PARRY_ANGLE_TOLERANCE_SPEC,classifySwipeVectorToOctant,resolveEnemySwingTrajectory,evaluateParryAngle,CANONICAL_SIX_ELEMENTS,normalizeCombatElementType,COMBAT_GRADE_TIERS,computeDuelPerformanceReport,} from './combat/combat_fsm.js';
export {BOSS_INTRO_TAUNT_BY_FOE_ID,resolveBossIntroTauntCandidates,PARRY_COUNTER_SLASH_CANDIDATES,RIG_DEATH_COLLAPSE_BY_RIG,resolveRigDeathCollapseCandidates,resolveRigDeathShockwaveSchedule,PERFECT_PARRY_RIPOSTE_SPEC,DODGE_COUNTER_FLANK_SPEC,STORE_ZOOM_MODES,SUB_BASS_IMPACT_TIERS,resolveSubBassImpactTier,CANONICAL_EIGHT_OCTANTS,PARRY_ANGLE_TOLERANCE_SPEC,classifySwipeVectorToOctant,resolveEnemySwingTrajectory,evaluateParryAngle,CANONICAL_SIX_ELEMENTS,normalizeCombatElementType,COMBAT_GRADE_TIERS,computeDuelPerformanceReport,WEAPON_WEIGHT_CLASSES,resolveWeaponWeightClass,resolveWeaponWeightProfile,MP_PLAYABLE_FOES,MultiplayerArenaMatch,HUMAN_PLAYABLE_WINDUP_CAPS_SEC,GIANT_WEAPON_STAGES,GIANT_DISARM_EVENTS,getGiantWeaponStage,DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,buildDualWieldTwinCombo,classifyFoeStrikeFloorTier,computeHumanPlayableWindupFloorSec,GamepadController,GAMEPAD_STICK_THRESHOLDS,GAMEPAD_BUTTONS,HAPTIC_RUMBLE_PRESETS,COMBO_ESCALATION_SPARK_COUNTS,computeComboEscalationProfile,BOSS_ENRAGE_AURA_PALETTES,PROLOGUE_ENRAGE_OVERDRIVE_CHAIN,resolveBossEnrageAuraState,};
const CANONICAL_24_BONES=Object.freeze([{name:'Root',parent:-1,t:[0,0,0]},{name:'Hips',parent:0,t:[0,0.96,0]},{name:'Spine',parent:1,t:[0,0.18,0]},{name:'Chest',parent:2,t:[0,0.24,0]},{name:'Neck',parent:3,t:[0,0.22,0]},{name:'Head',parent:4,t:[0,0.14,0]},{name:'Clavicle.L',parent:3,t:[0.14,0.16,0]},{name:'UpperArm.L',parent:6,t:[0.12,-0.04,0]},{name:'ForeArm.L',parent:7,t:[0,-0.28,0]},{name:'Hand.L',parent:8,t:[0,-0.25,0]},{name:'ShieldMount.L',parent:8,t:[0.05,-0.14,0.06]},{name:'Clavicle.R',parent:3,t:[-0.14,0.16,0]},{name:'UpperArm.R',parent:11,t:[-0.12,-0.04,0]},{name:'ForeArm.R',parent:12,t:[0,-0.28,0]},{name:'Hand.R',parent:13,t:[0,-0.25,0]},{name:'WeaponMount.R',parent:14,t:[0,-0.04,0.04]},{name:'Thigh.L',parent:1,t:[0.12,-0.06,0]},{name:'Shin.L',parent:16,t:[0,-0.44,0]},{name:'Foot.L',parent:17,t:[0,-0.42,0]},{name:'Toe.L',parent:18,t:[0,-0.04,0.12]},{name:'Thigh.R',parent:1,t:[-0.12,-0.06,0]},{name:'Shin.R',parent:20,t:[0,-0.44,0]},{name:'Foot.R',parent:21,t:[0,-0.42,0]},{name:'Toe.R',parent:22,t:[0,-0.04,0.12]},]);
export function createProceduralFallbackParsedGLB(label='fallback'){const nodes=CANONICAL_24_BONES.map((b,index)=>({index,name:b.name,parent:b.parent,children:[],mesh:index===0?0:null,skin:index===0?0:null,translation:new Float32Array(b.t),rotation:new Float32Array([0,0,0,1]),scale:new Float32Array([1,1,1]),matrix:null,}));
for(const nd of nodes){if(nd.parent>=0)nodes[nd.parent].children.push(nd.index);
}
const positions=new Float32Array([-0.25,0.0,-0.2,0.25,0.0,-0.2,0.25,1.8,-0.2,-0.25,1.8,-0.2,-0.25,0.0,0.2,0.25,0.0,0.2,0.25,1.8,0.2,-0.25,1.8,0.2,]);
const normals=new Float32Array([0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,1,0,0,1,0,0,1,0,0,1,]);
const tangents=new Float32Array([1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,1,0,0,1,]);
const uvs=new Float32Array([0,0,1,0,1,1,0,1,0,0,1,0,1,1,0,1,]);
const joints=new Uint8Array(8*4);
const weights=new Float32Array(8*4);
for(let i=0;i<8;i+=1){joints[i*4]=1;
weights[i*4]=1.0;
}
const indices=new Uint16Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,2,3,7,2,7,6,0,4,7,0,7,3,1,2,6,1,6,5,]);
const ibms=new Float32Array(24*16);
for(let i=0;i<24;i+=1){ibms[i*16]=1;
ibms[i*16+5]=1;
ibms[i*16+10]=1;
ibms[i*16+15]=1;
}
const clipDurations={Idle_Combat:1.20,Idle_Exploration:1.20,Idle_Store_Portrait:1.20,Draw_Unsheathe:0.95,Sheathe_Stow:0.95,Equip_Weapon_Flourish:1.05,Equip_Shield_Brace:0.95,Equip_Armor_Flex:1.05,Equip_Helm_Check:0.90,Equip_Ring_Check:0.95,Use_Potion_Drink:1.30,Combo_Finish_Huge:1.25,Combo_Finish_Mega:1.38,Combo_Finish_Ultra:1.55,Super_Strike:1.85,Keeper_Helio_Tempest:1.68,Bellman_Hydraulic_Slam:1.82,Cantor_Mirror_Fury:1.62,Giant_Overhead_Smash:1.58,Hit_React_Left:0.62,Hit_React_Right:0.62,Hit_React_Heavy:0.84,Hit_React_Light:0.54,Clash_Strain_Loop:0.90,Parry_Counter_Slash:0.96,Intro_Taunt_Keeper:1.52,Intro_Taunt_Bellman:1.56,Intro_Taunt_Windlass:1.50,Intro_Taunt_Tallywife:1.46,Intro_Taunt_Briner:1.50,Foe_Shield_Bash_Kick:1.38,Foe_Unblockable_Sky_Cleave:1.62,Giant_Pillar_Sweep:1.54,Giant_Foot_Stomp:1.36,Giant_Bear_Grab:1.58,Dual_Cross_Scissor:1.18,Dual_Whirlwind:1.24,Jester_Owl_Spin_Flip:1.28,};
const clipNames=['Idle_Combat','Idle_Exploration','Idle_Store_Portrait','Intro_Taunt','Intro_Taunt_Keeper','Intro_Taunt_Bellman','Intro_Taunt_Windlass','Intro_Taunt_Tallywife','Intro_Taunt_Briner','Walk_Exploration','Draw_Unsheathe','Sheathe_Stow','Equip_Weapon_Flourish','Equip_Shield_Brace','Equip_Armor_Flex','Equip_Helm_Check','Equip_Ring_Check','Use_Potion_Drink','Slash_L2R','Slash_R2L','Slash_U2D','Slash_D2U','Slash_UL2DR','Slash_UR2DL','Slash_DL2UR','Slash_DR2UL','Combo_Finish_Heavy','Combo_Finish_Huge','Combo_Finish_Mega','Combo_Finish_Ultra','Parry_Counter_Slash','Super_Strike','Stab_Thrust','Dodge_Left','Dodge_Right','Block_Idle','Block_Impact','Block_Impact_Light','Shield_Break_Stagger','Parry_Deflect','Parry_Left','Parry_Right','Parry_R','Parry_UR','Parry_U','Parry_UL','Parry_L','Parry_DL','Parry_D','Parry_DR','Stepback_Retreat','Foe_Shield_Bash_Kick','Foe_Unblockable_Sky_Cleave','Attack_Shield_Bash','Attack_Kick_Roundhouse','Attack_Punch_Backhand','Giant_Foot_Stomp','Giant_Pillar_Sweep','Giant_Overhead_Smash','Giant_Bear_Grab','Dual_Cross_Scissor','Dual_Whirlwind','Jester_Owl_Spin_Flip','Keeper_Lens_Flurry','Keeper_Helio_Tempest','Bellman_Hydraulic_Slam','Cantor_Mirror_Fury','Dizzy_Stun_Open','Blade_Clash_Loop','Clash_Strain_Loop','Super_Activation','Magic_Cast_Rune','Hit_React','Hit_React_Light','Hit_React_Left','Hit_React_Right','Hit_React_Heavy','Death_Collapse',];
const animations=clipNames.map((name)=>{const dur=clipDurations[name]||0.60;
return{name,duration:dur,samplers:[{input:new Float32Array([0,dur*0.5,dur]),output:new Float32Array([0,0,0,1,0,0.12,0,0.9927,0,0,0,1]),interpolation:'LINEAR',},],channels:[{samplerIndex:0,targetNode:3,path:'rotation'}],};
});
return{label,nodes,meshes:[{name:label,primitives:[{positions,normals,tangents,uvs,joints,weights,indices,vertexCount:8,indexCount:indices.length,materialIndex:0,},],},],materials:[{name:'default_steel',baseColorFactor:new Float32Array([0.76,0.78,0.82,1.0]),metallicFactor:0.88,roughnessFactor:0.32,emissiveFactor:new Float32Array([0,0,0]),baseColorTex:null,ormTex:null,normalTex:null,emissiveTex:null,doubleSided:true,},],images:[],skins:[{name:'Armature',joints:Array.from({length:24},(_,i)=>i),inverseBindMatrices:ibms,},],animations,boundsMin:new Float32Array([-0.25,0,-0.2]),boundsMax:new Float32Array([0.25,1.8,0.2]),};
}
export class HeadlessSceneRenderer{constructor(width=960,height=540){this.width=width;
this.height=height;
this.camera=new CameraChoreographer(width / height);
this.instances=new Set();
this.assetCache=new Map();
this.activeZoneNode='NODE_01';
this.hologramMode=null;
this.hologramOrigin=Vec3.create(0,1.85,0);
this.elapsedTime=0;
this.vfx={trails:new Map(),particles:[],pushBladeSample:(key,base,tip,t,paletteKey)=>{const prev=this.vfx.trails.get(key);
const samples=prev?.samples?prev.samples:[];
samples.push({base:[...base],tip:[...tip],time:t});
this.vfx.trails.set(key,{base:[...base],tip:[...tip],t,paletteKey,samples});
},clearTrail:(key)=>{if(key)this.vfx.trails.delete(key);
else this.vfx.trails.clear();
},spawnParrySparks:()=>{},spawnBloodAndArmorHit:()=>{},spawnShieldShatter:()=>{},spawnElementalBurst:()=>{},spawnElementalHitBurst:()=>{},spawnSpellCastEffect:()=>{},spawnGroundShockwave:()=>{},spawnClashShockwave:()=>{},spawnLootFountain:()=>{},spawnClashGrindSparks:()=>{},};
}
setShieldDamageRatio(){}
setFoeWeaponStage(stage='CLUB'){const norm=String(stage||'CLUB').trim().toUpperCase();
this.foeWeaponStage=norm;
return norm;
}
setWeaponTrailElement(element=null){const norm=resolveWeaponTrailElement(element)||'DEFAULT';
this._weaponTrailElement=norm;
return norm;
}
getWeaponTrailElement(){return this._weaponTrailElement||'DEFAULT';
}
setReducedMotionScale(scale=undefined){let norm=1.0;
if(scale===undefined||scale===null){const prefersReduce=Boolean(globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
);
norm=prefersReduce?0.0:1.0;
}else if(Number.isFinite(Number(scale))){norm=Math.max(0.0,Math.min(1.0,Number(scale)));
}
this._reducedMotionScale=norm;
this.camera?.setReducedMotionScale?.(norm);
return norm;
}
getReducedMotionScale(){return this._reducedMotionScale??1.0;
}
setStoreZoomMode(mode='HERO'){const norm=String(mode||'HERO').trim().toUpperCase().startsWith('FULL')
?'FULL_BODY'
:'HERO';
this.storeZoomMode=norm;
this.camera?.setStoreZoomMode?.(norm);
return norm;
}
setEbbAtmosphere(){}
resizeToDisplaySize(){}
setZoneByNode(nodeId){this.activeZoneNode=nodeId;}
setZonePalette(){}
triggerContactFlash(){}
setFoeBladeGlint(active=false,opts={}){if(!this._bladeGlintState){this._bladeGlintState={active:false,pos:[0,0,0],intensity:0,kind:'SILVER_PARRYABLE',phase:'NONE'};
}
if(!active){this._bladeGlintState.active=false;
this._bladeGlintState.intensity=0;
this._bladeGlintState.phase='NONE';
return this._bladeGlintState;
}
const base=opts.base||opts.pos||[0,1.2,-1.0];
const tip=opts.tip||opts.pos||[0,2.1,-0.8];
const f=0.82;
this._bladeGlintState={active:true,base:[...base],tip:[...tip],pos:opts.pos?[...opts.pos]:[base[0]+(tip[0]-base[0])*f,base[1]+(tip[1]-base[1])*f,base[2]+(tip[2]-base[2])*f],intensity:Number(opts.intensity??1.0),kind:String(opts.kind||'SILVER_PARRYABLE'),phase:String(opts.phase||'WINDUP'),};
return this._bladeGlintState;
}
getFoeBladeGlintState(){return this._bladeGlintState?{...this._bladeGlintState,pos:[...this._bladeGlintState.pos]}:null;
}
async loadGLBAsset(url){if(this.assetCache.has(url))return this.assetCache.get(url);
const parsed=createProceduralFallbackParsedGLB(url);
const asset={parsed,gpuMeshes:null,url};
this.assetCache.set(url,asset);
return asset;
}
spawnInstance(uploadedAsset){const inst=new GLTFInstance(uploadedAsset);
inst._assetRef=uploadedAsset||null;
inst.url=uploadedAsset?.url||'';
this.instances.add(inst);
return inst;
}
removeInstance(inst){if(inst)inst._lootGlintMeta=null;this.instances.delete(inst);
}
attachLootGlintHalo(inst,kind='gold'){if(!inst)return null;inst._lootGlintMeta={attached:true,kind:String(kind||'gold'),phase:0};return inst._lootGlintMeta;}
updateLootGlintHalos(dt=0){this._lootGlintClock=(this._lootGlintClock||0)+Math.max(0,Number(dt)||0);}
getAnimationTelemetry(){return{sharedRetargetFallbackCount:this.sharedRetargetFallbackCount||0,nativeClipsPlayedCount:this.nativeClipsPlayedCount||0,sharedClipsLoaded:false};}
clearScene(){this.instances.clear();
this.vfx.trails.clear();
this.hologramMode=null;
this._weaponTrailElement='DEFAULT';
this.setFoeBladeGlint(false);
this.camera?.setFoeWindupHint?.(null);
}
renderFrame(rawDt){this._renderFrameCount=(this._renderFrameCount||0)+1;
const camStep=this.camera.update(rawDt);
const scaledDt=rawDt*camStep.worldTimeScale;
this.elapsedTime+=scaledDt;
if(!camStep.hitstopActive){for(const inst of this.instances){inst.update(scaledDt);
}
}
return camStep;
}
}
export function compileCutsceneForUI(cutsceneSpec,templateVars={}){if(!cutsceneSpec)return null;
if(Array.isArray(cutsceneSpec.lines))return cutsceneSpec;
const yearsStr=templateVars.headline
?String(templateVars.headline)
:`${String(templateVars.yearsLater ?? 20)} TIDES UNDER`;
const rawTitle=cutsceneSpec.titleCard
||(cutsceneSpec.titleCardTemplate
?cutsceneSpec.titleCardTemplate
.replace('{TIDES} TIDES UNDER',yearsStr)
.replace('{TIDES}',String(templateVars.yearsLater??20))
.replace('{EBB}',String(templateVars.ebb??1))
:'');
const attachBeatChoreo=(obj,beat)=>({...obj,eyeFrom:beat.eyeFrom||beat.from||null,eyeTo:beat.eyeTo||beat.to||null,lookAt:beat.lookAt||null,fov:beat.fov||null,heroAnim:beat.heroAnim||null,foeAnim:beat.foeAnim||null,heroPos:beat.heroPos||null,foePos:beat.foePos||null,vfx:beat.vfx||null,});
const cid=resolveCinemaVideoSceneId(cutsceneSpec.id);
const veoDurs=!cutsceneSpec.preserveLineDurations&&cid?VEO_CINEMA_BEAT_DURATIONS[cid]:null;
const hasVeoOverride=Array.isArray(veoDurs)&&veoDurs.length>0;
const lines=[];
for(const beat of cutsceneSpec.beats||[]){if(beat.kind==='dialogue'&&beat.voiceLineId&&VOICE_LINES[beat.voiceLineId]){const vl=VOICE_LINES[beat.voiceLineId];
const cueOff=typeof beat.cueOffsetSec==='number'&&Number.isFinite(beat.cueOffsetSec)?Math.max(0,beat.cueOffsetSec):0;
const dur=hasVeoOverride?Math.max(2.0,vl.durationSec??3.0):Number((cueOff+(vl.durationSec??3.0)+CUTSCENE_VO_TAIL_MARGIN_SEC).toFixed(4));
lines.push(attachBeatChoreo({voiceId:vl.id,speaker:vl.speakerName,skerrant:vl.cantText,english:vl.englishSubtitle,durationSec:dur,anim:beat.anim||null,},beat
)
);
}else if(beat.kind==='diegetic_3d_choice'&&Array.isArray(beat.choices)){const prev=lines[lines.length-1];
lines.push(attachBeatChoreo({voiceId:null,speaker:prev?.speaker||'',skerrant:prev?.skerrant||'',english:prev?.english||'Choose your destiny',durationSec:1.8,choices:beat.choices,},beat
)
);
}else if(beat.kind==='camera_crane'||beat.kind==='camera_orbit'){lines.push(attachBeatChoreo({voiceId:null,speaker:'',skerrant:'',english:'',durationSec:Math.max(1.6,beat.durationSec??2.2),},beat
)
);
}else if(beat.kind==='gesture'&&(beat.durationSec??0)>0){lines.push(attachBeatChoreo({voiceId:null,speaker:'',skerrant:'',english:'',durationSec:Math.max(1.2,beat.durationSec),actor:beat.actor||null,anim:beat.anim||null,},beat
)
);
}else if(beat.kind==='action'&&(beat.durationSec??0)>0){const isEarthMoon=cid==='SCENE_08C_DAWN_CAUSEWAY'&&beat.anim==='PostCredits_DawnCauseway_AnotherLightUpTheCoast';
lines.push(attachBeatChoreo({voiceId:null,speaker:'',skerrant:'',english:isEarthMoon?'Another light, further up the coast...':'',durationSec:Math.max(1.1,beat.durationSec),anim:beat.anim||null,},beat
)
);
}else if(beat.kind==='fade_black'){lines.push(attachBeatChoreo({voiceId:null,speaker:'',skerrant:'',english:'',durationSec:Math.max(0.5,beat.durationSec??1.0),},beat
)
);
}
}
if(lines.length===0){lines.push({voiceId:null,speaker:'',skerrant:'',english:'',durationSec:1.8,});
}
const allowNative=hasNativeCinemaAudio(cutsceneSpec);
const alignedLines=cid
?buildVeoAlignedLines(lines,cid,Boolean(cutsceneSpec.preserveLineDurations),allowNative).map((l)=>l.voiceId&&VOICE_LINES[l.voiceId]?{...l,durationSec:Math.max(l.durationSec,VOICE_LINES[l.voiceId].durationSec)}:l)
:lines;
const registryVideoFile=cid?MEDIA_REGISTRY.cutscenes[cid]?.video?.file:null;
const videoUrl=cutsceneSpec.videoUrl||(registryVideoFile&&registryVideoFile!==`assets/video/cutscenes/${cid}.mp4`?registryVideoFile:null);
return{id:cutsceneSpec.id,title:rawTitle||cutsceneSpec.id,musicTrack:cutsceneSpec.musicTrack||null,...(typeof cutsceneSpec.hasNativeVideoAudio==='boolean'?{hasNativeVideoAudio:cutsceneSpec.hasNativeVideoAudio}:{}),...(videoUrl?{videoUrl}:{}),lines:alignedLines,};
}
export const TITLE_SHOT=Object.freeze({heroPos:[1.75,0,0.6],heroFaces:[1.75,0,1.6],eye:[-0.45,1.3,3.75],target:[-0.45,1.1,-6.0],fovDeg:48});
export const ARENA_MULTIPLAYER_FOES=MP_PLAYABLE_FOES;
export {CAREER_STATS_STORAGE_PREFIX};
export function normalizeCareerStats(raw=null,slot=null){const src=raw&&typeof raw==='object'?raw:{};
const toNonNegInt=(v,fb=0)=>{const n=Number(v);
return Number.isFinite(n)?Math.max(0,Math.trunc(n)):fb;
};
const foesSlain=toNonNegInt(src.foesSlain??src.enemiesDefeated,0);
const flawlessVictories=Math.max(toNonNegInt(src.flawlessVictories,0),toNonNegInt(src.flawlessDuels,0)
);
const highestComboChain=toNonNegInt(src.highestComboChain??src.maxComboChain,0);
const survivorBestWave=Math.max(toNonNegInt(src.survivorBestWave??src.bestSurvivorWave,0),toNonNegInt(slot?.bestSurvivorWave,0)
);
const endingSet=new Set();
const rawEndings=src.endingsUnlocked??[];
if(Array.isArray(rawEndings)||rawEndings instanceof Set){for(const entry of rawEndings){const up=String(entry||'').trim().toUpperCase();
if(up==='A'||up==='ENDING_TEND')endingSet.add('ENDING_TEND');
else if(up==='B'||up==='ENDING_BREAK')endingSet.add('ENDING_BREAK');
else if(up==='C'||up==='ENDING_ROOT')endingSet.add('ENDING_ROOT');
}
}
if(slot?.tendedLight)endingSet.add('ENDING_TEND');
if(slot?.defeatedKeeper||(slot?.keeperKillsTotal??0)>0)endingSet.add('ENDING_BREAK');
if(slot?.defeatedBellman||
slot?.newGamePlusEligible||
(slot?.ngPlusCycle??0)>0
){endingSet.add('ENDING_ROOT');
}
const endingsUnlocked=['ENDING_TEND','ENDING_BREAK','ENDING_ROOT'].filter((e)=>endingSet.has(e));
let itemsMastered=toNonNegInt(src.itemsMastered,0);
if(slot?.itemProgress&&typeof slot.itemProgress==='object'){let masteredCnt=0;
for(const item of ALL_ITEMS){const rec=slot.itemProgress[item.id];
if(rec&&
(rec.everMastered||
(rec.masteryCount??0)>0||
(rec.masteredCycle??-1)>=0)
){masteredCnt+=1;
}
}
itemsMastered=Math.max(itemsMastered,masteredCnt);
}
const totalItems=ALL_ITEMS.length;
itemsMastered=Math.min(totalItems,itemsMastered);
let achievementsUnlocked=toNonNegInt(src.achievementsUnlocked,0);
if(slot?.unlockedAchievements&&typeof slot.unlockedAchievements==='object'){const achCnt=ALL_ACHIEVEMENT_IDS.filter((id)=>Boolean(slot.unlockedAchievements[id])).length;
achievementsUnlocked=Math.max(achievementsUnlocked,achCnt);
}
const totalAchievements=ALL_ACHIEVEMENT_IDS.length;
achievementsUnlocked=Math.min(totalAchievements,achievementsUnlocked);
return{foesSlain,flawlessVictories,flawlessDuels:flawlessVictories,highestComboChain,endingsUnlocked,survivorBestWave,itemsMastered,totalItems,achievementsUnlocked,totalAchievements,};
}
export function syncSaveSlotState(slot){if(!slot.itemProgress)slot.itemProgress={};
if(!Array.isArray(slot.ownedItems))slot.ownedItems=[];
if(!slot.itemMastery)slot.itemMastery={};
if(!slot.unlockFlags){slot.unlockFlags={defeatedKeeper:false,defeatedBellman:false,reachedSpringTide10:false,slainTallywife:false,slainWindlass:false,slainBriner:false,};
}
for(const item of ALL_ITEMS){if(!slot.itemProgress[item.id]){slot.itemProgress[item.id]={itemId:item.id,owned:false,xp:0,masteredCycle:-1,everMastered:false,masteryCount:0,};
}
}
for(const id of slot.ownedItems){if(slot.itemProgress[id])slot.itemProgress[id].owned=true;
}
for(const eqSlot of EQUIP_SLOTS){const eqId=slot.equipped?.[eqSlot];
if(eqId&&slot.itemProgress[eqId]){slot.itemProgress[eqId].owned=true;
}
}
const rebuiltOwned=[];
for(const[id,rec]of Object.entries(slot.itemProgress)){if(rec.owned)rebuiltOwned.push(id);
const mLegacy=slot.itemMastery[id];
if(mLegacy&&mLegacy.xp>rec.xp){rec.xp=mLegacy.xp;
}
slot.itemMastery[id]={xp:rec.xp,masteredTier:rec.masteryCount||(rec.masteredCycle>=0?rec.masteredCycle+1:0),};
}
slot.ownedItems=rebuiltOwned;
slot.defeatedKeeper=Boolean(slot.defeatedKeeper||slot.unlockFlags.defeatedKeeper||slot.keeperKillsTotal>0);
slot.unlockFlags.defeatedKeeper=slot.defeatedKeeper;
slot.defeatedBellman=Boolean(slot.defeatedBellman||slot.unlockFlags.defeatedBellman||slot.newGamePlusEligible);
slot.unlockFlags.defeatedBellman=slot.defeatedBellman;
slot.reachedSpringTide10=Boolean(slot.reachedSpringTide10||
slot.drownedBellmanUnlocked||
slot.unlockFlags.reachedSpringTide10||
slot.ebb<=-10
);
slot.drownedBellmanUnlocked=slot.reachedSpringTide10;
slot.unlockFlags.reachedSpringTide10=slot.reachedSpringTide10;
if(slot.throatBossesCleared){if(slot.throatBossesCleared.tallywife)slot.unlockFlags.slainTallywife=true;
if(slot.throatBossesCleared.windlass)slot.unlockFlags.slainWindlass=true;
if(slot.throatBossesCleared.briner)slot.unlockFlags.slainBriner=true;
}
slot.loanedSpringTideSet=Boolean(slot.drownedBellmanLoanActive);
slot.restatCount=Math.max(slot.restatCount??0,slot.statRespecCount??0);
slot.statRespecCount=slot.restatCount;
const totals=computePlayerTotals(slot);
slot.maxHP=totals.maxHP;
if(typeof slot.currentHP!=='number'||Number.isNaN(slot.currentHP)){slot.currentHP=totals.maxHP;
}else{slot.currentHP=Math.max(0,Math.min(totals.maxHP,slot.currentHP));
}
slot.characterXP=slot.currentLevelXP??slot.characterXP??0;
slot.currentLevelXP=slot.characterXP;
return totals;
}
export function playBestClip(inst,candidates,opts={loop:true,speed:1.0,restart:true}){if(!inst)return false;
/* New-contract rigs (asset.extras.skinFixups): embedded exact name, then the shared library's exact name, then family
   stand-ins among the model's own clips (GLTFInstance.resolveContractClipName). Shipped rigs keep the order below. */
if(inst.parsed?.skinFixups&&typeof inst.resolveContractClipName==='function'){const exact=inst.resolveContractClipName(candidates);
if(exact&&inst.playAnimation(exact,opts))return true;
}
const hasAnimMap=inst.animMap instanceof Map&&inst.animMap.size>0;
if(hasAnimMap){for(const name of candidates){if(!name)continue;
if(inst.animMap.has(name)&&inst.playAnimation(name,opts))return true;
const alt=name.replace('_Diag_','_');
if(alt!==name&&inst.animMap.has(alt)&&inst.playAnimation(alt,opts))return true;
}
if(inst.animMap.size>1){const firstStr=String(candidates.find(Boolean)||'');
const famFallbacks=firstStr.includes('Death')?['Death_Collapse']:firstStr.includes('Taunt')?['Intro_Taunt','Idle_Combat']:firstStr.includes('Dizzy')||firstStr.includes('Stagger')?['Dizzy_Stun_Open','Hit_React','Idle_Combat']:firstStr.includes('Hit_React')?['Hit_React','Idle_Combat']:firstStr.includes('Block')?['Block_Idle','Idle_Combat']:firstStr.includes('Slash')||firstStr.includes('Heavy')||firstStr.includes('Combo')?['Slash_L2R','Slash_U2D','Idle_Combat']:['Idle_Combat'];
for(const fb of famFallbacks){if(inst.animMap.has(fb)&&inst.playAnimation(fb,opts))return true;
}
}
}
for(const name of candidates){if(!name)continue;
if(inst.playAnimation(name,opts))return true;
const alt=name.replace('_Diag_','_');
if(alt!==name&&inst.playAnimation(alt,opts))return true;
}
return inst.playAnimation(0,opts);
}
function isActorPlayingOneShot(inst){if(!inst)return false;
if(typeof inst.isPlayingOneShot==='function'){return Boolean(inst.isPlayingOneShot());
}
return Boolean(!inst.animLoop&&
inst.activeAnim&&
inst.animTime<inst.activeAnim.duration*0.90&&
!inst.activeAnim.name.startsWith('Death_Collapse')
);
}
export function intersectRayAABB(rayOrigin,rayDir,boxMin,boxMax){let tmin=0.0;
let tmax=Infinity;
for(let i=0;i<3;i+=1){const o=rayOrigin[i];
const d=rayDir[i];
const bMin=boxMin[i];
const bMax=boxMax[i];
if(Math.abs(d)<1e-8){if(o<bMin||o>bMax)return-1;
}else{let t1=(bMin-o)/ d;
let t2=(bMax-o)/ d;
if(t1>t2){const tmp=t1;
t1=t2;
t2=tmp;
}
tmin=Math.max(tmin,t1);
tmax=Math.min(tmax,t2);
if(tmin>tmax)return-1;
}
}
return tmin>=0?tmin:tmax>=0?0:-1;
}
function clampBladeSegmentToHurtbox(segA,segB,boxMin,boxMax,out=Vec3.create()){let bestDistSq=Infinity;
let bestX=(boxMin[0]+boxMax[0])*0.5;
let bestY=(boxMin[1]+boxMax[1])*0.5;
let bestZ=(boxMin[2]+boxMax[2])*0.5;
for(let s=0;s<=6;s+=1){const t=s / 6;
const px=segA[0]+(segB[0]-segA[0])*t;
const py=segA[1]+(segB[1]-segA[1])*t;
const pz=segA[2]+(segB[2]-segA[2])*t;
const cx=clamp(px,boxMin[0],boxMax[0]);
const cy=clamp(py,boxMin[1],boxMax[1]);
const cz=clamp(pz,boxMin[2],boxMax[2]);
const dSq=(px-cx)**2+(py-cy)**2+(pz-cz)**2;
if(dSq<bestDistSq){bestDistSq=dSq;
bestX=cx;
bestY=cy;
bestZ=cz;
}
}
return Vec3.set(out,bestX,bestY,bestZ);
}
export function resolveCombatStandoffPositions(nodeId,rigClass='RIG_A_KNIGHT'){const enc=CASTLE_NODES[nodeId]?.encounter;
const pRaw=enc?.playerCombatPos||[0,0,0.85];
const tRaw=enc?.foeSpawnPos||[0,0,-1.20];
const midX=(pRaw[0]+tRaw[0])*0.5;
const midY=(pRaw[1]+tRaw[1])*0.5;
const midZ=(pRaw[2]+tRaw[2])*0.5;
let separation=2.32;
if(rigClass==='RIG_D_GIANT'||rigClass==='RIG_E_MECH'){separation=2.75;
}else if(rigClass==='RIG_B_BRUTE'){separation=2.52;
}
const signZ=pRaw[2]>=tRaw[2]?1.0:-1.0;
return{playerPos:[midX,midY,midZ+signZ*(separation*0.5)],foePos:[midX,midY,midZ-signZ*(separation*0.5)],separation,};
}
const DIR_NUM_TO_TRAVEL_KEY=['R','UR','U','UL','L','DL','D','DR'];
function extractSwingTravelKey(swing){if(!swing)return 'L';
if(typeof swing.incomingDir==='string')return swing.incomingDir.toUpperCase();
if(typeof swing.swingTravelDir==='number'){return DIR_NUM_TO_TRAVEL_KEY[swing.swingTravelDir&7]||'L';
}
const parsed=resolveEnemySwingTrajectory(swing);
if(parsed?.travelDir!==null&&parsed?.travelDir!==undefined){return DIR_NUM_TO_TRAVEL_KEY[parsed.travelDir&7]||'D';
}
if(typeof swing.swingTravelDir==='string'){return swing.swingTravelDir.toUpperCase();
}
const traj=String(swing.trajectory||'').replace(/\s+/g,'');
const arrowIdx=traj.indexOf('->');
if(arrowIdx>=0){const rhs=traj.slice(arrowIdx+2).toUpperCase();
if(rhs==='DOWN')return 'D';
if(rhs==='UP')return 'U';
return rhs;
}
return 'D';
}
const FOE_MIRRORED_DUAL_CLIPS=Object.freeze({Dual_Flurry_L2R:'Dual_Flurry_R2L',Dual_Flurry_R2L:'Dual_Flurry_L2R',});
export const DIR_PARRY_CLIPS=Object.freeze(['Parry_R','Parry_UR','Parry_U','Parry_UL','Parry_L','Parry_DL','Parry_D','Parry_DR',]);
export function resolveFoeSwingAnimAndSpeed(swing,dbFoe,foeInst){if(!swing){return{candidates:['Slash_R2L','Slash_L2R','Intro_Taunt'],speed:1.0};
}
const cat=String(swing.attackCategory||'WEAPON_LIGHT').toUpperCase();
const rig=dbFoe?.rigClass||dbFoe?.rig||'RIG_A_KNIGHT';
const travel=extractSwingTravelKey(swing);
const isVerticalOverheadOrCenter=travel==='D'||travel==='CENTER';
const candidates=[];
const rawCustom=swing.animClip||swing.dualClipName||null;
if(rawCustom){const mirroredCustom=swing.dualClipName
?FOE_MIRRORED_DUAL_CLIPS[rawCustom]||rawCustom
:rawCustom;
candidates.push(mirroredCustom);
}
const allowBigMove=
(cat!=='WEAPON_LIGHT'&&cat!=='WEAPON_HEAVY')||isVerticalOverheadOrCenter;
const bigMoveCandidates=allowBigMove?resolveFoeBigMoveCandidates(swing,dbFoe):null;
if(bigMoveCandidates){candidates.push(...bigMoveCandidates);
}else if(cat==='SHIELD_BASH'){candidates.push('Attack_Shield_Bash','Foe_Shield_Bash_Kick','Block_Impact','Slash_U2D');
}else if(cat==='FOOT_STOMP'){candidates.push('Giant_Foot_Stomp','Foe_Shield_Bash_Kick','Attack_Kick_Roundhouse','Slash_U2D');
}else if(cat==='GRAB_BITE'){candidates.push('Giant_Bear_Grab','Attack_Punch_Backhand','Combo_Finish_Heavy','Slash_U2D');
}else if(cat==='BODY_PUNCH'||cat==='BODY_PUNCH_SWEEP'){candidates.push('Attack_Punch_Backhand','Combo_Finish_Heavy',travel==='L'?'Slash_L2R':'Slash_R2L');
}else{const isFinisher=
isVerticalOverheadOrCenter&&
Boolean(swing.isFinalChainPip||
swing.triggersBlockBreakOnFinal||
swing.triggersBreakOnDefense?.parry||
swing.isHeavyOvercommit||
cat==='WEAPON_HEAVY'
);
if(isFinisher){if(dbFoe?.id==='foe_07'){candidates.push('Keeper_Helio_Tempest','Keeper_Lens_Flurry','Combo_Finish_Heavy');
}else if(dbFoe?.id==='foe_28'||rig==='RIG_E_MECH'){candidates.push('Bellman_Hydraulic_Slam','Combo_Finish_Heavy','Slash_U2D');
}else if(dbFoe?.id==='foe_08'){candidates.push('Cantor_Mirror_Fury','Combo_Finish_Ultra','Combo_Finish_Heavy');
}else if(rig==='RIG_D_GIANT'){candidates.push('Giant_Overhead_Smash','Giant_Pillar_Sweep','Combo_Finish_Heavy');
}else if(rig==='RIG_C_DUAL'){candidates.push('Dual_Cross_Scissor','Dual_Whirlwind','Combo_Finish_Heavy');
}else{candidates.push('Combo_Finish_Heavy');
}
}else if(rig==='RIG_C_DUAL'&&swing.isTwinFollowup&&isVerticalOverheadOrCenter){candidates.push('Dual_Cross_Scissor','Dual_Whirlwind');
}
switch(travel){case 'R':
if(rig==='RIG_C_DUAL')candidates.push('Slash_R2L','Dual_Flurry_R2L','Slash_DR2UL');
else candidates.push('Slash_R2L','Slash_DR2UL');
break;
case 'L':
if(rig==='RIG_C_DUAL')candidates.push('Slash_L2R','Dual_Flurry_L2R','Slash_DL2UR');
else candidates.push('Slash_L2R','Slash_DL2UR');
break;
case 'D':
case 'CENTER':
candidates.push('Slash_U2D','Combo_Finish_Heavy');
break;
case 'U':
candidates.push('Slash_D2U','Slash_DR2UL');
break;
case 'DR':
candidates.push('Slash_UR2DL','Slash_Diag_UR2DL','Slash_R2L');
break;
case 'DL':
candidates.push('Slash_UL2DR','Slash_Diag_UL2DR','Slash_L2R');
break;
case 'UR':
candidates.push('Slash_DR2UL','Slash_Diag_DR2UL','Slash_D2U');
break;
case 'UL':
candidates.push('Slash_DL2UR','Slash_Diag_DL2UR','Slash_L2R');
break;
default:
candidates.push('Slash_R2L','Slash_L2R');
break;
}
}
candidates.push('Slash_R2L','Slash_L2R','Intro_Taunt');
let clipDur=0.95;
let matchedClipName=candidates[0]||'Slash_R2L';
const animPool=foeInst?.animations||foeInst?.parsed?.animations||null;
if(Array.isArray(animPool)){for(const cName of candidates){const found=animPool.find((a)=>a.name===cName||a.name===cName.replace('_Diag_','_')
);
if(found&&found.duration>0.1){clipDur=found.duration;
matchedClipName=found.name;
break;
}
}
}
const apexSpec=resolveStrikeApexSpec(matchedClipName);
const rawApexFrac=
matchedClipName==='Slash_L2R'&&clipDur>0.90?0.450:apexSpec.apexFrac;
const apexFrac=clipDur>0.80?rawApexFrac:0.60;
const chamberFrac=clipDur>0.80?0.270:0.300;
const windupSec=Math.max(0.22,swing.scaledWindupSec??swing.windupDurationSec??0.55);
const activeHalfLeadSec=clipDur>0.80?Math.min(0.05,(swing.activeWindowSec??0.0)*0.5):0.0;
const impactTargetSec=windupSec+activeHalfLeadSec;
const speed=Number.isFinite(swing.enrageAnimSpeed)
?clamp(swing.enrageAnimSpeed,1.45,1.65)
:clamp((clipDur*apexFrac)/ impactTargetSec,0.38,1.38);
return{candidates,speed,matchedClipName,apexFrac,chamberFrac,clipDurationSec:clipDur};
}
/** Clip time a foe strike clip is at when its blade lands (what _syncFoeStrikeApexAndContact seeks to at contact). */
export function resolveFoeStrikeApexTime(clipName,clipDur){const dur=Math.max(0.10,Number(clipDur)||0.60);
const spec=resolveStrikeApexSpec(clipName);
const rawApex=clipName==='Slash_L2R'&&dur>0.90?0.450:spec.apexFrac;
return dur*(dur>0.80?rawApex:0.60);
}
/**
 * Playback speed for the foe's strike clip over the active swing window: the clip time still to cover (from where the
 * wind-up hold left it to the apex the contact seeks to) over the window time left, so the blade arrives at the apex at
 * contact instead of overshooting and snapping back (long re-timed clips) or jumping forward. Presentation only.
 */
export function computeFoeActiveSwingSpeed(clipTimeSec,apexTimeSec,remainingWindowSec,minSpeed=0.15,maxSpeed=2.2){const remainClip=Number(apexTimeSec)-Number(clipTimeSec);
if(!Number.isFinite(remainClip))return 1.0;
if(remainClip<=0)return minSpeed;
return clamp(remainClip/ Math.max(0.05,Number(remainingWindowSec)||0),minSpeed,maxSpeed);
}
export function computeFoeWindupClipTime(windupFrac01,clipDur=0.95,chamberFrac=0.270,apexFrac=0.460
){const u=clamp(Number(windupFrac01)||0,0.0,1.0);
const safeDur=Math.max(0.20,Number(clipDur)||0.95);
const cFrac=clamp(chamberFrac,0.16,Math.max(0.18,apexFrac-0.10));
let frac;
if(u<=0.32){frac=(u / 0.32)*(cFrac*0.92);
}else if(u<=0.74){frac=cFrac*(0.92+0.14*((u-0.32)/ 0.42));
}else{const launch=(u-0.74)/ 0.26;
const startLaunch=cFrac*1.06;
const endLaunch=Math.max(startLaunch+0.04,apexFrac*0.88);
frac=startLaunch+(endLaunch-startLaunch)*Math.pow(launch,1.22);
}
return clamp(frac*safeDur,0.0,Math.max(0.0,safeDur-0.02));
}
export function resolveParryClipCandidates(evt){const dirIdx=Number.isInteger(evt?.dir)?(evt.dir&7):null;
const primaryOctant=dirIdx!==null?DIR_PARRY_CLIPS[dirIdx]:null;
const sx=Number(evt?.swipeX??(dirIdx!==null?DIR_VECTORS[dirIdx]?.x:0)??0);
const fallbackSlash=dirIdx!==null?DIR_ANIM_CLIPS[dirIdx]:'Slash_L2R';
const legacyParry=sx<-0.25?'Parry_Left':sx>0.25?'Parry_Right':'Parry_Deflect';
return primaryOctant
?[primaryOctant,legacyParry,'Parry_Deflect',fallbackSlash]
:[legacyParry,'Parry_Deflect',fallbackSlash];
}
function enchantmentTierSymbol(tierNum=0){if(tierNum<=0)return 'none';
return '+'.repeat(Math.min(4,tierNum));
}
export function resolveWeaponTrailElement(weaponOrId=null){if(!weaponOrId)return null;
let rawElem=null;
if(typeof weaponOrId==='string'){const trimmed=weaponOrId.trim();
if(!trimmed)return null;
const itemSpec=getEffectiveItemSpec(trimmed)||ITEMS_BY_ID[trimmed]||null;
if(itemSpec){rawElem=typeof itemSpec.element==='string'?itemSpec.element:itemSpec.element?.type||null;
}else{rawElem=trimmed;
}
}else if(typeof weaponOrId==='object'){rawElem=
typeof weaponOrId.element==='string'
?weaponOrId.element
:weaponOrId.element?.type||null;
}
if(!rawElem)return null;
const upper=String(rawElem).trim().toUpperCase();
if(upper==='VENOM')return 'POISON';
if(upper==='DRAIN')return 'DARK';
if(upper==='FIRE'||
upper==='ICE'||
upper==='SHOCK'||
upper==='POISON'||
upper==='LIGHT'||
upper==='DARK'
){return upper;
}
return null;
}
function resolveTrailPaletteKey(weaponSpec){if(!weaponSpec)return 'physical';
if(weaponSpec.id==='wpn_43')return 'relic';
if(weaponSpec.id==='wpn_20'||weaponSpec.id==='wpn_30')return 'rainbow';
const elemType=weaponSpec.element?.type?String(weaponSpec.element.type).toLowerCase():null;
if(elemType&&['fire','ice','shock','poison','light','dark','drain'].includes(elemType)){return elemType;
}
return 'physical';
}
function computeScaledRibbonSegment(base,tip,spanScale=1.0){const s=clamp(spanScale,0.72,1.36);
const outBase=Vec3.create(tip[0]+(base[0]-tip[0])*s,tip[1]+(base[1]-tip[1])*s,tip[2]+(base[2]-tip[2])*s
);
return[outBase,tip];
}
/** An actor holds a weapon in `slot` when an item is attached there or its body declares a baked-in weapon segment. */
export function actorHoldsWeapon(actor,slot='weapon'){if(!actor)return false;
if(typeof actor.hasWeaponSegment==='function')return actor.hasWeaponSegment(slot);
return Boolean(actor.attachments?.has?.(slot));
}
function getActorOffhandBladeSegmentWorld(actor,bladeLength=1.05){const outBase=Vec3.create();
const outTip=Vec3.create();
const offAtt=actor?.attachments?.get?.('offhand');
if(offAtt&&offAtt.hasWorldPose&&offAtt.worldMatrix){Vec3.transformMat4(outBase,[0,0.04,0],offAtt.worldMatrix);
Vec3.transformMat4(outTip,[0,0.04+bladeLength,0],offAtt.worldMatrix);
return[outBase,outTip];
}
// a body with a declared off-hand segment (asset.extras.weapons) and no item in that hand: the segment is the blade
if(actor?.parsed?.weaponDecl&&typeof actor.getDeclaredWeaponSegmentWorld==='function'&&actor.getDeclaredWeaponSegmentWorld('offhand',outBase,outTip)){return[outBase,outTip];
}
if(typeof actor?.resolveBoneNode==='function'&&typeof actor?._resolveLiveNodeWorldMatrix==='function'){const offNode=actor.resolveBoneNode('OffhandMountL',10);
const mat=actor._resolveLiveNodeWorldMatrix(offNode,actor._scratchMat);
Vec3.transformMat4(outBase,[0,0.04,0],mat);
Vec3.transformMat4(outTip,[0,0.04+bladeLength,0],mat);
return[outBase,outTip];
}
const p=actor?.position||[0,0,0];
Vec3.set(outBase,p[0]-0.35,p[1]+1.15,p[2]+0.25);
Vec3.set(outTip,p[0]-0.35,p[1]+1.15+bladeLength,p[2]+0.25);
return[outBase,outTip];
}
export function resolveExplorationSurfaceType(nodeId,zoneId=null){if(nodeId==='NODE_02'){return 'WOOD';
}
const resolvedZone=String(zoneId||CASTLE_NODES[nodeId]?.zone||'');
if(resolvedZone.startsWith('ZONE_D')){return 'DUNGEON';
}
return 'STONE';
}
function computeYawFacing(fromPos,faceTarget){if(!fromPos||!faceTarget)return 0;
const dx=faceTarget[0]-fromPos[0];
const dz=faceTarget[2]-fromPos[2];
if(Math.hypot(dx,dz)<1e-5)return 0;
return Math.atan2(dx,dz);
}
export class EbbGame{constructor({canvas=null,uiRoot=null,storageBackend=null,renderer=null,audio=null,gamepadProvider=null,rng=Math.random,}={}){this.canvas=canvas;
this.uiRoot=uiRoot;
this.rng=rng;
this.saveSystem=new SaveSystem(storageBackend);
this.settings=this.saveSystem.loadGlobalSettings();
this.activeSlotIndex=this.settings.activeSlotIndex??0;
this.slot=this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
syncSaveSlotState(this.slot);
this._loadCareerStatsForSlot(this.activeSlotIndex,this.slot);
this.audio=audio||new WebAudioMixer({musicVolume:this.settings.musicVolume,sfxVolume:this.settings.sfxVolume,voVolume:this.settings.voiceVolume,});
if(renderer){this.renderer=renderer;
}else if(canvas&&typeof canvas.getContext==='function'){try{this.renderer=new EbbRenderer(canvas,{maxDpr:2.0});
}catch{this.renderer=new HeadlessSceneRenderer(canvas.width||960,canvas.height||540);
}
}else{this.renderer=new HeadlessSceneRenderer(960,540);
}
this.ui=uiRoot
?new UIManager({root:uiRoot,audio:this.audio,saveSystem:this.saveSystem})
:null;
this.runeRecognizer=new MagicRuneRecognizer();
this.combatInput=new CombatInputController({viewportWidth:this._viewportWidth(),viewportHeight:this._viewportHeight(),dodgeSizeScale:this.settings.dodgeButtonScale,swipeSensitivity:this.settings.swipeSensitivity??1.0,});
this.activeInputMode='TOUCH';
this._lastWeaponTrailElement='DEFAULT';
this._gamepadExtraPrevBtns=new Map();
this._gamepadTitleMenuIndex=0;
this._gamepadExplorePathIndex=0;
this.gamepad=new GamepadController({gamepadProvider,stickDeadzone:this.settings.stickDeadzone,flickThreshold:this.settings.flickThreshold,rumbleEnabled:this.settings.rumbleEnabled??true,onAction:(act)=>this._handleGamepadAction(act),});
this._syncingUiAccessibility=false;
const uiInitialAcc=this.ui?.getAccessibilityOptions?.()||null;
const prefersReduceMotion=Boolean((uiRoot?.ownerDocument?.defaultView||globalThis.window)?.matchMedia?.('(prefers-reduced-motion: reduce)'
)?.matches
);
this.accessibilityAndInput={colorblindMode:String(this.settings.colorblindMode||uiInitialAcc?.colorblindMode||'NONE'
).toUpperCase(),reducedMotionScale:
this.settings.reducedMotionScale!==undefined
?Math.max(0.0,Math.min(1.0,Number(this.settings.reducedMotionScale)))
:uiInitialAcc?.reducedMotionScale!==undefined
?Math.max(0.0,Math.min(1.0,Number(uiInitialAcc.reducedMotionScale)))
:prefersReduceMotion
?0.0
:1.0,subtitleSize:String(this.settings.subtitleSize||uiInitialAcc?.subtitleSize||'STANDARD'
).toUpperCase(),stickDeadzone:this.gamepad.stickDeadzone,flickThreshold:this.gamepad.flickThreshold,rumbleEnabled:this.gamepad.rumbleEnabled,swipeSensitivity:this.combatInput.getSwipeSensitivity(),};
this.renderer?.setReducedMotionScale?.(this.accessibilityAndInput.reducedMotionScale);
if(this.ui){this.ui.setDodgeButtonScale(this.settings.dodgeButtonScale);
if(typeof this.ui.setAccessibilityOptions==='function'){const origSetUiAcc=this.ui.setAccessibilityOptions.bind(this.ui);
this.ui.setAccessibilityOptions=(opts={},meta={})=>{const prevFlag=this._syncingUiAccessibility;
this._syncingUiAccessibility=true;
try{const res=origSetUiAcc(opts,meta);
if(!prevFlag&&opts&&typeof opts==='object'){this.setAccessibilityAndInputOptions(opts,{fromUI:true});
}
return res;
}finally{this._syncingUiAccessibility=prevFlag;
}
};
}
this._bindUIActions();
this.setAccessibilityAndInputOptions(this.accessibilityAndInput,{persist:false});
}
this.sceneActors={arena:null,hero:null,foe:null,worldProps:[],//[{id,kind,position,radius,instance}]
};
this.phase='TITLE';// 'TITLE'|'CUTSCENE'|'EXPLORATION'|'COMBAT'|'STORE'|'MODAL'|'ARENA_PVP'
this.combatPaused=false;
this.combatFSM=null;
this.currentEncounterSpec=null;
this.rootVaultPhase=1;// 1=Bellman,2=the Cantor
this.postCutsceneCallback=null;
this.activeCutsceneCompiled=null;
this.cutsceneElapsedSec=0;
this._pendingEbbVow=null;
this.returnScreenAfterStore=UI_SCREENS.EXPLORATION;
this.storePortraitYawDeg=-22.0;// Heroic 3/4 right-58%Inventory/Store portrait yaw
this.storeZoomMode=STORE_ZOOM_MODES.HERO;// Default waist/mid-thigh-up portrait framing(`HERO`<->`FULL_BODY`)
this._storeZoomHandledByUiActionStamp=false;
this._lastStoreZoomChange=null;
this._lastImpactSubBoom=null;
this.survivorSession=null;
this.mpMatch=null;
this.mpUnlockedTiers=new Set([1]);
this.mpLobbyCountdownSec=0;
this.arenaFoeCtrl=null;
this.aiKnightCooldownSec=0.65;
this.aiKnightMagicCooldownSec=1.25;
this._arenaAiTelemetry={parriesAttempted:0,dodgesAttempted:0,blocksAttempted:0,magicCasts:0,comboHitsAttempted:0,guardProbesDeflected:0,};
this._lastPlayableFoeAction=null;
this._lastArenaPvpRoundResult=null;
this.combatPlayerAnchor=Vec3.create(0,0,1.025);
this.combatFoeAnchor=Vec3.create(0,0,-1.025);
this.playerLateralSpring=new SpringDamper1D(0,0.80,18.0);
this.playerLungeSpring=new SpringDamper1D(0,0.82,20.0);
this.playerLungeHoldSec=0;
this.playerLungePeakM=0.32;
this.playerBlockSkidHoldSec=0;
this.playerBlockSkidTargetM=-0.14;
this.hitstopTimerSec=0;
this._lastTelegraphGlint=null;
this._activeFoeTelegraph=null;
this._lastStrikeApexSync=null;
this._lastSpellCastVfx=null;
this._lastShieldBlockSkid=null;
this._lastParryMissedAngle=null;
this._lastComboCrescendo=null;
this._lastGiantDisarmSpectacle=null;
this._lastFoeFurySpecial=null;
this._lastDirectionalHitReact=null;
this._lastShieldDamageRatio=1.0;
this._lastClashTugTelemetry=null;
this._lastEbbAtmosphere=null;
this._lastBossIntroTaunt=null;
this._lastParryRiposte=null;
this._lastDodgeCounter=null;
this._lastElementalHitFeedback=null;
this._lastFoeDeathCollapse=null;
this._pendingDeathShockwaves=[];
this._deathShockwavesFired=[];
this._exploreFootstepAccumSec=0;
this._exploreFootstepIndex=0;
this._lastExplorationFootstep=null;
this._activeVantageId='entry';
this._activeGuidedWalk=null;
this._explorationHeroPos=null;
this._explorationHeroFaceTarget=null;
this._lastGuidedPoiArrival=null;
this._groundShockwavesTriggered=0;
this._pvpFoeTrailRemainSec=0;
this.foeLungeSpring=new SpringDamper1D(0,0.80,16.0);
this._pendingGearTransfer=null;//{mode:'UNSHEATHE'|'SHEATHE',remainSec:number}
this._storeTrailRemainSec=0;
this._pendingVictoryModal=null;//{remainSec:number,screenData:object}
this._lastDuelPerformanceReport=null;
this._transitionLock=false;
this._enterNodeSeq=0;
this._loadingIndicatorTimer=null;
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this._lastPrologueChampionCallout=null;
this._prologueEnrageTriggered=false;
this._prologueDisarmPendingSec=0;
this._forcePlayablePrologueEnrage=false;
this._lastPrologueEnrageBanner=null;
this._lastPrologueDisarmCallout=null;
this._cutsceneSkippedWebGLFrames=0;
this._propOcclusionRaycastRuns=0;
this._propOcclusionCacheHits=0;
this._arenaTriangleRayTests=0;
this._arenaTriangleIntersectionChecks=0;
this._stagedEbbVowNode=null;
this._mobileTelemetry={frameCount:0,accumSec:0,frameMsRing:[],emptySceneFrames:0,lastAssetLoadMs:0,errors:[],enabled:typeof globalThis.window!=='undefined'&&typeof globalThis.fetch==='function',};
this.playtestBot=null;
this._bootSearchParams=null;
this._portraitGuardActive=false;
this._orientationResizeTimer=null;
this._unbindOrientationListeners=null;
this._sceneContextRestores=0;
this._contextRestoreInFlight=null;
this._unbindContextRestored=
this.renderer?.onContextRestored?.(()=>this._handleWebGLContextRestored())||null;
this._unbindCanvasInput=null;
this._rafId=null;
this._lastFrameMs=null;
this._bindOrientationListeners();
this._syncOrientationAndResize({immediate:true});
if(canvas&&typeof canvas.addEventListener==='function'){this._bindViewportAnd3DPicking(canvas);
}
}
_resolveActiveWindow(){return(this.canvas?.ownerDocument?.defaultView||
this.uiRoot?.ownerDocument?.defaultView||
globalThis.window||
null
);
}
_isPortraitAllowed(){if(this._bootSearchParams instanceof URLSearchParams&&
this._bootSearchParams.get('allow_portrait')==='1'
){return true;
}
const win=this._resolveActiveWindow();
const rawSearch=win?.location?.search||globalThis.location?.search||'';
if(!rawSearch)return false;
try{return new URLSearchParams(String(rawSearch)).get('allow_portrait')==='1';
}catch{return String(rawSearch).includes('allow_portrait=1');
}
}
_isMobilePortraitViewport(){if(this._isPortraitAllowed())return false;
if(typeof globalThis.window==='undefined')return false;
const win=this._resolveActiveWindow();
if(!win)return false;
const w=Number(win.innerWidth)||this._viewportWidth();
const h=Number(win.innerHeight)||this._viewportHeight();
if(!(w>0&&h>0)||h<=w)return false;
const maxTouch=Number(win.navigator?.maxTouchPoints??globalThis.navigator?.maxTouchPoints??0
);
const isMobile=
Boolean(this.renderer?.isMobileFastPath)||
(maxTouch>0&&Math.min(w,h)<=950);
return isMobile;
}
_syncOrientationAndResize({immediate=false}={}){const wasPortrait=Boolean(this._portraitGuardActive);
const allowPortrait=this._isPortraitAllowed();
const isPortrait=this._isMobilePortraitViewport();
this._portraitGuardActive=isPortrait;
this.ui?.setPortraitGuardActive?.(isPortrait,{allowPortrait});
this.renderer?.setPortraitPaused?.(isPortrait);
if(this._orientationResizeTimer){clearTimeout(this._orientationResizeTimer);
this._orientationResizeTimer=null;
}
if(isPortrait){return{isPortrait:true,debounced:false};
}
const applyLandscapeResize=()=>{this._orientationResizeTimer=null;
if(this._isMobilePortraitViewport())return;
this.renderer?.resizeToDisplaySize?.({immediate:true});
this.combatInput?.setViewport?.(this._viewportWidth(),this._viewportHeight());
if(typeof globalThis.window!=='undefined'&&
(this.renderer?.instances?.size||0)>0&&
!this.renderer?._isContextLost
){this.renderer?.renderFrame?.(0);
}
};
if(immediate||typeof globalThis.window==='undefined'){applyLandscapeResize();
return{isPortrait:false,debounced:false};
}
if(wasPortrait&&
typeof globalThis.window!=='undefined'&&
(this.renderer?.instances?.size||0)>0&&
!this.renderer?._isContextLost
){this.renderer?.renderFrame?.(0);
}
this._orientationResizeTimer=setTimeout(applyLandscapeResize,120);
this._orientationResizeTimer?.unref?.();
return{isPortrait:false,debounced:true};
}
_bindOrientationListeners(){if(this._unbindOrientationListeners){this._unbindOrientationListeners();
this._unbindOrientationListeners=null;
}
const win=this._resolveActiveWindow();
if(!win||typeof win.addEventListener!=='function')return;
const onResizeOrRotate=()=>{this._syncOrientationAndResize({immediate:false});
};
win.addEventListener('resize',onResizeOrRotate);
win.addEventListener('orientationchange',onResizeOrRotate);
this._unbindOrientationListeners=()=>{win.removeEventListener?.('resize',onResizeOrRotate);
win.removeEventListener?.('orientationchange',onResizeOrRotate);
};
}
getContextRecoveryPromise(){return(this._contextRestoreInFlight||
this.renderer?.getContextRecoveryPromise?.()||
Promise.resolve()
);
}
async _handleWebGLContextRestored(){const prevInFlight=this._contextRestoreInFlight;
const runRestore=async()=>{if(prevInFlight){try{await prevInFlight;
}catch{}
}
this._sceneContextRestores=(this._sceneContextRestores||0)+1;
const savedPhase=this.phase;
const prevArenaUrl=this.sceneActors?.arena?.url||null;
const prevStoreLoadout=this.sceneActors?.hero?._spawnedEquippedIds
?{...this.sceneActors.hero._spawnedEquippedIds}
:null;
const prevHeroPos=this.sceneActors?.hero?.position
?[...this.sceneActors.hero.position]
:null;
const prevFoePos=this.sceneActors?.foe?.position
?[...this.sceneActors.foe.position]
:null;
const hadFoeBeforeLoss=Boolean(this.sceneActors?.foe);
const prevFoeUrl=String(this.sceneActors?.foe?.url||'');
const prevFoeMatch=prevFoeUrl.match(/(foe_\d+)\.glb/i);
const prevSceneFoeId=prevFoeMatch?prevFoeMatch[1].toLowerCase():null;
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this._prologueEnrageTriggered=false;
this._prologueDisarmPendingSec=0;
this._stagedEbbVowNode=null;
this.sceneActors={arena:null,hero:null,foe:null,worldProps:[],};
this.renderer?.clearScene?.();
if(savedPhase==='TITLE'){const titleNode=CASTLE_NODES.NODE_01;
this.renderer?._ensureZonePanoramaLoaded?.(this._resolveZoneSkyPanoramaUri('NODE_01'));
await this._prefetchUrlsParallel([titleNode.modelPath,...this._collectKnightLoadoutPaths(null),]);
this.renderer?.setZoneByNode?.('NODE_01');
this._syncEbbAtmosphere('NODE_01');
const arenaAsset=await this._safeLoadGLB(titleNode.modelPath);
this.sceneActors.arena=this.renderer.spawnInstance(arenaAsset);
await this.spawnEquippedKnight([0,0,0.8],null,[0,0,1.8]);
if(this.sceneActors.hero){this.sceneActors.hero.visible=true;
}
this.renderer.camera.setCombatAnchors([0,0,0.8],[0,0,-2.5]);
this.renderer.camera.setState(CAMERA_STATES.CHARACTER_TURNTABLE,{snap:true});
this.renderer.camera.update(0.001);
}else if(savedPhase==='STORE'){const storeNodeId=this.slot?.currentNodeId||'NODE_01';
const storeNode=CASTLE_NODES[storeNodeId]||CASTLE_NODES.NODE_01;
const previewOrSlotLoadout=
prevStoreLoadout||this.slot?.equipped||STARTER_LOADOUT;
await this._prefetchUrlsParallel([storeNode.modelPath,...this._collectKnightLoadoutPaths(previewOrSlotLoadout),]);
this.renderer?.setZoneByNode?.(storeNode.id);
this._syncEbbAtmosphere(storeNode.id);
const arenaAsset=await this._safeLoadGLB(storeNode.modelPath);
this.sceneActors.arena=this.renderer.spawnInstance(arenaAsset);
const useDedicatedStoreState=Boolean(CAMERA_STATES.STORE_PORTRAIT);
const portraitPos=useDedicatedStoreState?[0,8.0,0]:[0,0,0];
await this.spawnEquippedKnight(portraitPos,previewOrSlotLoadout,[portraitPos[0],portraitPos[1],portraitPos[2]+2.0]
);
const hero=this.sceneActors.hero;
if(hero){hero.visible=true;
hero._inStorePortraitStage=true;
hero.desiredIdleClip='Idle_Store_Portrait';
this._setKnightGearStowedOnBack(hero,false,{smoothTransferSec:0});
const yawRad=(this.storePortraitYawDeg*Math.PI)/ 180;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yawRad);
hero.setTransform(portraitPos,rot,1.0);
playBestClip(hero,['Idle_Store_Portrait','Idle_Exploration','Idle_Combat'],{loop:true,speed:0.75,restart:true,});
}
this.renderer?.setZonePalette?.('ZONE_STORE_STORM');
this.renderer?.setStoreZoomMode?.(this.storeZoomMode);
this.renderer.camera.setCombatAnchors(portraitPos,[portraitPos[0],portraitPos[1],portraitPos[2]+2.5]
);
if(useDedicatedStoreState){this.renderer.camera.setState(CAMERA_STATES.STORE_PORTRAIT,{snap:true});
}
this.renderer.camera.update(0.001);
}else{const isArenaMode=
savedPhase==='ARENA_PVP'||
Boolean(this.survivorSession)||
Boolean(this.mpMatch);
const matchedPrevNode=prevArenaUrl
?Object.values(CASTLE_NODES).find((n)=>n.modelPath===prevArenaUrl)
:null;
const targetNodeId=isArenaMode
?'ARENA_DRY_DOCK'
:(savedPhase==='CUTSCENE'&&matchedPrevNode?.id)||
this.slot?.currentNodeId||
'NODE_01';
const node=CASTLE_NODES[targetNodeId]||CASTLE_NODES.NODE_01;
const arenaModelPath=
savedPhase==='CUTSCENE'&&prevArenaUrl?prevArenaUrl:node.modelPath;
const isPrologue=node.id==='NODE_00'&&!this.slot?.prologueCompleted;
const knightLoadout=isPrologue
?PROLOGUE_LOADOUT
:(this.slot?.equipped||STARTER_LOADOUT);
const activeFoeId=
savedPhase==='EXPLORATION'
?(this.currentEncounterSpec?.foeId||null)
:savedPhase==='COMBAT'||savedPhase==='ARENA_PVP'
?(this.combatFSM?.foe?.id||
this.currentEncounterSpec?.foeId||
prevSceneFoeId||
null)
:hadFoeBeforeLoss
?(prevSceneFoeId||
this.combatFSM?.foe?.id||
this.currentEncounterSpec?.foeId||
null)
:null;
const prefetchUrls=[arenaModelPath,...this._collectKnightLoadoutPaths(knightLoadout),];
if(activeFoeId){prefetchUrls.push(...this._collectFoeLoadoutPaths(activeFoeId));
}
if(savedPhase==='EXPLORATION'){if(node.chest&&!(this.slot.currentRun?.openedChests||[]).includes(node.chest.id)){prefetchUrls.push(node.chest.type==='guarded_ornate'
?'assets/models/props/prop_chest_ornate.glb'
:'assets/models/props/prop_chest_wooden.glb'
);
}
if(node.id==='NODE_14A'&&!this.slot.tideDoorOpen){prefetchUrls.push('assets/models/props/prop_tide_lock.glb');
}
const pickups=this.slot.currentRun?.spawnedPickupsByNode?.[node.id]||[];
for(const p of pickups){if(p.collected)continue;
prefetchUrls.push(p.kind==='skeleton_key'||p.kind==='key'?'assets/models/props/prop_key_skeleton.glb':p.kind==='potion'
?'assets/models/props/prop_potion_vial.glb'
:'assets/models/props/prop_gold_bag.glb'
);
}
}
this.renderer?._ensureZonePanoramaLoaded?.(this._resolveZoneSkyPanoramaUri(node.id));
await this._prefetchUrlsParallel(prefetchUrls);
this.renderer?.setZoneByNode?.(node.id);
this._syncEbbAtmosphere(node.id);
await this._spawnArenaForNode(node.id,arenaModelPath);
if(savedPhase==='EXPLORATION'){const playerPos=node.encounter?.playerCombatPos||[0,0,1.8];
const foePos=node.encounter?.foeSpawnPos||[0,0,-2.2];
await this.spawnEquippedKnight(playerPos,knightLoadout,foePos);
if(activeFoeId){await this.spawnFoeActor(activeFoeId,foePos,0,playerPos);
}
await this._spawnNodeWorldProps(node);
this._updateExplorationKnightPose();
this._syncExplorationHUD();
}else if((savedPhase==='COMBAT'||savedPhase==='ARENA_PVP')&&this.combatFSM){const cam=this.renderer.camera;
const pFwd=cam?.playerForward||[0,0,-1];
const pRight=cam?.playerRight||[1,0,0];
const latOffset=this.playerLateralSpring?.value||0;
const pLunge=this.playerLungeSpring?.value||0;
const tLunge=this.foeLungeSpring?.value||0;
const spWorld=[this.combatPlayerAnchor[0]+pRight[0]*latOffset+pFwd[0]*pLunge,this.combatPlayerAnchor[1],this.combatPlayerAnchor[2]+pRight[2]*latOffset+pFwd[2]*pLunge,];
const tpWorld=[this.combatFoeAnchor[0]-pFwd[0]*tLunge,this.combatFoeAnchor[1],this.combatFoeAnchor[2]-pFwd[2]*tLunge,];
await this.spawnEquippedKnight(spWorld,knightLoadout,this.combatFoeAnchor);
if(this.sceneActors.hero){this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
}
if(activeFoeId){const disarmStage=this.combatFSM.foe?.disarmStage??0;
await this.spawnFoeActor(activeFoeId,tpWorld,disarmStage,this.combatPlayerAnchor
);
}
const fsmState=this.combatFSM.state;
if(fsmState===DUEL_STATES.SWORD_CLASH_QTE){playBestClip(this.sceneActors.hero,CLASH_STRAIN_CLIP_CANDIDATES,{loop:true,restart:true,});
playBestClip(this.sceneActors.foe,CLASH_STRAIN_CLIP_CANDIDATES,{loop:true,restart:true,});
}else if(fsmState===DUEL_STATES.BREAK_STUN_WINDOW||
fsmState===DUEL_STATES.STAB_OPPORTUNITY
){if(this.sceneActors.foe){this.sceneActors.foe.desiredIdleClip='Dizzy_Stun_Open';
playBestClip(this.sceneActors.foe,['Dizzy_Stun_Open','Parry_Staggered_Open'],{loop:true,restart:true,});
}
}else if(this.combatFSM.block?.held&&this.sceneActors.hero){this.sceneActors.hero.desiredIdleClip='Block_Idle';
playBestClip(this.sceneActors.hero,['Block_Idle','Idle_Combat'],{loop:true,restart:true,});
}
const liveShieldRatio=
this.combatFSM.player.shieldBroken||this.combatFSM.player.maxShieldHP<=0
?0.0
:clamp(this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP,0.0,1.0
);
this._lastShieldDamageRatio=liveShieldRatio;
this.renderer?.setShieldDamageRatio?.('hero',liveShieldRatio);
this._syncBossEnrageAura();
this._syncWeaponTrailElement(knightLoadout?.weapon||null);
if(savedPhase==='COMBAT'){this._syncCombatHUD();
}else if(this.mpMatch?.playerRole==='foe'){this._syncArenaFoeHUD();
}
}else{const defaultPlayerPos=node.encounter?.playerCombatPos||[0,0,1.8];
const defaultFoePos=node.encounter?.foeSpawnPos||[0,0,-2.2];
const pPos=prevHeroPos||defaultPlayerPos;
const tPos=prevFoePos||defaultFoePos;
await this.spawnEquippedKnight(pPos,knightLoadout,tPos);
if(this.sceneActors.hero){this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
}
if(activeFoeId){await this.spawnFoeActor(activeFoeId,tPos,0,pPos);
}
if(savedPhase==='CUTSCENE'&&this.activeCutsceneCompiled?.lines?.length){const lines=this.activeCutsceneCompiled.lines;
const beatIdx=Math.max(0,Math.min(lines.length-1,this._activeCutsceneBeatIndex>=0?this._activeCutsceneBeatIndex:0
)
);
const beat=lines[beatIdx];
if(beat){this._applyCutsceneBeat(beatIdx,beat);
}
}
}
}
this.phase=savedPhase;
if(this.renderer?._contextRecoveryPromise){this.renderer?.evictUnusedAssets?.();
this._lastFrameMs=null;
}else{this._finalizeSceneLoadAndWarmGPU();
this.renderer?.renderFrame?.(1 / 60);
}
return true;
};
const hasRendererRecoveryPromise=
typeof this.renderer?.getContextRecoveryPromise==='function';
const stagePromise=runRestore();
if(!hasRendererRecoveryPromise){const directFlight=stagePromise.finally(()=>{if(this._contextRestoreInFlight===directFlight){this._contextRestoreInFlight=null;
}
this._lastFrameMs=null;
});
this._contextRestoreInFlight=directFlight;
return directFlight;
}
const fullFlight=(async()=>{try{await stagePromise;
await Promise.resolve();
const rProm=this.renderer?.getContextRecoveryPromise?.();
if(rProm&&rProm!==fullFlight){await rProm;
}
}finally{if(this._contextRestoreInFlight===fullFlight){this._contextRestoreInFlight=null;
}
this._lastFrameMs=null;
}
})();
this._contextRestoreInFlight=fullFlight;
return stagePromise;
}
_viewportWidth(){return this.canvas?.clientWidth||this.canvas?.width||this.renderer.width||960;
}
_viewportHeight(){return this.canvas?.clientHeight||this.canvas?.height||this.renderer.height||540;
}
_careerStorageKey(slotIndex=this.activeSlotIndex){return `${CAREER_STATS_STORAGE_PREFIX}${slotIndex}`;
}
_loadCareerStatsForSlot(slotIndex=this.activeSlotIndex,slot=this.slot){let persisted=null;
try{const key=this._careerStorageKey(slotIndex);
const raw=
typeof this.saveSystem?._safeGetItem==='function'
?this.saveSystem._safeGetItem(key,`CAREER_${slotIndex}`)
:this.saveSystem?.storage?.getItem?.(key);
if(raw){persisted=migrateLegacyIdentityTokens(JSON.parse(raw));
}
}catch{}
const cur=slot?.careerStats&&typeof slot.careerStats==='object'?slot.careerStats:{};
const mergedRaw={foesSlain:Math.max(Number(persisted?.foesSlain||0),Number(cur.foesSlain||0)),flawlessVictories:Math.max(Number(persisted?.flawlessVictories??persisted?.flawlessDuels??0),Number(cur.flawlessVictories??cur.flawlessDuels??0)
),highestComboChain:Math.max(Number(persisted?.highestComboChain||0),Number(cur.highestComboChain||0)
),survivorBestWave:Math.max(Number(persisted?.survivorBestWave||0),Number(cur.survivorBestWave||0),Number(slot?.bestSurvivorWave||0)
),endingsUnlocked:[...(Array.isArray(persisted?.endingsUnlocked)?persisted.endingsUnlocked:[]),...(Array.isArray(cur.endingsUnlocked)?cur.endingsUnlocked:[]),],};
const normalized=normalizeCareerStats(mergedRaw,slot);
if(slot&&typeof slot==='object'){slot.careerStats=normalized;
}
return normalized;
}
_saveCareerStatsForSlot(slotIndex=this.activeSlotIndex,slot=this.slot){const normalized=normalizeCareerStats(slot?.careerStats,slot);
if(slot&&typeof slot==='object'){slot.careerStats=normalized;
}
try{const key=this._careerStorageKey(slotIndex);
const serialized=JSON.stringify(normalized);
if(typeof this.saveSystem?._safeSetItem==='function'){this.saveSystem._safeSetItem(key,serialized,`CAREER_${slotIndex}`);
}else{this.saveSystem?.storage?.setItem?.(key,serialized);
}
}catch{}
return normalized;
}
getCareerStats(){return this._loadCareerStatsForSlot(this.activeSlotIndex,this.slot);
}
_recordDuelCareerVictory(duelReport=null){const cs=this._loadCareerStatsForSlot(this.activeSlotIndex,this.slot);
cs.foesSlain+=1;
if(duelReport?.flawlessVictory){cs.flawlessVictories+=1;
cs.flawlessDuels=cs.flawlessVictories;
}
const maxChain=Math.max(Number(duelReport?.maxComboChain||0),Number(this.combatFSM?.metrics?.maxComboChain||0)
);
if(maxChain>cs.highestComboChain){cs.highestComboChain=maxChain;
}
if((this.slot?.bestSurvivorWave??0)>cs.survivorBestWave){cs.survivorBestWave=this.slot.bestSurvivorWave;
}
this.slot.careerStats=normalizeCareerStats(cs,this.slot);
return this.slot.careerStats;
}
_recordEndingUnlocked(endingCode){const cs=this._loadCareerStatsForSlot(this.activeSlotIndex,this.slot);
const up=String(endingCode||'').trim().toUpperCase();
const normCode=
up==='A'||up==='ENDING_TEND'
?'ENDING_TEND'
:up==='B'||up==='ENDING_BREAK'
?'ENDING_BREAK'
:up==='C'||up==='ENDING_ROOT'
?'ENDING_ROOT'
:null;
if(normCode&&!cs.endingsUnlocked.includes(normCode)){cs.endingsUnlocked=[...cs.endingsUnlocked,normCode];
}
this.slot.careerStats=normalizeCareerStats(cs,this.slot);
return this.slot.careerStats;
}
_persist(){syncSaveSlotState(this.slot);
this._saveCareerStatsForSlot(this.activeSlotIndex,this.slot);
this.saveSystem.saveSlot(this.activeSlotIndex,this.slot);
}
_notifyAchievements(newlyUnlocked=[]){if(!this.ui||!Array.isArray(newlyUnlocked))return;
for(const ach of newlyUnlocked){this.ui.showAchievementToast(ach.title,ach.points);
}
}
_getWorldEnchantmentTiers(){const totals=syncSaveSlotState(this.slot);
const helmEnch=totals.resolvedGear.helmet?.enchantment;
return{goldDropTier:helmEnch?.type==='goldDrop'?enchantmentTierSymbol(helmEnch.tier):'none',lifeDropTier:helmEnch?.type==='lifeDrop'?enchantmentTierSymbol(helmEnch.tier):'none',goldPlusTier:helmEnch?.type==='gold'?enchantmentTierSymbol(helmEnch.tier):'none',itemDropTier:helmEnch?.type==='itemDrop'?enchantmentTierSymbol(helmEnch.tier):'none',};
}
/* Arena for a node: the projected-panorama arena when assets/arenas/index.json maps the node to one, else the GLB
   at modelPath. `stillCurrent` lets a caller drop the result when a newer scene load has started meanwhile. */
async _spawnArenaForNode(nodeId,modelPath,stillCurrent=null){const node=CASTLE_NODES[nodeId];
if(node&&node.modelPath===modelPath&&typeof this.renderer.loadPanoArena==='function'){const standoff=resolveCombatStandoffPositions(nodeId);
const pano=await this.renderer.loadPanoArena(nodeId,{playerPos:standoff.playerPos,foePos:standoff.foePos,url:modelPath});
if(stillCurrent&&!stillCurrent()){if(pano)this.renderer.clearPanoArena?.();return null;}
if(pano){this.sceneActors.arena=pano;return pano;}}
else{this.renderer.clearPanoArena?.();}
const arenaAsset=await this._safeLoadGLB(modelPath);
if(stillCurrent&&!stillCurrent())return null;
this.sceneActors.arena=this.renderer.spawnInstance(arenaAsset);
return this.sceneActors.arena;}
/** Load a GLB or null on failure (no procedural stand-in): used for on-demand cast bodies so the caller can fall back to a precached model. */
async _loadGLBOrNull(path){try{return await this.renderer.loadGLBAsset(path);
}catch{return null;
}
}
/** The player character's body: Odalie Renn's cast body (public/js/data/hero_body.js) unless ?hero=0, else the equipped armour's knight body. */
_resolveHeroBodyPath(eq,armSpec){const armourPath=armSpec?.modelPath||`assets/models/equipment/hero_${eq?.armor || 'arm_01'}.glb`;
if(this._heroCastEnabled===true&&HERO_CAST_BODY?.modelPath)return{path:HERO_CAST_BODY.modelPath,cast:true,fallback:armourPath};
return{path:armourPath,cast:false,fallback:null};
}
async _safeLoadGLB(path){try{return await this.renderer.loadGLBAsset(path);
}catch{const fallbackParsed=createProceduralFallbackParsedGLB(path);
if(this.renderer.gl&&this.renderer.fallbackTextures){const uploaded=await uploadParsedGLB(this.renderer.gl,fallbackParsed,this.renderer.fallbackTextures
);
this.renderer.assetCache.set(path,uploaded);
return uploaded;
}
const headlessAsset={parsed:fallbackParsed,gpuMeshes:null,url:path};
this.renderer.assetCache.set(path,headlessAsset);
return headlessAsset;
}
}
async spawnEquippedKnight(position=[0,0,1.8],equippedOverride=null,faceTarget=null){if(this.sceneActors.hero){this.renderer.removeInstance(this.sceneActors.hero);
this.sceneActors.hero=null;
}
const eq=equippedOverride||this.slot.equipped||STARTER_LOADOUT;
const armSpec=getEffectiveItemSpec(eq.armor||'arm_01');
const wpnSpec=eq.weapon?getEffectiveItemSpec(eq.weapon):null;
const shdSpec=getEffectiveItemSpec(eq.shield||'shd_01');
const hlmSpec=getEffectiveItemSpec(eq.helmet||'hlm_01');
this._syncWeaponTrailElement(wpnSpec);
const heroBody=this._resolveHeroBodyPath(eq,armSpec);
const[bodyAssetRaw,wpnAsset,shdAsset,hlmAsset]=await Promise.all([heroBody.cast?this._loadGLBOrNull(heroBody.path):this._safeLoadGLB(heroBody.path),this._safeLoadGLB(wpnSpec?.modelPath||`assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`),this._safeLoadGLB(shdSpec?.modelPath||`assets/models/equipment/${eq.shield || 'shd_01'}.glb`),this._safeLoadGLB(hlmSpec?.modelPath||`assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`),]);
let armAsset=bodyAssetRaw;
let heroIsCast=heroBody.cast&&Boolean(bodyAssetRaw);
if(!armAsset)armAsset=await this._safeLoadGLB(heroBody.fallback||heroBody.path);
const hero=this.renderer.spawnInstance(armAsset);
hero._castBody=heroIsCast;
hero._wearsHelmet=!heroIsCast||HERO_CAST_BODY?.wearsHelmet!==false;
const resolvedTarget=
faceTarget||
(this.phase==='TITLE'||this.phase==='STORE'
?[position[0],position[1],position[2]+1.0]
:[0,0,-2.2]);
const yaw=computeYawFacing(position,resolvedTarget);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
hero.setTransform(position,rot,1.0);
hero.visible=true;
const wpnInst=new GLTFInstance(wpnAsset);
const shdInst=new GLTFInstance(shdAsset);
const hlmInst=new GLTFInstance(hlmAsset);
this._cacheOrigRootPose(wpnInst);
this._cacheOrigRootPose(shdInst);
hero.attachEquipment('weapon',wpnInst);
hero.attachEquipment('shield',shdInst);
if(hero._wearsHelmet)hero.attachEquipment('helmet',hlmInst);
hero._gearStowedOnBack=false;
hero._inStorePortraitStage=false;
hero._spawnedEquippedIds={armor:eq.armor||'arm_01',weapon:eq.weapon||'wpn_01',shield:eq.shield||'shd_01',helmet:eq.helmet||'hlm_01',ring:eq.ring||null,};
if(this.phase==='EXPLORATION'){hero.desiredIdleClip='Idle_Exploration';
this._setKnightGearStowedOnBack(hero,true);
playBestClip(hero,['Idle_Exploration','Idle_Combat']);
}else{hero.desiredIdleClip='Idle_Combat';
playBestClip(hero,['Idle_Combat']);
}
this.sceneActors.hero=hero;
return hero;
}
_cacheOrigRootPose(inst){if(!inst||inst._origRootPoses)return;
inst._origRootPoses=inst.parsed.nodes.map((nd)=>({t:new Float32Array(nd.translation),r:new Float32Array(nd.rotation),}));
}
_setKnightGearStowedOnBack(hero,stowed,{smoothTransferSec=0}={}){if(!hero)return;
const wpnAtt=hero.attachments.get('weapon');
const shdAtt=hero.attachments.get('shield');
const chestNodeIdx=
hero.nodeNameMap?.get('ChestMount')??
hero.nodeNameMap?.get('Chest')??
hero.nodeNameMap?.get('spine_03')??
hero.nodeNameMap?.get('spine_02')??
hero.resolveBoneNode('ChestMount',3);
if(wpnAtt?.instance){const wInst=wpnAtt.instance;
this._cacheOrigRootPose(wInst);
for(let i=0;i<wInst.parsed.nodes.length;i+=1){const nd=wInst.parsed.nodes[i];
const orig=wInst._origRootPoses[i];
if(nd.parent<0&&stowed){Vec3.set(wInst.localTranslations[i],-0.14,0.28,-0.232);
Quat.setAxisAngle(wInst.localRotations[i],[0,0,1],-2.52);
nd._animDirty=true;
}else if(orig){Vec3.copy(wInst.localTranslations[i],orig.t);
Quat.copy(wInst.localRotations[i],orig.r);
nd._animDirty=true;
}
}
wInst.updateMatrices();
hero.attachEquipment('weapon',wInst,stowed?chestNodeIdx:null,{smoothTransferSec});
}
if(shdAtt?.instance){const sInst=shdAtt.instance;
this._cacheOrigRootPose(sInst);
const rotY180=Quat.setAxisAngle(Quat.create(),[0,1,0],Math.PI);
const tiltBack=Quat.setAxisAngle(Quat.create(),[1,0,0],-0.10);
const backShieldRot=Quat.multiply(Quat.create(),rotY180,tiltBack);
for(let i=0;i<sInst.parsed.nodes.length;i+=1){const nd=sInst.parsed.nodes[i];
const orig=sInst._origRootPoses[i];
if(nd.parent<0&&stowed){Vec3.set(sInst.localTranslations[i],0.02,0.12,-0.272);
Quat.copy(sInst.localRotations[i],backShieldRot);
nd._animDirty=true;
}else if(orig){Vec3.copy(sInst.localTranslations[i],orig.t);
Quat.copy(sInst.localRotations[i],orig.r);
nd._animDirty=true;
}
}
sInst.updateMatrices();
hero.attachEquipment('shield',sInst,stowed?chestNodeIdx:null,{smoothTransferSec});
}
hero._gearStowedOnBack=Boolean(stowed);
hero.updateMatrices();
}
_flushPendingGearTransfer({immediate=false}={}){if(!this._pendingGearTransfer)return;
const{mode}=this._pendingGearTransfer;
this._pendingGearTransfer=null;
const hero=this.sceneActors.hero;
if(!hero)return;
const transferSec=immediate?0:0.16;
if(mode==='UNSHEATHE'){this._setKnightGearStowedOnBack(hero,false,{smoothTransferSec:transferSec});
this.renderer?.vfx?.clearTrail?.('player_sword');
const eqWpnId=this.slot.equipped?.weapon||'wpn_01';
this.audio.playSFX('ui_equip_weapon');
this._playWeaponSwingAudio(ITEMS_BY_ID[eqWpnId]||eqWpnId,{weaponId:eqWpnId});
this._storeTrailRemainSec=Math.max(this._storeTrailRemainSec,0.38);
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.22);
}else if(mode==='SHEATHE'){this._setKnightGearStowedOnBack(hero,true,{smoothTransferSec:transferSec});
this.audio.playSFX('ui_equip_weapon',{pitchScale:0.92,volume:0.85});
}
}
_playWeaponSwingAudio(weaponItem,opts={}){if(typeof this.audio?.playWeaponSwing==='function'){return this.audio.playWeaponSwing(weaponItem,opts);
}
return this.audio?.playSFX?.('slash_whoosh',opts);
}
_playWeaponHitAudio(weaponItem,opts={}){if(typeof this.audio?.playWeaponHit==='function'){return this.audio.playWeaponHit(weaponItem,opts);
}
return this.audio?.playSFX?.(opts.finisherCue||'hit_flesh_armor',opts);
}
_playFoeSwingAudio(foeSpec,opts={}){if(typeof this.audio?.playFoeSwing==='function'){return this.audio.playFoeSwing(foeSpec,opts);
}
return this.audio?.playSFX?.(opts.isHeavy?'foe_whoosh_heavy':'foe_whoosh_light',opts);
}
_playFoeHitPlayerAudio(foeSpec,opts={}){if(typeof this.audio?.playFoeHitPlayer==='function'){return this.audio.playFoeHitPlayer(foeSpec,opts);
}
return this.audio?.playSFX?.('hit_flesh_armor',opts);
}
_flushPendingVictoryModal(){if(!this._pendingVictoryModal)return;
const{screenData}=this._pendingVictoryModal;
this._pendingVictoryModal=null;
this.phase='MODAL';
if(this.ui){this.ui.showScreen(UI_SCREENS.VICTORY,screenData);
}
}
get isGuidedWalking(){return Boolean(this._activeGuidedWalk);
}
getActiveVantageId(){return this._activeVantageId||'entry';
}
_getCurrentExplorationHeroPos(){if(Array.isArray(this._explorationHeroPos)&&this._explorationHeroPos.length===3){return[...this._explorationHeroPos];
}
if(this.phase==='EXPLORATION'&&this.sceneActors.hero?.position){return[this.sceneActors.hero.position[0],0.0,this.sceneActors.hero.position[2],];
}
const vp=resolveEntryVantageSpec(this.slot?.currentNodeId||'NODE_01');
return[...vp.heroPos];
}
_applyActiveVantageCamera(nodeId=this.slot?.currentNodeId||'NODE_01',{snap=true,keepPan=false}={}){const activeId=this._activeVantageId||'entry';
const node=CASTLE_NODES[nodeId]||CASTLE_NODES.NODE_01;
const matchedVp=
activeId!=='entry'
?(node.vantagePoints||[]).find((v)=>v.id===activeId)||null
:null;
const spec=matchedVp||resolveEntryVantageSpec(node.id);
this._activeVantageId=matchedVp?matchedVp.id:'entry';
this._explorationHeroPos=[...spec.heroPos];
const foePos=node.encounter?.foeSpawnPos||[0,0,-2.2];
this._explorationHeroFaceTarget=
this.currentEncounterSpec&&this._activeVantageId==='entry'
?[...foePos]
:[spec.cameraLookAt[0],0.0,spec.cameraLookAt[2]];
this.renderer.camera.setExplorationVantage(spec.cameraEye,spec.cameraLookAt,{snap,keepPan});
}
startGuidedPoiWalk({id,category=POI_CATEGORIES.VANTAGE,label='POINT OF INTEREST',targetPos=[0,0,-2.0],targetEye=null,targetLookAt=null,standoffPos=null,onArrive=null,}={}){if(this.phase!=='EXPLORATION')return null;
const cam=this.renderer.camera;
cam.update?.(0.0);
const startHeroPos=this._getCurrentExplorationHeroPos();
const startEye=[cam.eye[0],cam.eye[1],cam.eye[2]];
const startLookAt=[cam.target[0],cam.target[1],cam.target[2]];
const plan=buildGuidedPoiWalkPlan({nodeId:this.slot?.currentNodeId||'NODE_01',startHeroPos,startEye,startLookAt,poiCategory:category,targetPos,targetEye,targetLookAt,standoffPos,});
this._activeGuidedWalk={id:String(id||'poi'),category,label:String(label||'POINT OF INTEREST'),elapsedSec:0,durationSec:plan.durationSec,plan,onArrive,completed:false,};
this._explorePanPauseRemainingSec=0;
this.exploreSplineDurationSec=plan.durationSec;
this._exploreFootstepAccumSec=0.28;
cam.startGuidedExplorationWalk(plan.eyePoints,plan.lookPoints);
this._updateExplorationKnightPose();
this._syncExplorationHUD();
return this._activeGuidedWalk;
}
async completeGuidedPoiWalk(){const gw=this._activeGuidedWalk;
if(!gw||gw.completed)return null;
gw.completed=true;
this._activeGuidedWalk=null;
this._exploreFootstepAccumSec=0;
this._explorationHeroPos=[...gw.plan.endHeroPos];
this._explorationHeroFaceTarget=[...gw.plan.endFaceTarget];
this.renderer.camera.setExplorationVantage(gw.plan.endEye,gw.plan.endLookAt,{snap:true});
this._lastGuidedPoiArrival={id:gw.id,category:gw.category,label:gw.label,heroPos:[...gw.plan.endHeroPos],eye:[...gw.plan.endEye],lookAt:[...gw.plan.endLookAt],};
this._updateExplorationKnightPose();
this._syncExplorationHUD();
if(typeof gw.onArrive==='function'){return await gw.onArrive();
}
return this._lastGuidedPoiArrival;
}
_triggerGuidedLootWalkOrCollect(lootId,kind){if(this._activeGuidedWalk?.category===POI_CATEGORIES.LOOT&&this._activeGuidedWalk.id===lootId){return this.completeGuidedPoiWalk();
}
const propObj=this.sceneActors.worldProps.find((p)=>p.id===lootId);
if(!propObj||this.phase!=='EXPLORATION'){return this.handleCollectWorldLoot(lootId,kind);
}
const sPos=this._getCurrentExplorationHeroPos();
const dist=Math.hypot(propObj.position[0]-sPos[0],propObj.position[2]-sPos[2]);
if(dist<=0.65){return this.handleCollectWorldLoot(lootId,kind);
}
return this.startGuidedPoiWalk({id:lootId,category:POI_CATEGORIES.LOOT,label:propObj.label||'LOOT',targetPos:propObj.position,onArrive:()=>{this._activeVantageId=`loot:${lootId}`;
return this.handleCollectWorldLoot(lootId,kind);
},});
}
_updateExplorationKnightPose(){const hero=this.sceneActors.hero;
if(!hero||this.phase!=='EXPLORATION')return;
hero.visible=true;
if(!hero._gearStowedOnBack){this._setKnightGearStowedOnBack(hero,true);
}
const cam=this.renderer.camera;
const node=CASTLE_NODES[this.slot.currentNodeId]||CASTLE_NODES.NODE_01;
const foePos=node.encounter?.foeSpawnPos||[0,0,-2.2];
const gw=this._activeGuidedWalk;
if(gw&&gw.plan?.heroPoints?.length>=2){const uRaw=clamp(cam.railProgress,0,1);
const u=uRaw*uRaw*(3.0-2.0*uRaw);
const heroPos=evaluateCatmullRom3D(gw.plan.heroPoints,u);
this._explorationHeroPos=[...heroPos];
const sAhead=evaluateCatmullRom3D(gw.plan.heroPoints,Math.min(1.0,u+0.06));
const stepDist=Math.hypot(sAhead[0]-heroPos[0],sAhead[2]-heroPos[2]);
const faceTarget=
u<0.84&&stepDist>0.012
?[sAhead[0],0.0,sAhead[2]]
:gw.plan.endFaceTarget;
const yaw=computeYawFacing(heroPos,faceTarget);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
hero.setTransform(heroPos,rot,1.0);
playBestClip(hero,['Walk_Exploration','Idle_Exploration','Idle_Combat'],{loop:true,speed:1.05,restart:false}
);
return;
}
let baseEye=[0,1.70,2.2];
let baseLook=foePos;
if(cam.railPoints?.length>0&&typeof cam._evalCatmullSpline==='function'){baseEye=cam._evalCatmullSpline(cam.railPoints,cam.railProgress,Vec3.create());
if(cam.railLooks?.length>0){baseLook=cam._evalCatmullSpline(cam.railLooks,cam.railProgress,Vec3.create());
}
}
let heroPos;
let faceTarget;
if(!cam.isWalkingRail&&Array.isArray(this._explorationHeroPos)){heroPos=[...this._explorationHeroPos];
faceTarget=
this._explorationHeroFaceTarget||
(this.currentEncounterSpec?foePos:[baseLook[0],0,baseLook[2]]);
}else{const fwdX=baseLook[0]-baseEye[0];
const fwdZ=baseLook[2]-baseEye[2];
const fwdLen=Math.hypot(fwdX,fwdZ)||1.0;
const nx=fwdX / fwdLen;
const nz=fwdZ / fwdLen;
const rx=-nz;
const rz=nx;
heroPos=[baseEye[0]+nx*1.65-rx*0.46,0.0,baseEye[2]+nz*1.65-rz*0.46,];
this._explorationHeroPos=[...heroPos];
faceTarget=this.currentEncounterSpec?foePos:[baseLook[0],0,baseLook[2]];
}
const yaw=computeYawFacing(heroPos,faceTarget);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
hero.setTransform(heroPos,rot,1.0);
playBestClip(hero,cam.isWalkingRail
?['Walk_Exploration','Idle_Exploration','Idle_Combat']
:['Idle_Exploration','Idle_Combat'],{loop:true,speed:1.0,restart:false}
);
}
/** New-cast body (enemies_db castModelPath, installed by tools/character_contract/install_cast.py) unless ?cast=0; else the old model. */
_resolveFoeModelPath(dbFoe,foeId){if(this._castEnabled===true&&dbFoe?.castModelPath)return dbFoe.castModelPath;
return dbFoe?.modelPath||`assets/models/characters/${foeId}.glb`;
}
async _spawnAdditionalFoeInstance(foeId,position=[0,0,-2.2],disarmStage=0,faceTarget=[0,0,1.8]){const dbFoe=getFoeById(foeId)||getFoeById('foe_09');
let modelPath=this._resolveFoeModelPath(dbFoe,foeId);
let foeAsset=modelPath===dbFoe?.castModelPath?await this._loadGLBOrNull(modelPath):await this._safeLoadGLB(modelPath);
if(!foeAsset&&modelPath!==dbFoe?.modelPath&&dbFoe?.modelPath){modelPath=dbFoe.modelPath;
foeAsset=await this._safeLoadGLB(modelPath);
}
const foeInst=this.renderer.spawnInstance(foeAsset);
foeInst.foeId=foeId;
foeInst._castBody=Boolean(dbFoe?.castModelPath&&modelPath===dbFoe.castModelPath);
if(!foeInst.url)foeInst.url=foeAsset?.url||modelPath;
const yaw=computeYawFacing(position,faceTarget);
const rotFacePlayer=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
foeInst.setTransform(position,rotFacePlayer,1.0);
await this._syncFoeWeaponAttachment(foeInst,dbFoe,disarmStage);
playBestClip(foeInst,['Idle_Combat']);
return foeInst;
}
async spawnFoeActor(foeId,position=[0,0,-2.2],disarmStage=0,faceTarget=[0,0,1.8]){if(this.sceneActors.foe){this.renderer.removeInstance(this.sceneActors.foe);
this.sceneActors.foe=null;
}
const foeInst=await this._spawnAdditionalFoeInstance(foeId,position,disarmStage,faceTarget);
this.sceneActors.foe=foeInst;
return foeInst;
}
_syncWeaponTrailElement(weaponOrId=null){const elem=resolveWeaponTrailElement(weaponOrId);
const applied=this.renderer?.setWeaponTrailElement?.(elem);
this._lastWeaponTrailElement=applied||elem||'DEFAULT';
return this._lastWeaponTrailElement;
}
syncEquippedWeaponTrail(weaponIdOverride=undefined){const target=
weaponIdOverride!==undefined?weaponIdOverride:(this.slot?.equipped?.weapon||null);
return this._syncWeaponTrailElement(target);
}
get sharedRetargetFallbackCount(){return this.renderer?.sharedRetargetFallbackCount??0;}
getAnimationTelemetry(){return this.renderer?.getAnimationTelemetry?.()||{sharedRetargetFallbackCount:0,nativeClipsPlayedCount:0,sharedClipsLoaded:false};}
setAccessibilityAndInputOptions(patch={},{fromUI=false,persist=true}={}){if(!patch||typeof patch!=='object'){return this.getAccessibilityAndInputOptions();
}
if(patch.colorblindMode!==undefined){this.accessibilityAndInput.colorblindMode=String(patch.colorblindMode||'NONE')
.trim()
.toUpperCase();
}
if(patch.subtitleSize!==undefined){this.accessibilityAndInput.subtitleSize=
String(patch.subtitleSize||'STANDARD').trim().toUpperCase()==='LARGE'
?'LARGE'
:'STANDARD';
}
if(patch.reducedMotionScale!==undefined&&Number.isFinite(Number(patch.reducedMotionScale))){const clampedRm=Math.max(0.0,Math.min(1.0,Number(patch.reducedMotionScale)));
const appliedRm=this.renderer?.setReducedMotionScale?.(clampedRm);
this.accessibilityAndInput.reducedMotionScale=
typeof appliedRm==='number'&&Number.isFinite(appliedRm)?appliedRm:clampedRm;
}
const hasGamepadPatch=
patch.stickDeadzone!==undefined||
patch.flickThreshold!==undefined||
patch.rumbleEnabled!==undefined;
if(hasGamepadPatch&&this.gamepad){const dzCfg=this.gamepad.setDeadzone({stickDeadzone:patch.stickDeadzone,flickThreshold:patch.flickThreshold,rumbleEnabled:patch.rumbleEnabled,});
this.accessibilityAndInput.stickDeadzone=dzCfg.stickDeadzone;
this.accessibilityAndInput.flickThreshold=dzCfg.flickThreshold;
this.accessibilityAndInput.rumbleEnabled=dzCfg.rumbleEnabled;
}
if(patch.swipeSensitivity!==undefined&&this.combatInput){const appliedSens=this.combatInput.setSwipeSensitivity(patch.swipeSensitivity);
this.accessibilityAndInput.swipeSensitivity=appliedSens;
}
if(!fromUI&&!this._syncingUiAccessibility&&typeof this.ui?.setAccessibilityOptions==='function'){this._syncingUiAccessibility=true;
try{this.ui.setAccessibilityOptions({colorblindMode:this.accessibilityAndInput.colorblindMode,reducedMotionScale:this.accessibilityAndInput.reducedMotionScale,subtitleSize:this.accessibilityAndInput.subtitleSize,});
}finally{this._syncingUiAccessibility=false;
}
}
if(persist&&this.saveSystem?.saveGlobalSettings){this.settings={...this.saveSystem.saveGlobalSettings({...this.settings,...this.accessibilityAndInput,}),...this.accessibilityAndInput,};
}else{this.settings={...this.settings,...this.accessibilityAndInput,};
}
return this.getAccessibilityAndInputOptions();
}
setAccessibilityOptions(patch={}){return this.setAccessibilityAndInputOptions(patch);
}
setInputComfortOptions(patch={}){return this.setAccessibilityAndInputOptions(patch);
}
getAccessibilityAndInputOptions(){return{...this.accessibilityAndInput,reducedMotionScale:
this.renderer?.getReducedMotionScale?.()??this.accessibilityAndInput.reducedMotionScale,stickDeadzone:this.gamepad?.stickDeadzone??this.accessibilityAndInput.stickDeadzone,flickThreshold:this.gamepad?.flickThreshold??this.accessibilityAndInput.flickThreshold,rumbleEnabled:this.gamepad?.rumbleEnabled??this.accessibilityAndInput.rumbleEnabled,swipeSensitivity:
this.combatInput?.getSwipeSensitivity?.()??this.accessibilityAndInput.swipeSensitivity,};
}
getGiantWeaponStage(){if(this.combatFSM)return this.combatFSM.getGiantWeaponStage();
return this._lastGiantWeaponStage||GIANT_WEAPON_STAGES.CLUB;
}
getLastDuelPerformanceReport(){if(this._lastDuelPerformanceReport){return this._lastDuelPerformanceReport;
}
if(this.combatFSM&&typeof this.combatFSM.getDuelPerformanceReport==='function'){return this.combatFSM.getDuelPerformanceReport();
}
return null;
}
/** Disarm on a body whose weapon cannot leave its hand (asset.extras.weapons.disarm "stagger"): the foe reels, nothing drops. */
_presentBodyWeaponDisarm(foeInst,dbFoe,stage,mode='stagger'){this._lastWeaponDisarmPresentation={foeId:dbFoe?.id||null,stage,mode,droppedMesh:false};
if(mode==='stagger'&&foeInst){playBestClip(foeInst,['Dizzy_Stun_Open','Shield_Break_Stagger','Hit_React_Heavy','Hit_React'],{loop:false,speed:1.0,restart:true});
}
return this._lastWeaponDisarmPresentation;
}
async _syncFoeWeaponAttachment(foeInst,dbFoe,disarmStage=0){if(!foeInst||!dbFoe)return;
// new-cast bodies wear their own costume (no shield / helmet items). Their weapon follows asset.extras.weapons:
// mesh "baked" = the weapon is part of the body (no item; a disarm staggers instead of dropping a mesh),
// mesh "item" (or no declaration) = the fighter's enemies_db weapon item, laid along the declared segment by attachEquipment.
if(foeInst._castBody){foeInst.attachEquipment?.('shield',null);foeInst.attachEquipment?.('helmet',null);
const pres=foeInst.getWeaponPresentation?.()||{mesh:null,disarm:'drop'};
if(pres.mesh==='baked'){foeInst.attachEquipment?.('weapon',null);foeInst.attachEquipment?.('offhand',null);
if(dbFoe.rigClass==='RIG_D_GIANT'&&dbFoe.id!=='foe_25'){const weaponStage=getGiantWeaponStage(disarmStage);
this._lastGiantWeaponStage=weaponStage;
this.renderer?.setFoeWeaponStage?.(weaponStage);
}
if(disarmStage>0)this._presentBodyWeaponDisarm(foeInst,dbFoe,disarmStage,pres.disarm);
return;
}
}
if(dbFoe.rigClass==='RIG_D_GIANT'&&dbFoe.id!=='foe_25'){const weaponStage=getGiantWeaponStage(disarmStage);
this._lastGiantWeaponStage=weaponStage;
this.renderer?.setFoeWeaponStage?.(weaponStage);
if(disarmStage===0){const wpnId=dbFoe.equipment?.weaponId||'wpn_giant_club';
const wpnPath=ITEMS_BY_ID[wpnId]?.modelPath||`assets/models/equipment/${wpnId}.glb`;
const wpnAsset=await this._safeLoadGLB(wpnPath);
foeInst.attachEquipment('weapon',new GLTFInstance(wpnAsset));
}else if(disarmStage===1){const stage1Prop=dbFoe.id==='foe_24'?'wpn_giant_pillar':'wpn_giant_trunk';
const trunkAsset=await this._safeLoadGLB(`assets/models/equipment/${stage1Prop}.glb`);
foeInst.attachEquipment('weapon',new GLTFInstance(trunkAsset));
}else{foeInst.attachEquipment('weapon',null);
}
if(disarmStage>0)this._lastWeaponDisarmPresentation={foeId:dbFoe.id,stage:disarmStage,mode:'drop',droppedMesh:true};
return;
}
if(dbFoe.rigClass==='RIG_D_GIANT'&&dbFoe.id==='foe_25'){this._lastGiantWeaponStage=GIANT_WEAPON_STAGES.CLUB;
this.renderer?.setFoeWeaponStage?.(GIANT_WEAPON_STAGES.CLUB);
}
if(dbFoe.rigClass==='RIG_C_DUAL'){const mainWpnId=dbFoe.equipment?.weaponId||'wpn_05';
const offWpnId=dbFoe.equipment?.offhandWeaponId||mainWpnId;
const mainPath=ITEMS_BY_ID[mainWpnId]?.modelPath||`assets/models/equipment/${mainWpnId}.glb`;
const offPath=ITEMS_BY_ID[offWpnId]?.modelPath||`assets/models/equipment/${offWpnId}.glb`;
const[mainAsset,offAsset]=await Promise.all([this._safeLoadGLB(mainPath),this._safeLoadGLB(offPath),]);
foeInst.attachEquipment('weapon',new GLTFInstance(mainAsset));
foeInst.attachEquipment('offhand',new GLTFInstance(offAsset));
return;
}
const wpnId=dbFoe.equipment?.weaponId;
if(wpnId&&ITEMS_BY_ID[wpnId]){const wpnAsset=await this._safeLoadGLB(ITEMS_BY_ID[wpnId].modelPath);
foeInst.attachEquipment('weapon',new GLTFInstance(wpnAsset));
}
const shdId=dbFoe.equipment?.shieldId;
if(shdId&&ITEMS_BY_ID[shdId]){const shdAsset=await this._safeLoadGLB(ITEMS_BY_ID[shdId].modelPath);
foeInst.attachEquipment('shield',new GLTFInstance(shdAsset));
}
}
async boot({searchParams=null}={}){const params=searchParams instanceof URLSearchParams
?searchParams
:new URLSearchParams(typeof searchParams==='string'
?searchParams
:(globalThis.location?.search||'')
);
this._bootSearchParams=params;
/* new-cast bodies (enemies_db castModelPath) are the default; ?cast=0 (or settings.castBodies === false) keeps the old models. Weapons on cast bodies follow asset.extras.weapons (see _syncFoeWeaponAttachment). */this._castEnabled=params.get('cast')!=='0'&&this.settings?.castBodies!==false;this._heroCastEnabled=params.get('hero')!=='0'&&this.settings?.heroCastBody!==false;
// Secret Spring Tide route: the prologue is unloseable unless the player arms the
// old 'die to the Reeve' secret with ?springtide=1 (or settings.secretSpringTideRoute).
this._springTideRouteArmed=params.get('springtide')==='1'||this.settings?.secretSpringTideRoute===true;
this._syncOrientationAndResize({immediate:true});
const autostart=(params.get('autostart')||'').toLowerCase();
const skipSplash=params.get('skip_splash')==='1'||Boolean(autostart);
const botParamEarly=(params.get('bot')||'').toLowerCase();
const isAutomatedRun=
Boolean(botParamEarly)||
params.get('zeta')==='1'||
params.get('playtest_bot')==='1'||
params.get('human_latency')!==null||
params.get('skip_install')==='1';
const packStatus=await deviceAssetStore.init();
if(params.get('install')==='1'){await this.installGameOnDevice({showOverlay:true});
}else if(this.renderer?.isMobileFastPath&&
packStatus.supported&&
!packStatus.isFullyInstalled&&
!isAutomatedRun&&
!autostart
){await this.installGameOnDevice({showOverlay:true,allowContinueInBackground:true});
}
if(params.get('fresh')==='1'){this.slot=this.saveSystem.saveSlot(this.activeSlotIndex,this._freshPrologueSlot());
this.slot.careerStats=normalizeCareerStats({},this.slot);
this._saveCareerStatsForSlot(this.activeSlotIndex,this.slot);
}
if(!autostart){await this.enterTitleScreen({skipSplash});
}else if(autostart==='prologue'){this.slot=this.saveSystem.saveSlot(this.activeSlotIndex,this._freshPrologueSlot());
this.slot.careerStats=normalizeCareerStats({},this.slot);
this._saveCareerStatsForSlot(this.activeSlotIndex,this.slot);
await this.enterNode('NODE_00',{autoEngage:true,skipIntro:true});
}else if(autostart==='combat'){if(!this.slot.prologueCompleted){completePrologueNormal(this.slot,this._getWorldEnchantmentTiers());
}
if(!this.slot.equipped?.ring){grantFreeItemDrop(this.slot,'rng_05');// Four-Winds Knot(Fire 1,Ice 1,Shock 1)
equipItem(this.slot,'rng_05');
}
this._persist();
await this.enterNode('NODE_01',{autoEngage:true,skipIntro:true});
}else if(autostart==='throne'){this._grantDebugEndgameKit({withRelic:false});
this.slot.currentNodeId='NODE_11';
await this.enterNode('NODE_11',{autoEngage:true,skipIntro:true});
}else if(autostart==='root_vault'){this._grantDebugEndgameKit({withRelic:true});
this.slot.tideDoorOpen=true;
this.slot.throatBossesCleared={tallywife:true,windlass:true,briner:true};
this.slot.currentNodeId='NODE_18';
await this.enterNode('NODE_18',{autoEngage:true,skipIntro:true});
}else if(autostart==='store'){if(!this.slot.prologueCompleted){completePrologueNormal(this.slot,this._getWorldEnchantmentTiers());
}
this.slot.gold=Math.max(this.slot.gold,600_000);
this.slot.defeatedKeeper=true;
this.slot.relicStoreUnlocked=true;
this.slot.unlockFlags.defeatedKeeper=true;
this._persist();
await this.enterNode('NODE_01',{autoEngage:false,skipWalk:true});
await this.openCharacterStore();
}else if(autostart==='survivor'){await this.startSurvivorMode();
}else if(autostart==='pvp'){await this.startMultiplayerMode({autoStartRoundAsFoe:true});
}else{await this.enterTitleScreen({skipSplash});
}
if(typeof globalThis.window!=='undefined'){globalThis.window.__EB_GAME__=this;
}
const rawHumanLatency=params.get('human_latency');
const parsedHumanLatencyMs=
rawHumanLatency!==null&&rawHumanLatency!==''
?Math.max(0,Number(rawHumanLatency)||0)
:0;
const botParam=(params.get('bot')||'').toLowerCase();
const zetaMode=
botParam==='zeta'||botParam==='moss-zeta'||params.get('zeta')==='1';
const botMode=
!zetaMode&&
(botParam==='human'||
params.get('playtest_bot')==='1'||
rawHumanLatency!==null);
if(zetaMode){const{MossZetaRealtimeHarness}=await import('./qa/moss_zeta_realtime_harness.js');
this.zetaHarness=new MossZetaRealtimeHarness(this,{actionWindowMs:200,perceptualDelayMs:rawHumanLatency!==null?Math.max(250,parsedHumanLatencyMs):250,});
this.zetaHarness.start();
}else if(botMode){const rawInputParam=String(params.get('input')||params.get('bot_input')||''
).toUpperCase();
const inputProfile=rawInputParam==='GAMEPAD'?'GAMEPAD':'TOUCH';
const{HumanPlaytestBot}=await import('./qa/human_playtest_bot.js');
this.playtestBot=new HumanPlaytestBot(this,{mountHUD:true,humanLatencyMs:parsedHumanLatencyMs,inputProfile,});
this.playtestBot.start();
}else{this.ui?.updateZetaRealtimeOverlay?.(null);
this.ui?.updateZetaOverlay?.(null);
}
this.startLoop();
return this;
}
_freshPrologueSlot(){this.saveSystem.deleteSlot(this.activeSlotIndex);
if(typeof this.saveSystem?._safeRemoveItem==='function'){this.saveSystem._safeRemoveItem(this._careerStorageKey(this.activeSlotIndex),`CAREER_${this.activeSlotIndex}`
);
}else{this.saveSystem?.storage?.removeItem?.(this._careerStorageKey(this.activeSlotIndex));
}
const s=this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
syncSaveSlotState(s);
s.careerStats=normalizeCareerStats({},s);
return s;
}
_grantDebugEndgameKit({withRelic=false}={}){if(!this.slot.prologueCompleted){completePrologueNormal(this.slot,this._getWorldEnchantmentTiers());
}
const items=['wpn_10','shd_14','hlm_18','arm_06','rng_13'];
if(withRelic)items.push('wpn_43','shd_25','rng_17','wpn_44');
for(const id of items){grantFreeItemDrop(this.slot,id);
}
equipItem(this.slot,withRelic?'wpn_43':'wpn_10');
equipItem(this.slot,withRelic?'shd_25':'shd_14');
equipItem(this.slot,'hlm_18');
equipItem(this.slot,'arm_06',{fullHealOnArmorChange:true});
equipItem(this.slot,'rng_13');
this.slot.allocatedStats.health=Math.max(this.slot.allocatedStats.health,25);
this.slot.allocatedStats.attack=Math.max(this.slot.allocatedStats.attack,35);
const totals=syncSaveSlotState(this.slot);
this.slot.currentHP=totals.maxHP;
this._persist();
}
_syncEbbAtmosphere(nodeId=null){const targetNodeId=nodeId||this.slot?.currentNodeId||'NODE_01';
const node=CASTLE_NODES[targetNodeId]||CASTLE_NODES.NODE_01;
const zoneId=node?.zone||'ZONE_A_EXTERIOR';
const isPrologue=targetNodeId==='NODE_00'&&!this.slot?.prologueCompleted;
const effectiveEbb=isPrologue?0:(this.slot?.ebb??1);
this._lastEbbAtmosphere={ebb:effectiveEbb,zone:zoneId,nodeId:targetNodeId,};
this.renderer?.setEbbAtmosphere?.(effectiveEbb,zoneId);
return this._lastEbbAtmosphere;
}
_collectKnightLoadoutPaths(equippedOverride=null){const eq=equippedOverride||this.slot?.equipped||STARTER_LOADOUT;
const armSpec=getEffectiveItemSpec(eq.armor||'arm_01');
const wpnSpec=eq.weapon?getEffectiveItemSpec(eq.weapon):null;
const shdSpec=getEffectiveItemSpec(eq.shield||'shd_01');
const hlmSpec=getEffectiveItemSpec(eq.helmet||'hlm_01');
return[armSpec?.modelPath||`assets/models/equipment/hero_${eq.armor || 'arm_01'}.glb`,wpnSpec?.modelPath||`assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`,shdSpec?.modelPath||`assets/models/equipment/${eq.shield || 'shd_01'}.glb`,hlmSpec?.modelPath||`assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`,];
}
_collectFoeLoadoutPaths(foeId){if(!foeId)return[];
const dbFoe=getFoeById(foeId)||getFoeById('foe_09');
const urls=[this._resolveFoeModelPath(dbFoe,foeId)];
const eq=dbFoe?.equipment||{};
for(const itemId of[eq.weaponId,eq.offhandWeaponId,eq.shieldId]){if(!itemId)continue;
const spec=getEffectiveItemSpec(itemId)||ITEMS_BY_ID[itemId];
if(spec?.modelPath)urls.push(spec.modelPath);
}
return urls;
}
_resolveZoneSkyPanoramaUri(nodeId='NODE_01'){const zone=String(CASTLE_NODES[nodeId]?.zone||'ZONE_A');
if(zone.startsWith('ZONE_C'))return 'assets/textures/sky_throne_golden.webp';
if(zone.startsWith('ZONE_D'))return 'assets/textures/sky_root_cavern.webp';
return 'assets/textures/sky_storm_cliffs.webp';
}
_nextLoadingTip(){const tips=['Swipe directly opposite a Wrecker weapon swing to trigger a Parry Break.','Drag horizontally across any room to scan for Gold Bags, Potions, and Chests.','Master every equipped Weapon, Shield, Helm, Armor, and Ring to earn Stat Points.','Hold Shield to absorb unparryable punches, or Dodge perpendicular to red Guard Crushes.',];
this._loadingTipIdx=((this._loadingTipIdx??-1)+1)%tips.length;
return tips[this._loadingTipIdx];
}
_driveLoadingScreen(visible,{title='THE STACK',subtitle='',progressPct=0,tip=null}={}){const immediate=Boolean(typeof globalThis.window==='undefined'||
this.playtestBot||
this.zetaHarness||
this.renderer?.headlessThree
);
if(!visible){this._activeLoadingTip=null;
this.ui?.setLoadingScreen?.({visible:false,title,subtitle,progressPct:100,immediate});
return;
}
if(!this._activeLoadingTip){this._activeLoadingTip=tip||this._nextLoadingTip();
}
this.ui?.setLoadingScreen?.({visible:true,title,subtitle,progressPct,tip:tip||this._activeLoadingTip,immediate,});
}
_setTransitionLoadingPill(visible,label='LOADING THE STACK...',{immediate=false}={}){const doc=this.uiRoot?.ownerDocument||globalThis.document;
if(!doc||!this.uiRoot||typeof doc.createElement!=='function')return;
let el=this.uiRoot.querySelector?.('[data-eb-loading-pill]');
if(!visible){if(this._loadingIndicatorTimer){clearTimeout(this._loadingIndicatorTimer);
this._loadingIndicatorTimer=null;
}
if(el)el.style.display='none';
return;
}
const showNow=()=>{if(!this.uiRoot)return;
let pill=this.uiRoot.querySelector?.('[data-eb-loading-pill]');
if(!pill){pill=doc.createElement('div');
pill.setAttribute('data-eb-loading-pill','true');
pill.style.cssText=
'position:fixed;right:18px;bottom:16px;z-index:9999;pointer-events:none;'+
'padding:6px 12px;border-radius:999px;background:rgba(6,10,18,0.86);'+
'border:1px solid rgba(234,193,90,0.65);color:#ffe28c;font-weight:800;'+
'font-size:11px;letter-spacing:0.08em;box-shadow:0 4px 16px rgba(0,0,0,0.55);';
this.uiRoot.appendChild(pill);
}
pill.textContent=label;
pill.style.display='block';
};
if(this._loadingIndicatorTimer){clearTimeout(this._loadingIndicatorTimer);
this._loadingIndicatorTimer=null;
}
if(immediate||(el&&el.style?.display==='block')){showNow();
return;
}
this._loadingIndicatorTimer=setTimeout(()=>{this._loadingIndicatorTimer=null;
showNow();
},160);
this._loadingIndicatorTimer?.unref?.();
}
async _yieldBrowserPaintFrame(){if(typeof globalThis.window==='undefined'||
!this.renderer?.useThreePipeline||
this.renderer?.headlessThree||
this.playtestBot||
this.zetaHarness
){return;
}
await new Promise((resolve)=>{let done=false;
const finish=()=>{if(!done){done=true;
resolve();
}
};
const timer=setTimeout(finish,20);
timer?.unref?.();
if(typeof globalThis.requestAnimationFrame==='function'){globalThis.requestAnimationFrame(()=>{clearTimeout(timer);
finish();
});
}else{clearTimeout(timer);
finish();
}
});
}
_finalizeSceneLoadAndWarmGPU(){this.renderer?.evictUnusedAssets?.();
this.renderer?.warmSceneGPU?.();
this._lastFrameMs=null;
}
async _finalizeSceneLoadAndWarmGPUAsync(opts={}){const retained=Array.isArray(opts?.includeHiddenActors)?opts.includeHiddenActors.filter(Boolean):[];
this.renderer?.evictUnusedAssets?.({extraRetainedInstances:retained});
if(typeof globalThis.window!=='undefined'&&
typeof this.renderer?.warmSceneGPUAsync==='function'
){await this.renderer.warmSceneGPUAsync(opts);
}else{this.renderer?.warmSceneGPU?.();
}
this._lastFrameMs=null;
}
async installGameOnDevice({concurrency=4,showOverlay=true,allowContinueInBackground=false,onProgress=null,}={}){const doc=this.uiRoot?.ownerDocument||globalThis.document;
let overlay=null;
let barFill=null;
let pctLabel=null;
let subLabel=null;
let bgBadge=null;
let continueEarlyResolve=null;
const ensureBgBadge=()=>{if(bgBadge||!doc||!this.uiRoot||typeof doc.createElement!=='function')return bgBadge;
bgBadge=doc.createElement('div');
bgBadge.setAttribute('data-eb-bg-install-pill','true');
bgBadge.style.cssText=
'position:fixed;left:16px;bottom:14px;z-index:9998;pointer-events:none;'+
'padding:6px 12px;border-radius:999px;background:rgba(6,10,18,0.88);'+
'border:1px solid rgba(94,231,255,0.6);color:#d9f7ff;font-weight:800;'+
'font-size:11px;letter-spacing:0.06em;box-shadow:0 4px 14px rgba(0,0,0,0.6);';
this.uiRoot.appendChild(bgBadge);
return bgBadge;
};
if(showOverlay&&doc&&this.uiRoot&&typeof doc.createElement==='function'){overlay=doc.createElement('div');
overlay.setAttribute('data-eb-device-installer','true');
overlay.style.cssText=
'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;'+
'background:radial-gradient(circle at 50% 38%, rgba(18,28,46,0.96), rgba(4,6,11,0.99));'+
'padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#f5ebd2;';
const card=doc.createElement('div');
card.style.cssText=
'width:min(520px,92vw);padding:24px 26px;border-radius:16px;'+
'background:linear-gradient(180deg, rgba(14,20,34,0.96), rgba(7,10,18,0.98));'+
'border:1.5px solid rgba(238,196,98,0.68);box-shadow:0 18px 50px rgba(0,0,0,0.82);text-align:center;';
const title=doc.createElement('div');
title.style.cssText=
'font-size:15px;font-weight:900;letter-spacing:0.14em;color:#ffe28c;margin-bottom:8px;';
title.textContent='INSTALLING EBBSWORN TO DEVICE';
subLabel=doc.createElement('div');
subLabel.style.cssText='font-size:12px;color:#b9c7dc;margin-bottom:16px;line-height:1.45;';
subLabel.textContent=
'Streaming gzip-compressed 3D Stack, Wreckers, Rigs & Skerrant VO onto local device flash so gameplay runs 100% on-device...';
const track=doc.createElement('div');
track.style.cssText=
'width:100%;height:12px;border-radius:999px;background:rgba(255,255,255,0.09);'+
'border:1px solid rgba(238,196,98,0.35);overflow:hidden;margin-bottom:10px;';
barFill=doc.createElement('div');
barFill.style.cssText=
'width:0%;height:100%;border-radius:999px;transition:width 80ms linear;'+
'background:linear-gradient(90deg,#d6a442,#ffe28c 55%,#5ee7ff);';
track.appendChild(barFill);
pctLabel=doc.createElement('div');
pctLabel.style.cssText='font-size:12px;font-weight:800;letter-spacing:0.05em;color:#e8f2ff;';
pctLabel.textContent='Connecting to asset stream...';
card.append(title,subLabel,track,pctLabel);
if(allowContinueInBackground){const skipBtn=doc.createElement('button');
skipBtn.type='button';
skipBtn.textContent='PLAY NOW (FINISH INSTALL IN CORNER)';
skipBtn.style.cssText=
'margin-top:14px;padding:8px 16px;border-radius:999px;cursor:pointer;'+
'background:rgba(255,255,255,0.07);border:1px solid rgba(238,196,98,0.45);'+
'color:#ffe28c;font-size:11px;font-weight:800;letter-spacing:0.08em;';
skipBtn.addEventListener('click',()=>{overlay?.remove?.();
overlay=null;
ensureBgBadge();
continueEarlyResolve?.();
});
card.appendChild(skipBtn);
}
overlay.appendChild(card);
this.uiRoot.appendChild(overlay);
}
const installPromise=deviceAssetStore.installFullPack({concurrency,onProgress:(p)=>{const curMb=((p.installedBytes||0)/(1024*1024)).toFixed(1);
const totMb=((p.totalBytes||0)/(1024*1024)).toFixed(1);
const speedStr=p.mbPerSec>0?` • ${p.mbPerSec} MB/s`:'';
if(barFill)barFill.style.width=`${p.percent || 0}%`;
if(pctLabel){pctLabel.textContent=
p.phase==='COMPLETE'
?`INSTALLED ON DEVICE ✓ (${totMb} MB • ${p.totalFiles} files)`
:`${curMb} / ${totMb} MB • ${p.percent}%${speedStr} (${p.installedFiles} / ${p.totalFiles} files)`;
}
if(!overlay&&bgBadge){if(p.phase==='COMPLETE'){bgBadge.textContent=`✓ 100% INSTALLED ON DEVICE (${totMb} MB)`;
setTimeout(()=>bgBadge?.remove?.(),3500);
}else{bgBadge.textContent=`⬇ ON-DEVICE INSTALL: ${p.percent}%${speedStr}`;
}
}
onProgress?.(p);
},});
try{if(allowContinueInBackground){const earlyPromise=new Promise((resolve)=>{continueEarlyResolve=resolve;
});
await Promise.race([installPromise,earlyPromise]);
}else{await installPromise;
}
}catch(err){if(subLabel){subLabel.textContent=`Continuing with hybrid cache (${String(err?.message || err)})`;
}
}finally{if(overlay){overlay.remove?.();
}
}
return deviceAssetStore.getStatus();
}
async _prefetchUrlsParallel(urls,{managePill=true}={}){const unique=[...new Set((urls||[]).filter(Boolean))];
if(unique.length===0)return;
const t0=typeof performance!=='undefined'?performance.now():Date.now();
if(managePill)this._setTransitionLoadingPill(true);
try{await Promise.all(unique.map((u)=>this._safeLoadGLB(u)));
}finally{const elapsed=(typeof performance!=='undefined'?performance.now():Date.now())-t0;
if(this._mobileTelemetry){this._mobileTelemetry.lastAssetLoadMs=+elapsed.toFixed(1);
}
if(managePill)this._setTransitionLoadingPill(false);
}
}
async enterTitleScreen({skipSplash=false}={}){const navSeq=++this._enterNodeSeq;
this._transitionLock=true;
this._driveLoadingScreen(true,{title:'EBBSWORN',subtitle:'SOUNDING THE CAUSEWAY',progressPct:0,});
try{this._closeAchievementsModal();
this._gamepadTitleMenuIndex=0;
this.renderer?._ensureZonePanoramaLoaded?.(this._resolveZoneSkyPanoramaUri('NODE_01'));
await this._prefetchUrlsParallel([CASTLE_NODES.NODE_01.modelPath,...this._collectKnightLoadoutPaths(null),]);
if(this._enterNodeSeq!==navSeq)return;
this._driveLoadingScreen(true,{title:'EBBSWORN',subtitle:'LAYING OUT OILSKIN & DECK',progressPct:45,});
this.phase='TITLE';
this.combatFSM=null;
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this._prologueEnrageTriggered=false;
this._prologueDisarmPendingSec=0;
this._stagedEbbVowNode=null;
this._syncWeaponTrailElement(null);
this.renderer.clearScene();
this.renderer.setZoneByNode('NODE_01');
this._syncEbbAtmosphere('NODE_01');
await this._spawnArenaForNode('NODE_01',CASTLE_NODES.NODE_01.modelPath);
// Title shot: Renn facing the camera on the right third with the Shingle and the Stack behind her, and
// the camera well back from her (inside the panorama arena's safe camera volume) so the wordmark sits over sky.
const titleHeroPos=TITLE_SHOT.heroPos;
await this.spawnEquippedKnight(titleHeroPos,null,TITLE_SHOT.heroFaces);
if(this.sceneActors.hero)this.sceneActors.hero.visible=true;
this.renderer.camera.setCombatAnchors(titleHeroPos,[0,0,-2.5]);
Vec3.copy(this.renderer.camera.cutsceneEye,TITLE_SHOT.eye);
Vec3.copy(this.renderer.camera.cutsceneTarget,TITLE_SHOT.target);
this.renderer.camera.cutsceneFov=TITLE_SHOT.fovDeg;
this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT,{snap:true});
this.renderer.camera.update(0.001);
this._driveLoadingScreen(true,{title:'EBBSWORN',subtitle:'TRIMMING THE LAMP',progressPct:85,});
await this._finalizeSceneLoadAndWarmGPUAsync();
this._driveLoadingScreen(false,{progressPct:100});
const unlockedCount=Object.keys(this.slot.unlockedAchievements||{}).length;
if(this.ui){this.ui.titleScreen.update({activeSlot:this.activeSlotIndex+1,ebb:this.slot.ebb||1,level:this.slot.level||1,ngPlusCycle:this.slot.ngPlusCycle||0,hasSave:Boolean(this.slot.prologueCompleted),unlockedAchievementCount:unlockedCount,totalAchievements:ALL_ACHIEVEMENT_IDS.length,});
this.ui.showScreen(UI_SCREENS.TITLE,{skipSplash});
}
}finally{if(this._enterNodeSeq===navSeq){this._transitionLock=false;
this._driveLoadingScreen(false,{progressPct:100});
}
}
}
_applyCutsceneBeat(beatIdx,beat){this._activeCutsceneBeatIndex=beatIdx;
if(!beat)return;
const hero=this.sceneActors.hero;
const foe=this.sceneActors.foe;
const isLoopClip=(name)=>
Boolean(name)&&
(name.startsWith('Idle_')||
name.startsWith('idle_')||
name==='Walk_Exploration'||
name==='Block_Idle'||
name==='Dizzy_Stun_Open'||
name.startsWith('talk_'));
if(hero&&beat.heroPos){const opp=beat.foePos||foe?.position||[0,0,-2.2];
const yaw=Math.atan2(opp[0]-beat.heroPos[0],opp[2]-beat.heroPos[2]);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
hero.setTransform(beat.heroPos,rot,1.0);
}
if(foe&&beat.foePos){const opp=beat.heroPos||hero?.position||[0,0,1.8];
const yaw=Math.atan2(opp[0]-beat.foePos[0],opp[2]-beat.foePos[2]);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
foe.setTransform(beat.foePos,rot,1.0);
}
if(hero&&beat.heroAnim){const loop=isLoopClip(beat.heroAnim);
hero.desiredIdleClip=loop?beat.heroAnim:'Idle_Combat';
playBestClip(hero,[beat.heroAnim,'Idle_Combat'],{loop,speed:1.0,restart:true,crossFade:0.12,});
}
if(foe&&beat.foeAnim){const loop=isLoopClip(beat.foeAnim);
foe.desiredIdleClip=loop?beat.foeAnim:'Idle_Combat';
playBestClip(foe,[beat.foeAnim,'Idle_Combat'],{loop,speed:1.0,restart:true,crossFade:0.12,});
}
if(beat.vfx){const fxAnchor=foe?[foe.position[0],foe.position[1]+1.35,foe.position[2]]:[0,1.35,-1.2];
this.renderer?.vfx?.spawnElementalBurst?.(fxAnchor,'ice',32);
}
if(beat.eyeFrom){Vec3.copy(this.renderer.camera.cutsceneEye,beat.eyeFrom);
}
if(beat.lookAt){Vec3.copy(this.renderer.camera.cutsceneTarget,beat.lookAt);
}
if(beat.fov){this.renderer.camera.cutsceneFov=beat.fov;
}
if(beat.eyeFrom||beat.lookAt||beat.fov){this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT,{snap:true});
}
}
_restorePreCutsceneActorTransforms(){const hero=this.sceneActors.hero;
const foe=this.sceneActors.foe;
if(hero&&this._preCutsceneHeroPose){hero.setTransform(this._preCutsceneHeroPose.pos,this._preCutsceneHeroPose.rot,1.0);
}
if(foe&&this._preCutsceneFoePose){foe.setTransform(this._preCutsceneFoePose.pos,this._preCutsceneFoePose.rot,1.0);
}
this._preCutsceneHeroPose=null;
this._preCutsceneFoePose=null;
}
isCutsceneVideoCoveringViewport(){if(this.phase!=='CUTSCENE')return false;
const cp=this.ui?.cutscenePlayer;
if(!cp)return false;
if(typeof cp.isVideoCoveringViewport==='function'){return Boolean(cp.isVideoCoveringViewport());
}
const vid=cp._videoEl;
return Boolean(vid&&!vid.error&&Number(vid.readyState||0)>=2&&vid.style?.opacity!=='0'&&!cp.el?.classList?.contains?.('is-hidden'));
}
_prewarmCutsceneMedia(sceneId,{musicTrackId=null}={}){const cid0=resolveCinemaVideoSceneId(sceneId)||String(sceneId||'').trim();
const cid=cid0&&MEDIA_REGISTRY.cutscenes[cid0]?.video===null?null:cid0;/* no film yet (in-engine staging): nothing to prewarm but music */
const tasks=[];
if(cid&&typeof this.audio?.prewarmSceneMaster==='function'){tasks.push(this.audio.prewarmSceneMaster(cid));
}
if(musicTrackId&&typeof this.audio?.prewarmMusicTrack==='function'){tasks.push(this.audio.prewarmMusicTrack(musicTrackId));
}
if(cid&&typeof globalThis.window!=='undefined'&&this.renderer?.useThreePipeline&&!this.renderer?.headlessThree&&typeof deviceAssetStore?.fetchArrayBuffer==='function'){tasks.push(deviceAssetStore.fetchArrayBuffer(`assets/video/cutscenes/${cid}.mp4`).catch(()=>null));
}
return Promise.all(tasks);
}
_prewarmNodeStoryAudio(nodeId){const nid=String(nodeId||'').trim();
const jobs=[];
if(nid==='NODE_00'&&!this.slot?.prologueCompleted){jobs.push(this._prewarmCutsceneMedia('SCENE_01_FALSE_LIGHT',{musicTrackId:'track_10'}));
}else if(nid==='NODE_10'){const throneCs=selectThroneConfrontationCutscene({keeperKills:this.slot?.keeperKillsTotal||0,equippedWeaponId:this.slot?.equipped?.weapon||'wpn_01',});
jobs.push(this._prewarmCutsceneMedia(throneCs?.id||'SCENE_04A_LANTERN_FIRST',{musicTrackId:'track_10'}));
if(typeof this.audio?.prewarmMusicTrack==='function'){jobs.push(this.audio.prewarmMusicTrack('track_11'));
}
}else if(nid==='NODE_11'){const throneCs=selectThroneConfrontationCutscene({keeperKills:this.slot?.keeperKillsTotal||0,equippedWeaponId:this.slot?.equipped?.weapon||'wpn_01',});
jobs.push(this._prewarmCutsceneMedia(throneCs?.id||'SCENE_04A_LANTERN_FIRST',{musicTrackId:'track_11'}));
jobs.push(this._prewarmCutsceneMedia('SCENE_04C_BLEACHED',{musicTrackId:'track_02'}));
jobs.push(this._prewarmCutsceneMedia('SCENE_05_THE_LENS'));
}else if(nid==='NODE_14A'){if(!this.slot?.tideDoorOpen){jobs.push(this._prewarmCutsceneMedia('SCENE_07A_TIDE_DOOR',{musicTrackId:'track_07'}));
}else{if(typeof this.audio?.prewarmMusicTrack==='function'){jobs.push(this.audio.prewarmMusicTrack('track_06'),this.audio.prewarmMusicTrack('track_08'));
}
}
}else if(nid==='NODE_15'){jobs.push(this._prewarmCutsceneMedia('SCENE_07B_TALLYWIFE',{musicTrackId:'track_06'}));
}else if(nid==='NODE_16'){jobs.push(this._prewarmCutsceneMedia('SCENE_07C_WINDLASS',{musicTrackId:'track_08'}));
}else if(nid==='NODE_17'){jobs.push(this._prewarmCutsceneMedia('SCENE_07D_BRINER',{musicTrackId:'track_08'}));
}else if(nid==='NODE_18'){jobs.push(this._prewarmCutsceneMedia('SCENE_08A_BELLMAN',{musicTrackId:'track_08'}));
jobs.push(this._prewarmCutsceneMedia('SCENE_08B_THE_ROOT',{musicTrackId:'track_11'}));
jobs.push(this._prewarmCutsceneMedia('SCENE_08C_DAWN_CAUSEWAY'));
}
return Promise.all(jobs);
}
_nextRegistryTriggeredCutscene(triggerType,nodeId,onceHolder=null){const played=onceHolder?(onceHolder._registryCutscenesPlayed||(onceHolder._registryCutscenesPlayed=new Set())):null;
for(const id of findTriggeredCutsceneIds(triggerType,nodeId)){if(played?.has(id))continue;
const spec=CUTSCENES[id];
if(!spec)continue;
const trig=MEDIA_REGISTRY.cutscenes[id]?.trigger||{};
if(trig.once!==false&&this._registryCutscenesSeenThisSession?.has(id))continue;
played?.add(id);
(this._registryCutscenesSeenThisSession||(this._registryCutscenesSeenThisSession=new Set())).add(id);
return spec;
}
return null;
}
playCutsceneById(cutsceneId,onComplete=null){const cid=resolveCinemaVideoSceneId(cutsceneId)||String(cutsceneId||'').trim();
const spec=CUTSCENES[cid];
if(!spec)return false;
this.playCutscene(spec,onComplete);
return true;
}
playCutscene(cutsceneSpec,onComplete,cameraShot=null){this._closeAchievementsModal();
this.phase='CUTSCENE';
if(this.sceneActors.hero){this.sceneActors.hero.visible=true;
this._setKnightGearStowedOnBack(this.sceneActors.hero,false);
this._preCutsceneHeroPose={pos:[...this.sceneActors.hero.position],rot:[...this.sceneActors.hero.rotation],};
}else{this._preCutsceneHeroPose=null;
}
if(this.sceneActors.foe){this._preCutsceneFoePose={pos:[...this.sceneActors.foe.position],rot:[...this.sceneActors.foe.rotation],};
}else{this._preCutsceneFoePose=null;
}
this.postCutsceneCallback=onComplete||null;
const genCard=formatGenerationalCard(this.slot.ebb||1,this.rng);
const compiled=compileCutsceneForUI(cutsceneSpec,{yearsLater:genCard.yearsLater,ebb:this.slot.ebb||1,headline:genCard.headline,});
this.activeCutsceneCompiled=compiled;
this.cutsceneElapsedSec=0;
this._activeCutsceneBeatIndex=-1;
const firstBeat=compiled?.lines?.[0]||null;
if(firstBeat&&(firstBeat.eyeFrom||firstBeat.heroAnim||firstBeat.foeAnim)){this._applyCutsceneBeat(0,firstBeat);
}else if(cameraShot){if(cameraShot.eye)Vec3.copy(this.renderer.camera.cutsceneEye,cameraShot.eye);
if(cameraShot.target)Vec3.copy(this.renderer.camera.cutsceneTarget,cameraShot.target);
if(cameraShot.fov)this.renderer.camera.cutsceneFov=cameraShot.fov;
this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT,{snap:true});
}else{this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT,{snap:false});
}
this.renderer.camera.update(0.001);
const isNativeCinema=hasNativeCinemaAudio(compiled);
if(isNativeCinema){const cid=resolveCinemaVideoSceneId(compiled?.id);
const trans=cid?CINEMA_AUDIO_TRANSITIONS[cid]:null;
const sceneNodeId=CUTSCENES[cid]?.nodeId||this.slot?.currentNodeId||'NODE_01';
const keepZone=resolveGameAmbienceZone({zone:trans?.nextZone||null,nodeId:sceneNodeId});
this.audio?.setCombatMixState?.(false,0.25);
this.audio?.setAmbienceZone?.(keepZone,{fadeSec:0.25});
if(this.audio?.currentTrackId){this.audio.stopMusic(trans?.headFadeSec??0.25);
}
}else if(compiled?.musicTrack){this.audio.playMusic(compiled.musicTrack);
}
if(this.ui){this.ui.showScreen(UI_SCREENS.CUTSCENE,{scene:compiled,autoMusic:!isNativeCinema&&!compiled?.musicTrack,});
}else if(this.postCutsceneCallback){this._restorePreCutsceneActorTransforms();
const cb=this.postCutsceneCallback;
this.postCutsceneCallback=null;
cb();
}
}
async enterNode(nodeId,{autoEngage=false,skipWalk=true,skipIntro=false,phase=1,reuseStagedScene=false}={}
){const navSeq=++this._enterNodeSeq;
this._transitionLock=true;
this._activeGuidedWalk=null;
this._activeVantageId='entry';
this._explorationHeroPos=null;
this._explorationHeroFaceTarget=null;
const nodePreview=CASTLE_NODES[nodeId]||CASTLE_NODES.NODE_01;
const canReuseEbbStage=Boolean(reuseStagedScene&&
this._stagedEbbVowNode===nodePreview.id&&
this.sceneActors.arena&&
this.sceneActors.hero
);
const pillLabel=autoEngage?'PREPARING DUEL...':'LOADING THE STACK...';
const loadTitle=`${String(nodePreview.name || 'THE STACK').toUpperCase()} — ${autoEngage ? 'PREPARING DUEL' : 'ENTERING CHAMBER'}`;
if(!canReuseEbbStage){this._setTransitionLoadingPill(true,pillLabel,{immediate:true});
this._driveLoadingScreen(true,{title:loadTitle,subtitle:'STREAMING CHAMBER & WRECKER ASSETS',progressPct:0,});
}
try{if(!canReuseEbbStage){await this._yieldBrowserPaintFrame();
if(this._enterNodeSeq!==navSeq)return;
}
const node=CASTLE_NODES[nodeId]||CASTLE_NODES.NODE_01;
this.slot.currentNodeId=node.id;
this.rootVaultPhase=phase;
this._gamepadExplorePathIndex=0;
this._explorePanPauseRemainingSec=0;
syncSaveSlotState(this.slot);
const isCleared=(this.slot.currentRun?.clearedEncounterNodes||[]).includes(node.id);
const totals=computePlayerTotals(this.slot);
const nextEncounterSpec=(!isCleared&&node.encounter)
?computeNodeEncounterSpec(node.id,this.slot,{playerMaxHP:totals.maxHP,playerBaseSlashDmg:totals.rawPhysicalDamage,phase,})
:null;
if(canReuseEbbStage&&(!nextEncounterSpec||this.sceneActors.foe)){this._stagedEbbVowNode=null;
this.currentEncounterSpec=nextEncounterSpec;
this._exploreFootstepAccumSec=0;
this._exploreFootstepIndex=0;
const splineReuse=node.entrySpline;
if(splineReuse?.controlPoints?.length){this.renderer.camera.setExplorationSpline(splineReuse.controlPoints,splineReuse.lookAtPoints);
this.renderer.camera.railProgress=skipWalk?1.0:0.0;
this.renderer.camera.isWalkingRail=!skipWalk;
this.renderer.camera.isGuidedWalking=false;
if(skipWalk){this._applyActiveVantageCamera(node.id,{snap:true});
}
this.exploreSplineDurationSec=Math.max(0.5,splineReuse.durationSec||3.5);
}
this.phase='EXPLORATION';
this._updateExplorationKnightPose();
this._syncExplorationHUD();
if(this.ui){this.ui.showScreen(UI_SCREENS.EXPLORATION,{nodeId:node.id});
}
return;
}
const prefetchUrls=[node.modelPath,...this._collectKnightLoadoutPaths(node.id==='NODE_00'?PROLOGUE_LOADOUT:null),];
this._prewarmNodeStoryAudio(node.id);
if(nextEncounterSpec){prefetchUrls.push(...this._collectFoeLoadoutPaths(nextEncounterSpec.foeId));
}
if(node.chest&&!(this.slot.currentRun?.openedChests||[]).includes(node.chest.id)){prefetchUrls.push(node.chest.type==='guarded_ornate'
?'assets/models/props/prop_chest_ornate.glb'
:'assets/models/props/prop_chest_wooden.glb'
);
}
if(node.id==='NODE_14A'&&!this.slot.tideDoorOpen){prefetchUrls.push('assets/models/props/prop_tide_lock.glb');
}
const pickups=this.slot.currentRun?.spawnedPickupsByNode?.[node.id]||[];
for(const p of pickups){if(p.collected)continue;
prefetchUrls.push(p.kind==='skeleton_key'||p.kind==='key'?'assets/models/props/prop_key_skeleton.glb':p.kind==='potion'
?'assets/models/props/prop_potion_vial.glb'
:'assets/models/props/prop_gold_bag.glb'
);
}
const skyPanoTask=this.renderer?._ensureZonePanoramaLoaded?.(this._resolveZoneSkyPanoramaUri(node.id)
);
await Promise.all([this._prefetchUrlsParallel(prefetchUrls,{managePill:false}),skyPanoTask
?Promise.race([Promise.resolve(skyPanoTask).catch(()=>null),new Promise((r)=>{const t=setTimeout(r,350);
t?.unref?.();
}),])
:null,]);
if(this._enterNodeSeq!==navSeq)return;
this._driveLoadingScreen(true,{title:loadTitle,subtitle:'ASSEMBLING 3D ACTORS & EQUIPMENT',progressPct:45,});
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this._prologueEnrageTriggered=false;
this._prologueDisarmPendingSec=0;
this._stagedEbbVowNode=null;
this._syncWeaponTrailElement(null);
this.renderer.clearScene();
this._applyBossEnrageAura(0.0,null);
this.renderer.setZoneByNode(node.id);
this._syncEbbAtmosphere(node.id);
this._exploreFootstepAccumSec=0;
this._exploreFootstepIndex=0;
this.sceneActors.worldProps=[];
await this._spawnArenaForNode(node.id,node.modelPath);
const playerPos=node.encounter?.playerCombatPos||[0,0,1.8];
const foePos=node.encounter?.foeSpawnPos||[0,0,-2.2];
this.currentEncounterSpec=nextEncounterSpec;
await this.spawnEquippedKnight(playerPos,node.id==='NODE_00'?PROLOGUE_LOADOUT:null,foePos
);
if(autoEngage&&this.sceneActors.hero){this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
}
if(this._enterNodeSeq!==navSeq)return;
if(this.currentEncounterSpec){await this.spawnFoeActor(this.currentEncounterSpec.foeId,foePos,0,playerPos);
if(this._enterNodeSeq!==navSeq)return;
}
await this._spawnNodeWorldProps(node,navSeq);
if(this._enterNodeSeq!==navSeq)return;
const spline=node.entrySpline;
if(spline?.controlPoints?.length){this.renderer.camera.setExplorationSpline(spline.controlPoints,spline.lookAtPoints);
this.renderer.camera.railProgress=skipWalk?1.0:0.0;
this.renderer.camera.isWalkingRail=!skipWalk;
this.renderer.camera.isGuidedWalking=false;
if(skipWalk){this._applyActiveVantageCamera(node.id,{snap:true});
}
this.exploreSplineDurationSec=Math.max(0.5,spline.durationSec||3.5);
}
if(autoEngage&&this.currentEncounterSpec){this._driveLoadingScreen(true,{title:loadTitle,subtitle:'COMPILING COMBAT SHADERS',progressPct:85,});
await this._finalizeSceneLoadAndWarmGPUAsync();
if(this._enterNodeSeq!==navSeq)return;
this._driveLoadingScreen(false,{progressPct:100});
await this.engageCurrentEncounter({skipIntro});
return;
}
this.phase='EXPLORATION';
this._updateExplorationKnightPose();
this._driveLoadingScreen(true,{title:loadTitle,subtitle:'WARMING CHAMBER SHADERS',progressPct:85,});
await this._finalizeSceneLoadAndWarmGPUAsync();
this._driveLoadingScreen(false,{progressPct:100});
this._syncExplorationHUD();
if(this.ui){this.ui.showScreen(UI_SCREENS.EXPLORATION,{nodeId:node.id});
}
}finally{if(this._enterNodeSeq===navSeq){this._transitionLock=false;
this._setTransitionLoadingPill(false);
this._driveLoadingScreen(false,{progressPct:100});
}
}
}
async _spawnNodeWorldProps(node,navSeq=undefined){if(navSeq!==undefined&&this._enterNodeSeq!==navSeq)return;
this.sceneActors.worldProps=[];
/* In a panorama arena the node's anchors (authored for the GLB room) float or sit behind projected walls: props go to the
   arena's own floor slots instead (index.json props.slots, arena_pano.js assignPanoPropSlots). */
const showChest=Boolean(node.chest&&!(this.slot.currentRun?.openedChests||[]).includes(node.chest.id));
const livePickups=(this.slot.currentRun?.spawnedPickupsByNode?.[node.id]||[]).filter((p)=>!p.collected);
const panoSlots=this.renderer?.getPanoPropPositions?.([...(showChest?[{large:true}]:[]),...livePickups.map(()=>({large:false}))])||null;
const chestPos=(showChest&&panoSlots?.[0])||node.chest?.position;
const pickupPos=new Map(livePickups.map((p,i)=>[p,panoSlots?.[i+(showChest?1:0)]||p.position]));
const orientPropTowardRoom=(inst,pos)=>{if(!inst||!Array.isArray(pos))return;
const yaw=computeYawFacing(pos,[0,pos[1]||0,-1.5]);
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yaw);
inst.setTransform(pos,rot,1.0);
};
if(showChest){const isOrnate=
node.chest.type==='guarded_ornate'||String(node.chest.type||'').includes('ornate');
const chestPath=isOrnate
?'assets/models/props/prop_chest_ornate.glb'
:'assets/models/props/prop_chest_wooden.glb';
const asset=await this._safeLoadGLB(chestPath);
if(navSeq!==undefined&&this._enterNodeSeq!==navSeq)return;
const inst=this.renderer.spawnInstance(asset);
orientPropTowardRoom(inst,chestPos);
this.renderer?.attachLootGlintHalo?.(inst,'chest');
this.sceneActors.worldProps.push({id:node.chest.id,kind:'chest',chestType:isOrnate?'guarded_ornate':'free_wooden',requiresKey:isOrnate,label:isOrnate?'ORNATE CHEST':'WOODEN CHEST',position:chestPos,radius:0.95,instance:inst,});
}
if(node.id==='NODE_14A'&&!this.slot.tideDoorOpen){const obPos=node.tide_door?.position||[0,0.8,-1.5];
const asset=await this._safeLoadGLB('assets/models/props/prop_tide_lock.glb');
if(navSeq!==undefined&&this._enterNodeSeq!==navSeq)return;
const inst=this.renderer.spawnInstance(asset);
inst.setTransform(obPos);
this.renderer?.attachLootGlintHalo?.(inst,'tide_door');
this.sceneActors.worldProps.push({id:'tide_door_14a',kind:'tide_door',label:'THE TIDE DOOR',position:obPos,radius:1.15,instance:inst,});
}
for(const p of livePickups){const pos=pickupPos.get(p);
const isKey=p.kind==='skeleton_key'||p.kind==='key';
const isPotion=p.kind==='potion';
const propKind=isKey?'key':isPotion?'potion':'gold';
const propPath=isKey
?'assets/models/props/prop_key_skeleton.glb'
:isPotion
?'assets/models/props/prop_potion_vial.glb'
:'assets/models/props/prop_gold_bag.glb';
const asset=await this._safeLoadGLB(propPath);
if(navSeq!==undefined&&this._enterNodeSeq!==navSeq)return;
const inst=this.renderer.spawnInstance(asset);
orientPropTowardRoom(inst,pos);
this.renderer?.attachLootGlintHalo?.(inst,propKind);
this.sceneActors.worldProps.push({id:p.anchorId,kind:propKind,label:isKey?'SKELETON KEY':isPotion?'HEALTH VIAL':`GOLD (+${p.goldAmount}G)`,position:pos,radius:0.75,instance:inst,});
}
}
_getArenaWallOccluderTris(){const arena=this.sceneActors?.arena;
if(!arena)return null;
const cacheHost=arena._assetRef||arena;
if(cacheHost._wallOccluderTris)return cacheHost._wallOccluderTris;
const urlKey=cacheHost.url||arena.url||'';
if(urlKey&&this._wallOccluderByUrl?.has(urlKey)){const hit=this._wallOccluderByUrl.get(urlKey);cacheHost._wallOccluderTris=hit.tris;cacheHost._wallOccluderMeta=hit.meta;return hit.tris;}
const root=arena._threeRoot;
if(!root||typeof root.traverse!=='function')return null;
root.updateMatrixWorld?.(true);
const buf=[];
let rawTriCount=0;
const skipRe=/sky|cloud|water|fog|beam|glow|vista|mountain|leaf|leaves|foliage|canopy|vine|moss|cage|chain|banner|glass|window|glint/i;
root.traverse((obj)=>{if(!obj?.isMesh||!obj.geometry)return;
const posAttr=obj.geometry.attributes?.position;
if(!posAttr||posAttr.count<3)return;
const idxAttr=obj.geometry.index;
const triCount=idxAttr?Math.floor(idxAttr.count / 3):Math.floor(posAttr.count / 3);
rawTriCount+=triCount;
const mats=Array.isArray(obj.material)?obj.material:obj.material?[obj.material]:[];
const matName=mats.map((m)=>m?.name||'').join(' ');
if(skipRe.test(`${obj.name || ''} ${matName}`))return;
if(mats.some((m)=>m?.transparent&&(m.opacity??1)<0.85))return;
const e=obj.matrixWorld.elements;
for(let t=0;t<triCount;t+=1){const i0=idxAttr?idxAttr.getX(t*3):t*3;
const i1=idxAttr?idxAttr.getX(t*3+1):t*3+1;
const i2=idxAttr?idxAttr.getX(t*3+2):t*3+2;
const lx0=posAttr.getX(i0),ly0=posAttr.getY(i0),lz0=posAttr.getZ(i0);
const lx1=posAttr.getX(i1),ly1=posAttr.getY(i1),lz1=posAttr.getZ(i1);
const lx2=posAttr.getX(i2),ly2=posAttr.getY(i2),lz2=posAttr.getZ(i2);
const ax=e[0]*lx0+e[4]*ly0+e[8]*lz0+e[12];
const ay=e[1]*lx0+e[5]*ly0+e[9]*lz0+e[13];
const az=e[2]*lx0+e[6]*ly0+e[10]*lz0+e[14];
const bx=e[0]*lx1+e[4]*ly1+e[8]*lz1+e[12];
const by=e[1]*lx1+e[5]*ly1+e[9]*lz1+e[13];
const bz=e[2]*lx1+e[6]*ly1+e[10]*lz1+e[14];
const cx=e[0]*lx2+e[4]*ly2+e[8]*lz2+e[12];
const cy=e[1]*lx2+e[5]*ly2+e[9]*lz2+e[13];
const cz=e[2]*lx2+e[6]*ly2+e[10]*lz2+e[14];
const minY=Math.min(ay,by,cy);
const maxY=Math.max(ay,by,cy);
if(maxY<1.35||minY>2.25)continue;
const minX=Math.min(ax,bx,cx);
const maxX=Math.max(ax,bx,cx);
const minZ=Math.min(az,bz,cz);
const maxZ=Math.max(az,bz,cz);
if(maxX<-16||minX>16||maxZ<-18||minZ>18)continue;
const e1x=bx-ax,e1y=by-ay,e1z=bz-az;
const e2x=cx-ax,e2y=cy-ay,e2z=cz-az;
const nx=e1y*e2z-e1z*e2y;
const ny=e1z*e2x-e1x*e2z;
const nz=e1x*e2y-e1y*e2x;
const nLen=Math.hypot(nx,ny,nz);
if(nLen<0.08||Math.abs(ny / nLen)>=0.65)continue;
buf.push(ax,ay,az,bx,by,bz,cx,cy,cz,minX,maxX,minY,maxY,minZ,maxZ);
}
});
cacheHost._wallOccluderTris=new Float32Array(buf);
cacheHost._wallOccluderMeta={rawTriCount,occluderTriCount:buf.length / 15};
if(urlKey){if(!this._wallOccluderByUrl)this._wallOccluderByUrl=new Map();this._wallOccluderByUrl.set(urlKey,{tris:cacheHost._wallOccluderTris,meta:cacheHost._wallOccluderMeta});}
return cacheHost._wallOccluderTris;
}
_isWorldPointOccludedByArena(eye,targetPt,endpointSlack=0.34){if(!eye||!targetPt)return false;
const tris=this._getArenaWallOccluderTris();
if(!tris||tris.length===0)return false;
this._arenaTriangleRayTests=(this._arenaTriangleRayTests||0)+1;
const dx=targetPt[0]-eye[0];
const dy=targetPt[1]-eye[1];
const dz=targetPt[2]-eye[2];
const dist=Math.hypot(dx,dy,dz);
if(dist<=endpointSlack+0.22)return false;
const rdx=dx / dist;
const rdy=dy / dist;
const rdz=dz / dist;
const segMinX=Math.min(eye[0],targetPt[0]);
const segMaxX=Math.max(eye[0],targetPt[0]);
const segMinY=Math.min(eye[1],targetPt[1]);
const segMaxY=Math.max(eye[1],targetPt[1]);
const segMinZ=Math.min(eye[2],targetPt[2]);
const segMaxZ=Math.max(eye[2],targetPt[2]);
const tMax=dist-endpointSlack;
for(let i=0;i<tris.length;i+=15){if(tris[i+10]<segMinX||tris[i+9]>segMaxX||tris[i+12]<segMinY||tris[i+11]>segMaxY||tris[i+14]<segMinZ||tris[i+13]>segMaxZ){continue;
}
this._arenaTriangleIntersectionChecks=(this._arenaTriangleIntersectionChecks||0)+1;
const ax=tris[i],ay=tris[i+1],az=tris[i+2];
const e1x=tris[i+3]-ax,e1y=tris[i+4]-ay,e1z=tris[i+5]-az;
const e2x=tris[i+6]-ax,e2y=tris[i+7]-ay,e2z=tris[i+8]-az;
const px=rdy*e2z-rdz*e2y;
const py=rdz*e2x-rdx*e2z;
const pz=rdx*e2y-rdy*e2x;
const det=e1x*px+e1y*py+e1z*pz;
if(Math.abs(det)<1e-7)continue;
const invDet=1.0 / det;
const tx=eye[0]-ax,ty=eye[1]-ay,tz=eye[2]-az;
const u=(tx*px+ty*py+tz*pz)*invDet;
if(u<0.0||u>1.0)continue;
const qx=ty*e1z-tz*e1y;
const qy=tz*e1x-tx*e1z;
const qz=tx*e1y-ty*e1x;
const v=(rdx*qx+rdy*qy+rdz*qz)*invDet;
if(v<0.0||u+v>1.0)continue;
const t=(e2x*qx+e2y*qy+e2z*qz)*invDet;
if(t>0.18&&t<tMax)return true;
}
return false;
}
_isPropOccludedByArena(eye,prop){if(!eye||!prop?.position)return false;
const ox=eye[0],oy=eye[1],oz=eye[2];
const curArena=this.sceneActors?.arena||null;
const c=prop._occCache;
if(c&&c.arenaRef===curArena&&Math.hypot(ox-c.ox,oy-c.oy,oz-c.oz)<0.03){this._propOcclusionCacheHits=(this._propOcclusionCacheHits||0)+1;
return c.occluded;
}
this._propOcclusionRaycastRuns=(this._propOcclusionRaycastRuns||0)+1;
const px=prop.position[0],py=prop.position[1],pz=prop.position[2];
const isLarge=prop.kind==='chest'||prop.kind==='tide_door';
const slack=isLarge?0.95:0.52;
const samples=[[px,py+0.38,pz],[px,py+(isLarge?0.78:0.56),pz],[px*0.82,py+(isLarge?0.68:0.48),pz]];
let occluded=true;
for(const pt of samples){if(!this._isWorldPointOccludedByArena(eye,pt,slack)){occluded=false;
break;
}
}
prop._occCache={ox,oy,oz,occluded,arenaRef:curArena};
return occluded;
}
getExplorationOcclusionTelemetry(){const arena=this.sceneActors?.arena;
const meta=(arena?._assetRef||arena)?._wallOccluderMeta||null;
return{rawArenaTris:meta?.rawTriCount??0,filteredOccluderTris:meta?.occluderTriCount??0,raycastRuns:this._propOcclusionRaycastRuns||0,cacheHits:this._propOcclusionCacheHits||0,rayTests:this._arenaTriangleRayTests||0,intersectionChecks:this._arenaTriangleIntersectionChecks||0,};
}
panExplorationCamera(deltaYawDeg=0,deltaPitchDeg=0){const node=CASTLE_NODES[this.slot.currentNodeId]||CASTLE_NODES.NODE_01;
const isWalking=Boolean(this.renderer.camera.isWalkingRail&&!this._activeGuidedWalk);
if(isWalking&&(Math.abs(deltaYawDeg)>0.01||Math.abs(deltaPitchDeg)>0.01)){this._explorePanPauseRemainingSec=0.35;
}
const rawMaxYaw=isWalking
?(node.panLimits?.walkYawDeg??65)
:(node.panLimits?.idleYawDeg??65);
const maxYaw=Math.max(65,rawMaxYaw);
const minPitch=Math.min(-22,isWalking?-(node.panLimits?.walkPitchDeg??22):(node.panLimits?.idlePitchDownDeg??-22)
);
const maxPitch=Math.max(24,isWalking?(node.panLimits?.walkPitchDeg??24):(node.panLimits?.idlePitchUpDeg??24)
);
const cam=this.renderer.camera;
cam.panYawDeg=Math.max(-maxYaw,Math.min(maxYaw,cam.panYawDeg+deltaYawDeg));
cam.panPitchDeg=Math.max(minPitch,Math.min(maxPitch,cam.panPitchDeg+deltaPitchDeg));
this._syncExplorationHUD();
}
tryPickWorldProp3D(screenX,screenY,viewportW=this._viewportWidth(),viewportH=this._viewportHeight(),{poiGuided=false}={}
){if(this.phase!=='EXPLORATION')return null;
const{origin,dir}=this.renderer.camera.pickRay(screenX,screenY,viewportW,viewportH);
const pad=0.18;
let bestHit=null;
let bestT=Infinity;
for(const prop of this.sceneActors.worldProps){let boxMin;
let boxMax;
const liveBounds=prop.instance?.computeWorldMeshAABB?.();
if(liveBounds?.min&&liveBounds?.max){boxMin=[liveBounds.min[0]-pad,liveBounds.min[1]-pad,liveBounds.min[2]-pad];
boxMax=[liveBounds.max[0]+pad,liveBounds.max[1]+pad,liveBounds.max[2]+pad];
}else{const r=(prop.radius||0.75)+pad;
const h=prop.kind==='tide_door'?2.1:prop.kind==='chest'?1.05:0.75;
boxMin=[prop.position[0]-r,prop.position[1]-pad,prop.position[2]-r];
boxMax=[prop.position[0]+r,prop.position[1]+h+pad,prop.position[2]+r];
}
const t=intersectRayAABB(origin,dir,boxMin,boxMax);
if(t>=0&&t<bestT){if(this._isPropOccludedByArena(origin,prop)){continue;
}
bestT=t;
bestHit=prop;
}
}
if(bestHit){const pan=((screenX / Math.max(1,viewportW))-0.5)*1.5;
if(bestHit.kind==='chest'&&bestHit.requiresKey&&getSkeletonKeyCount(this.slot)<=0){this.audio?.playSFX?.('magic_fizzle',{pan});
this.ui?.showKeyPromptToast?.('REQUIRES SKELETON KEY');
}else{const sfxMap={gold:'loot_gold',chest:'loot_chest',key:'ui_mastered',potion:'loot_potion',tide_door:'ui_equip_weapon'};
this.audio?.playSFX?.(sfxMap[bestHit.kind]||'loot_gold',{pan});
}
if(poiGuided){return this._triggerGuidedLootWalkOrCollect(bestHit.id,bestHit.kind);
}
return this.handleCollectWorldLoot(bestHit.id,bestHit.kind);
}
return null;
}
handleCollectWorldLoot(lootId,kind){const nodeId=this.slot.currentNodeId;
const ench=this._getWorldEnchantmentTiers();
const propObj=this.sceneActors.worldProps.find((p)=>p.id===lootId);
const propPos=propObj?.position?[...propObj.position]:[0,0.25,-2.0];
if(kind==='chest'){const unownedCandidates=ALL_ITEMS
.filter((it)=>!this.slot.itemProgress[it.id]?.owned&&it.price>0&&it.price<=85000)
.map((it)=>it.id);
const res=openCastleChest(this.slot,nodeId,{goldPlusTier:ench.goldPlusTier,itemDropTier:ench.itemDropTier,unownedCandidateItemIds:unownedCandidates,rng:this.rng,});
if(res.opened){this.renderer?.vfx?.spawnLootFountain?.(propPos,'chest');
this._removeWorldProp(lootId);
this._persist();
this._syncExplorationHUD();
}
return res;
}
if(kind==='tide_door'){const res=activateTideDoorInDungeon(this.slot);
if(res.unlocked){this.renderer?.vfx?.spawnLootFountain?.([propPos[0],propPos[1]+0.85,propPos[2]],'key');
this._removeWorldProp(lootId);
this._notifyAchievements(res.unlockedAchievements);
this._persist();
if(res.cutscene){this.playCutscene(res.cutscene,()=>{this._activeGuidedWalk=null;
this.phase='EXPLORATION';
this._applyActiveVantageCamera(nodeId,{snap:true});
this._updateExplorationKnightPose();
this._syncExplorationHUD();
this.ui?.showScreen(UI_SCREENS.EXPLORATION,{nodeId});
});
}else{this._syncExplorationHUD();
}
}
return res;
}
const res=collectWorldPickup(this.slot,nodeId,lootId);
if(res.collected){const fountainKind=
kind==='potion'?'potion':kind==='key'?'key':'gold';
this.renderer?.vfx?.spawnLootFountain?.(propPos,fountainKind);
this._removeWorldProp(lootId);
this._persist();
this._syncExplorationHUD();
}
return res;
}
_removeWorldProp(propId){const idx=this.sceneActors.worldProps.findIndex((p)=>p.id===propId);
if(idx>=0){const[removed]=this.sceneActors.worldProps.splice(idx,1);
if(removed.instance)this.renderer.removeInstance(removed.instance);
}
}
_syncExplorationHUD(){if(!this.ui)return;
const node=CASTLE_NODES[this.slot.currentNodeId]||CASTLE_NODES.NODE_01;
const W=this._viewportWidth();
const H=this._viewportHeight();
const isEncounterAlive=Boolean(this.currentEncounterSpec);
const cam=this.renderer?.camera;
const camEye=cam?.eye||[0,1.72,2.5];
const projectNorm=(pos,fallbackX=0.5,fallbackY=0.5,peripheralMargin=0.22)=>{const pr=this.renderer.camera.projectToViewport(pos,W,H);
const rawX=pr.x / Math.max(1,W);
const rawY=pr.y / Math.max(1,H);
const isInFront=Number.isFinite(pr.ndcZ)
?(pr.ndcZ>=-1.0&&pr.ndcZ<=1.0&&rawX>=-peripheralMargin&&rawX<=1.0+peripheralMargin&&rawY>=-peripheralMargin&&rawY<=1.0+peripheralMargin)
:Boolean(pr.visible);
if(!isInFront)return{x:fallbackX,y:fallbackY,visible:false,inFront:false};
return{x:Math.max(0.08,Math.min(0.92,rawX)),y:Math.max(0.12,Math.min(0.88,rawY)),visible:Boolean(pr.visible),inFront:true,};
};
const projectDiegeticProp=(prop)=>{const yLift=prop.kind==='tide_door'?0.95:prop.kind==='chest'?0.40:0.24;
const targetPt=[prop.position[0],prop.position[1]+yLift,prop.position[2]];
const pr=this.renderer.camera.projectToViewport(targetPt,W,H);
const rawX=pr.x / Math.max(1,W);
const rawY=pr.y / Math.max(1,H);
const inFrustum=
Boolean(pr.visible)&&
rawX>=0.035&&
rawX<=0.965&&
rawY>=0.055&&
rawY<=0.945;
if(!inFrustum){return{x:0.5,y:0.5,inFront:false};
}
if(this._isPropOccludedByArena(camEye,prop)){return{x:rawX,y:rawY,inFront:false};
}
return{x:rawX,y:rawY,inFront:true};
};
const availLinks=getAvailableOutgoingLinks(node.id,{ebb:this.slot.ebb,ngPlusCycle:this.slot.ngPlusCycle,visitedNodes:this.slot.currentRun?.visitedNodes,tideDoorOpen:this.slot.tideDoorOpen,throatBossesCleared:this.slot.throatBossesCleared,}).filter((lk)=>!isEncounterAlive||lk.targetNodeId==='NODE_03B');
const pathTargets=availLinks.map((lk,idx)=>{const p=projectNorm(lk.worldAnchor||[0,1.4,-6],0.35+idx*0.3,0.52);
return{id:lk.targetNodeId,label:lk.label,screenX:p.x,screenY:p.y,inFront:p.inFront,};
});
const lootTargets=this.sceneActors.worldProps
.filter((prop)=>{if(prop.kind==='chest'&&node.chest?.type==='guarded_ornate'&&isEncounterAlive){return false;
}
return true;
})
.map((prop)=>{const p=projectDiegeticProp(prop);
const isDiegeticPickup=prop.kind==='gold'||prop.kind==='potion'||prop.kind==='key';
const inst=prop.instance;
if(inst?._lootGlintGroup){inst._lootGlintGroup.visible=Boolean(inst.visible&&p.inFront);
}
return{id:prop.id,kind:prop.kind,chestType:prop.chestType||null,requiresKey:Boolean(prop.requiresKey),label:prop.label,screenX:p.x,screenY:p.y,inFront:p.inFront,diegetic3D:isDiegeticPickup,diegetic3DChest:prop.kind==='chest',};
});
let foePreview=null;
if(this.currentEncounterSpec){const dbFoe=getFoeById(this.currentEncounterSpec.foeId)||getFoeById('foe_09');
const tSpawn=node.encounter?.foeSpawnPos||[0,0,-2.2];
const tp=projectNorm([tSpawn[0],tSpawn[1]+1.35,tSpawn[2]],0.50,0.48,0.35);
foePreview={id:this.currentEncounterSpec.foeId,name:dbFoe?.name||'Wrecker',level:Math.max(1,Number(this.currentEncounterSpec.level)||1),hp:this.currentEncounterSpec.maxHP,attackElement:dbFoe?.combatProfile?.innateElements?.[0]||'Physical',resistances:dbFoe?.combatProfile?.innateResistances||[],immunities:this.currentEncounterSpec.magicAndElementalImmune
?['ALL MAGIC & ELEMENTS']
:(dbFoe?.combatProfile?.innateImmunities||[]),screenX:tp.x,screenY:tp.y,inFront:tp.inFront,};
}
const vantageWaypoints=getNodeVantageWaypoints(node.id,{activeVantageId:this._activeVantageId||'entry',});
const vantageTargets=vantageWaypoints.map((vp,idx)=>{const p=projectNorm(vp.worldAnchor,idx%2===0?0.25:0.75,0.62,0.35);
if(vp.isEntryReturn&&!p.inFront){return{id:vp.id,label:vp.label,isEntryReturn:true,screenX:0.20,screenY:0.78,inFront:true,};
}
return{id:vp.id,label:vp.label,isEntryReturn:Boolean(vp.isEntryReturn),screenX:p.x,screenY:p.y,inFront:p.inFront,};
});
const totalPotions=(this.slot.potions?.full||0)+(this.slot.potions?.small||0);
const hudWalkingRail=Boolean(this._activeGuidedWalk||
(cam?.isWalkingRail&&(this._rafId!==null||(cam.railProgress>0&&cam.railProgress<1.0)))
);
this.ui.explorationHUD.update({nodeId:node.id,nodeName:node.name,gold:this.slot.gold,level:this.slot.level,unspentStatPoints:this.slot.unspentSkillPoints,potions:totalPotions,skeletonKeys:getSkeletonKeyCount(this.slot),ownsRelic:Boolean(this.slot.itemProgress?.wpn_43?.owned),isWalkingRail:hudWalkingRail,activeVantageId:this._activeVantageId||'entry',activeGuidedPoi:this._activeGuidedWalk
?{id:this._activeGuidedWalk.id,category:this._activeGuidedWalk.category,label:this._activeGuidedWalk.label,progress:clamp(cam?.railProgress??0,0,1),}
:null,vantageTargets,pathTargets,lootTargets,foePreview,});
}
async engageCurrentEncounter({skipIntro=false,preserveAllState=false}={}){if(!this.currentEncounterSpec)return null;
const nodeId=this.slot.currentNodeId;
const encSpec=this.currentEncounterSpec;
if(!skipIntro&&nodeId==='NODE_00'&&!encSpec._prologueIntroPlayed){encSpec._prologueIntroPlayed=true;
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
const pPos=CASTLE_NODES.NODE_00.encounter.playerCombatPos;
const tPos=CASTLE_NODES.NODE_00.encounter.foeSpawnPos;
const dkId=encSpec.foeId||'foe_17';
if(!this.sceneActors.hero||!this.sceneActors.foe||this.sceneActors.foe.foeId!==dkId){this._driveLoadingScreen(true,{title:'THE LANTERN — PREPARING DUEL',subtitle:'STAGING PROLOGUE ENCOUNTER',progressPct:55,});
try{if(this.sceneActors.hero){this.sceneActors.hero.visible=true;
this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
const sYaw=computeYawFacing(pPos,tPos);
this.sceneActors.hero.setTransform(pPos,Quat.setAxisAngle(Quat.create(),[0,1,0],sYaw),1.0);
}else{await this.spawnEquippedKnight(pPos,PROLOGUE_LOADOUT,tPos);
if(this.sceneActors.hero)this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
}
if(!this.sceneActors.foe||this.sceneActors.foe.foeId!==dkId){await this.spawnFoeActor(dkId,tPos,0,pPos);
}
await this._finalizeSceneLoadAndWarmGPUAsync();
}finally{this._driveLoadingScreen(false,{progressPct:100});
}
}
if(this.sceneActors.hero){this.sceneActors.hero.visible=true;
this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
playBestClip(this.sceneActors.hero,['Intro_Taunt','Idle_Combat'],{loop:false});
}
if(this.sceneActors.foe){this.sceneActors.foe.visible=true;
if(this.sceneActors.foe._threeRoot)this.sceneActors.foe._threeRoot.visible=true;
playBestClip(this.sceneActors.foe,['Cutscene_Champion_Step_Down','Intro_Taunt','Idle_Combat'],{loop:false});
}
this.playCutscene(CUTSCENES.SCENE_01_FALSE_LIGHT,async()=>{await this.engageCurrentEncounter({skipIntro:true,preserveAllState});
},{eye:[0.22,1.50,1.58],target:[0.0,1.46,-0.32],fov:36.0,}
);
return null;
}
if(!skipIntro){const pendingRegistryScene=this._nextRegistryTriggeredCutscene('PRE_FIGHT',nodeId,encSpec);
if(pendingRegistryScene){let resumed=null;this.playCutscene(pendingRegistryScene,()=>{resumed=this.engageCurrentEncounter({skipIntro:false,preserveAllState});
});
/* with no cutscene UI (headless) the scene completes at once: hand back the started encounter like the no-scene path */
if(resumed)return await resumed;
return null;
}
}
if(!skipIntro&&encSpec.preFightCutscene&&!encSpec._cutscenePlayed){encSpec._cutscenePlayed=true;
this.playCutscene(encSpec.preFightCutscene,()=>{this.engageCurrentEncounter({skipIntro:true,preserveAllState});
});
return null;
}
if(!skipIntro&&nodeId==='NODE_17'&&!encSpec._cutscenePlayed){encSpec._cutscenePlayed=true;
this.playCutscene(CUTSCENES.SCENE_07D_BRINER,()=>{this.engageCurrentEncounter({skipIntro:true,preserveAllState});
});
return null;
}
const isPrologue=nodeId==='NODE_00';
this._prologueEnrageTriggered=false;
this._prologueDisarmPendingSec=0;
const equippedMap=isPrologue?PROLOGUE_LOADOUT:this.slot.equipped;
const tempStateForTotals=isPrologue
?{...this.slot,equipped:{...PROLOGUE_LOADOUT}}
:this.slot;
const totals=computePlayerTotals(tempStateForTotals);
if(!preserveAllState){restoreShieldBetweenBattles(this.slot);
}
const wpnSpec=totals.resolvedGear.weapon||ITEMS_BY_ID.wpn_01;
this._syncWeaponTrailElement(equippedMap?.weapon?wpnSpec:null);
const ringSpec=
totals.resolvedGear.ring||
(this.mpMatch&&this.mpMatch.playerRole==='foe'?ITEMS_BY_ID.rng_05:null);
const normalizedRingSpells=Array.isArray(ringSpec?.spells)
?ringSpec.spells
.map((s)=>{const id=String(s.spellId||s.spell||s.id||'').toLowerCase();
return id?{id,tier:Number(s.tier??s.level??1)}:null;
})
.filter(Boolean)
:[];
const ringControllerSpec=ringSpec&&normalizedRingSpells.length>0
?{id:ringSpec.id,name:ringSpec.name,baseCooldownSec:ringSpec.baseCooldownSec,spells:normalizedRingSpells,}
:null;
const dbFoe=getFoeById(encSpec.foeId)||getFoeById('foe_09');
const rigClass=dbFoe?.rigClass||'RIG_A_KNIGHT';
const rawChainIds=[...(dbFoe?.combatProfile?.normalChains||['A1']),...(dbFoe?.combatProfile?.furyChains||[]),...(rigClass==='RIG_D_GIANT'&&encSpec.foeId!=='foe_25'?['D1','D2','D3']:[]),];
const chainIds=[...new Set(rawChainIds)];
const resolvedChains=chainIds
.map((cid)=>ATTACK_CHAINS[cid])
.filter(Boolean);
const elemType=encSpec.darkElementRatio
?'dark'
:(dbFoe?.combatProfile?.innateElements?.[0]||null);
const elemDmg=encSpec.darkElementRatio
?Math.round(encSpec.slashDamage*encSpec.darkElementRatio)
:Math.round(encSpec.slashDamage*0.30*(elemType?1:0));
const standoff=resolveCombatStandoffPositions(nodeId,rigClass);
const playerCombatPos=standoff.playerPos;
const foeSpawnPos=standoff.foePos;
Vec3.copy(this.combatPlayerAnchor,playerCombatPos);
Vec3.copy(this.combatFoeAnchor,foeSpawnPos);
this.playerLateralSpring.snap(0);
this.playerLungeSpring.snap(0);
this.playerLungeHoldSec=0;
this.foeLungeSpring.snap(0);
this._pendingVictoryModal=null;
if(this._pendingGearTransfer?.mode==='SHEATHE'){this._flushPendingGearTransfer({immediate:true});
}
const wasGearStowedOnEngage=Boolean(this.sceneActors.hero?._gearStowedOnBack);
const isFoeRole=Boolean(this.mpMatch&&this.mpMatch.playerRole==='foe');
const shouldPlayUnsheathe=!skipIntro&&wasGearStowedOnEngage&&!isFoeRole;
if(this.sceneActors.hero){this.sceneActors.hero.visible=true;
this.sceneActors.hero._inStorePortraitStage=false;
this.sceneActors.hero.desiredIdleClip='Idle_Combat';
if(!shouldPlayUnsheathe){this._pendingGearTransfer=null;
this._setKnightGearStowedOnBack(this.sceneActors.hero,false,{smoothTransferSec:0});
}
const heroYaw=computeYawFacing(playerCombatPos,foeSpawnPos);
const heroRot=Quat.setAxisAngle(Quat.create(),[0,1,0],heroYaw);
this.sceneActors.hero.setTransform(playerCombatPos,heroRot,1.0);
}
if(this.sceneActors.foe){this.sceneActors.foe.visible=true;
this.sceneActors.foe.desiredIdleClip='Idle_Combat';
const foeYaw=computeYawFacing(foeSpawnPos,playerCombatPos);
const foeRot=Quat.setAxisAngle(Quat.create(),[0,1,0],foeYaw);
this.sceneActors.foe.setTransform(foeSpawnPos,foeRot,1.0);
}
this.renderer.camera.setCombatAnchors(playerCombatPos,foeSpawnPos,{rigClass,foeScale:isFoeRole?(dbFoe?.scale||1.35):(dbFoe?.scale??1.0),isFoePvp:isFoeRole,});
const prevFSM=this.combatFSM;
this._lastDuelPerformanceReport=null;
this.combatFSM=new CombatFSM({rng:this.rng,prologueSafety:Boolean(isPrologue&&!this.mpMatch&&!this.survivorSession&&!this._springTideRouteArmed),strictOpposingParryOnly:this.settings.allowColinearParry===true?false:true,mode:this.survivorSession?'SURVIVAL':(this.mpMatch?'ARENA_PVP':'CAMPAIGN'),ebbIndex:this.slot.ebb||1,survivorWave:this.survivorSession?.wave??0,initialSuperMeter:isPrologue?0:(this.slot.superMeter??0),inputController:this.combatInput,onEvent:(evt)=>this._onCombatEvent(evt,dbFoe),playerSpec:{maxHP:isPrologue?600:totals.maxHP,currentHP:preserveAllState&&prevFSM
?prevFSM.player.hp
:(isPrologue?600:(this.survivorSession?this.survivorSession.persistentHP:this.slot.currentHP)),totalAttackStat:totals.rawPhysicalDamage,weapon:{id:wpnSpec.id,name:wpnSpec.name,element:wpnSpec.element?.type||null,elementBonus:wpnSpec.element?.amount||0,audioProfile:wpnSpec.audioProfile,visualRecipe:wpnSpec.visualRecipe,},totalShieldStat:totals.maxShieldHP,shieldResistances:totals.shieldResistances,hasBluntShieldMod:totals.resolvedGear.shield?.id==='shd_02',totalMagicStat:totals.totalStats.magic,ring:ringControllerSpec,xpGearMultiplier:totals.enchantments.xpGlobalMultiplier,goldPlusBonus:totals.enchantments.goldBonus,equippedItems:EQUIP_SLOTS
.filter((sl)=>Boolean(equippedMap[sl]))
.map((sl)=>{const id=equippedMap[sl];
const rec=this.slot.itemProgress[id]||{xp:0,masteredCycle:-1};
const targetXP=getItemMasteryTargetXP(id,this.slot.ngPlusCycle);
return{slot:sl,id,name:ITEMS_BY_ID[id]?.name||id,masteryXP:isItemMasteredInCycle(this.slot,id)?targetXP:rec.xp,masteryTargetXP:targetXP,xpGainMultiplier:totals.enchantments.slotXpGainMultipliers[sl]??1.0,};
}),},foeSpec:{id:encSpec.foeId,name:dbFoe?.name||'Wrecker',level:encSpec.level,rig:rigClass,maxHP:encSpec.maxHP,slashDamage:encSpec.slashDamage,elementalType:elemType,elementalDamage:elemDmg,immunities:dbFoe?.combatProfile?.innateImmunities||[],resistances:dbFoe?.combatProfile?.innateResistances||[],weaknesses:dbFoe?.combatProfile?.vulnerableElements||[],weaknessMultipliers:encSpec.foeId==='foe_25'?{fire:1.5}:null,isKeeper:encSpec.foeId==='foe_07',isFirstKeeperKillRun:Boolean(encSpec.midFightLensChoiceAtHPFraction),immuneToAllElements:Boolean(encSpec.magicAndElementalImmune),isCantor:encSpec.foeId==='foe_08',parriesRequiredToBreak:dbFoe?.combatProfile?.baseParriesToBreak??2,undisarmable:encSpec.foeId==='foe_25',speedScalar:encSpec.animRate??1.0,chains:resolvedChains.length>0?resolvedChains:null,},});
if(preserveAllState&&prevFSM){this.combatFSM.player.hp=prevFSM.player.hp;
this.combatFSM.player.shieldHP=prevFSM.player.shieldHP;
this.combatFSM.player.shieldBroken=prevFSM.player.shieldBroken;
this.combatFSM.magicController.cooldownRemainingSec=
prevFSM.magicController.cooldownRemainingSec;
}
this.combatInput.drainIntents();
this.combatInput.stabTestCallback=(x,yUp,bullseyeOnly)=>
this.combatFSM?.stabManager.hitTest(x,yUp,bullseyeOnly)??false;
this.combatPaused=false;
this._activeFoeTelegraph=null;
this.audio?.resetCombatVocals?.();
this.audio?.preloadCombatVocals?.({foeId:dbFoe?.id,rigClass});
this.combatFSM.engageCombat(skipIntro);
this.audio?.playCombatVocal?.('FOE_TAUNT',{foeId:dbFoe?.id,rigClass});
if(this.sceneActors.hero){if(shouldPlayUnsheathe){this.sceneActors.hero.desiredIdleClip='Idle_Combat';
playBestClip(this.sceneActors.hero,['Draw_Unsheathe','Intro_Taunt','Idle_Combat'],{loop:false,speed:1.0,restart:true,crossFade:0.08,});
this._pendingGearTransfer={mode:'UNSHEATHE',remainSec:0.34};
}else{playBestClip(this.sceneActors.hero,['Idle_Combat'],{loop:true,speed:1.0,restart:false,});
}
}
if(this.sceneActors.foe){const introCandidates=resolveBossIntroTauntCandidates(encSpec.foeId);
const hasBespokeBossIntro=Boolean(BOSS_INTRO_TAUNT_BY_FOE_ID[encSpec.foeId]);
if(!skipIntro||hasBespokeBossIntro){this.sceneActors.foe.desiredIdleClip='Idle_Combat';
playBestClip(this.sceneActors.foe,introCandidates,{loop:false,speed:1.0,restart:true,});
this._lastBossIntroTaunt={foeId:encSpec.foeId,candidates:[...introCandidates],playedClip:this.sceneActors.foe.activeAnim?.name||null,hasBespokeBossIntro,};
}else{playBestClip(this.sceneActors.foe,['Idle_Combat'],{loop:true,speed:1.0,restart:false,});
}
}
this.renderer.camera.setState(isFoeRole
?(CAMERA_STATES.FOE_PVP_STANDOFF||CAMERA_STATES.NEUTRAL_STANDOFF)
:(skipIntro?CAMERA_STATES.NEUTRAL_STANDOFF:CAMERA_STATES.ENGAGE_INTRO),{snap:skipIntro||isFoeRole}
);
this.renderer.camera.update(0.001);
if(this.mpMatch&&this.mpMatch.playerRole==='foe'){this.phase='ARENA_PVP';
const activePvpSpec=this.mpMatch.getActivePlayableFoeSpec();
this.arenaFoeCtrl=new ArenaFoeController(activePvpSpec?.tier||this.mpMatch.selectedFoeTier,this.rng);
if(activePvpSpec){this.arenaFoeCtrl.tierSpec=Object.freeze({tier:activePvpSpec.tier??1,id:activePvpSpec.foeId||encSpec.foeId,name:activePvpSpec.name||dbFoe?.name||'Wrecker',rig:dbFoe?.rigClass||activePvpSpec.rig||'RIG_A_KNIGHT',attackBonus:activePvpSpec.attackBonus??25,chopElement:activePvpSpec.chopElement||null,chopElemBonus:activePvpSpec.chopElemBonus||0,unblockableFinisher:Boolean(activePvpSpec.unblockableFinisher),maxPips:activePvpSpec.maxChainDots||3,speedScalar:activePvpSpec.speedScalar||1.0,});
this.arenaFoeCtrl.resetRound();
}
this.combatFSM.mode='ARENA_PVP';
this.combatFSM.arenaFoeController=this.arenaFoeCtrl;
this.ui?.showScreen(UI_SCREENS.ARENA_PVP,{subMode:'FOE_COMBAT',foeId:encSpec.foeId,});
this._syncArenaFoeHUD();
}else{this.phase='COMBAT';
this._syncCombatHUD();
this.ui?.showScreen(UI_SCREENS.COMBAT,{nodeId,foeId:encSpec.foeId,rigClass,});
if(isPrologue&&encSpec.foeId==='foe_17'){const calloutText="THE SHINGLE REEVE — BOARDING MASTER";
this._lastPrologueChampionCallout=calloutText;
this.ui?.combatHUD?.showCallout?.(calloutText,'gold',{subAlert:true,durationMs:2800});
}
}
const initShieldRatio=
this.combatFSM.player.shieldBroken||this.combatFSM.player.maxShieldHP<=0
?0.0
:clamp(this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP,0.0,1.0);
this._lastShieldDamageRatio=initShieldRatio;
this.renderer?.setShieldDamageRatio?.('hero',initShieldRatio);
return this.combatFSM;
}
_getActorHurtboxAABB(actor,fallbackPos,scaleHint=1.0){const live=actor?.computeWorldHurtboxBounds?.();
if(live?.min&&live?.max){return live;
}
const pos=actor?.position||fallbackPos||[0,0,0];
const hw=0.36*scaleHint;
const h=1.82*scaleHint;
return{min:[pos[0]-hw,pos[1]+0.12,pos[2]-hw],max:[pos[0]+hw,pos[1]+h,pos[2]+hw],center:[pos[0],pos[1]+h*0.52,pos[2]],radius:hw*1.4,};
}
_compute3DContactPoint(mode='player_to_foe',dbFoe=null){const hero=this.sceneActors.hero;
const foe=this.sceneActors.foe;
if(mode==='foe_to_player'&&foe){const defBox=this._getActorHurtboxAABB(hero,this.combatPlayerAnchor,1.0);
const[bBase,bTip]=foe.getWeaponBladeSegmentWorld(1.35);
return clampBladeSegmentToHurtbox(bBase,bTip,defBox.min,defBox.max);
}
if(hero){const wpnSpec=ITEMS_BY_ID[this.slot.equipped?.weapon||'wpn_01'];
const bladeLen=wpnSpec?.visualRecipe?.length??1.15;
const[bBase,bTip]=hero.getWeaponBladeSegmentWorld(bladeLen);
const tid=dbFoe?.id||this.combatFSM?.foe?.id||this.currentEncounterSpec?.foeId||null;
const tScale=dbFoe?.scale??(tid?getFoeById(tid)?.scale:1.0)??1.0;
const defBox=this._getActorHurtboxAABB(foe,this.combatFoeAnchor,tScale);
return clampBladeSegmentToHurtbox(bBase,bTip,defBox.min,defBox.max);
}
const mid=Vec3.lerp(Vec3.create(),this.renderer.camera.playerRoot,this.renderer.camera.foeRoot,0.55
);
mid[1]+=1.25;
return mid;
}
_seekActorClipTime(inst,targetTimeSec){if(!inst||!inst.activeAnim)return 0;
const dur=Math.max(0.05,inst.activeAnim.duration||0.60);
const t=clamp(targetTimeSec,0.0,Math.max(0.0,dur-0.02));
inst.animTime=t;
inst._blendDuration=0;
inst._blendFromTranslations=null;
inst._blendFromRotations=null;
inst._oneShotCompletedPendingIdle=false;
inst._sampleAnimation?.(inst.activeAnim,t);
inst.updateMatrices?.();
if(inst._threeActiveAction){inst._threeActiveAction.time=t;
inst._threeMixer?.update?.(0);
if(inst._threeRoot){inst._threeRoot.position.set(inst.position[0],inst.position[1],inst.position[2]);
inst._threeRoot.quaternion.set(inst.rotation[0],inst.rotation[1],inst.rotation[2],inst.rotation[3]);
inst._threeRoot.scale.set(inst.scale[0],inst.scale[1],inst.scale[2]);
inst._threeRoot.updateMatrixWorld?.(true);
if(typeof this.renderer?._syncThreeAttachmentForInstance==='function'){for(const att of inst.attachments.values()){this.renderer._syncThreeAttachmentForInstance(inst,inst._threeRoot,att);
}
}
}
}
return t;
}
_syncPlayerStrikeApexAndContact({clips,speed=1.20,lungeTargetM=0.44,lungeHoldSec=0.28,visualHitstopSec=0.028,wpnSpec=null,wpnWeight=null,dbFoe=null,useAltApex=false,}={}){const hero=this.sceneActors.hero;
this.playerBlockSkidHoldSec=0;
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,lungeHoldSec);
this.playerLungePeakM=lungeTargetM;
this.playerLungeSpring.target=lungeTargetM;
this.playerLungeSpring.value=Math.max(this.playerLungeSpring.value,lungeTargetM*0.88);
const cam=this.renderer?.camera;
if(hero&&cam){const pFwd=cam.playerForward||[0,0,-1];
const pRight=cam.playerRight||[1,0,0];
const latOffset=this.playerLateralSpring?.value||0;
const pLunge=this.playerLungeSpring.value;
const sp=[this.combatPlayerAnchor[0]+pRight[0]*latOffset+pFwd[0]*pLunge,this.combatPlayerAnchor[1],this.combatPlayerAnchor[2]+pRight[2]*latOffset+pFwd[2]*pLunge,];
const sYaw=computeYawFacing(this.combatPlayerAnchor,this.combatFoeAnchor);
hero.setTransform(sp,Quat.setAxisAngle(Quat.create(),[0,1,0],sYaw),1.0);
}
playBestClip(hero,clips,{loop:false,speed,restart:true,crossFade:0.04});
let apexFrac=0.40;
let animTimeSec=0;
let bladeTipWorld=null;
if(hero?.activeAnim){const spec=resolveStrikeApexSpec(hero.activeAnim.name);
apexFrac=useAltApex&&spec.altApexFrac?spec.altApexFrac:spec.apexFrac;
const leadFrac=clamp(useAltApex&&spec.altApexFrac?spec.altApexFrac-0.14:spec.leadFrac,0.0,Math.max(0.0,apexFrac-0.04)
);
const dur=Math.max(0.10,hero.activeAnim.duration||0.60);
const bladeLen=wpnSpec?.visualRecipe?.length??1.15;
const spanScale=wpnWeight?.ribbonSpanScale??1.05;
const paletteKey=resolveTrailPaletteKey(wpnSpec);
const nowSec=this.renderer?.elapsedTime??0;
const sweepSamples=4;
for(let s=0;s<=sweepSamples;s+=1){const u=s / sweepSamples;
const frac=leadFrac+(apexFrac-leadFrac)*u;
animTimeSec=this._seekActorClipTime(hero,dur*frac);
const[rawBase,rawTip]=hero.getWeaponBladeSegmentWorld(bladeLen);
if(s===sweepSamples){bladeTipWorld=[rawTip[0],rawTip[1],rawTip[2]];
}
if(this.renderer?.vfx?.pushBladeSample){const[scaledBase,scaledTip]=computeScaledRibbonSegment(rawBase,rawTip,spanScale);
const sampleTime=nowSec-(1.0-u)*0.075;
this.renderer.vfx.pushBladeSample('player_sword',scaledBase,scaledTip,sampleTime,paletteKey);
}
}
}
if(visualHitstopSec>0){this.hitstopTimerSec=Math.max(this.hitstopTimerSec,visualHitstopSec);
if(this.renderer?.camera){this.renderer.camera.hitstopRemaining=Math.max(this.renderer.camera.hitstopRemaining||0,visualHitstopSec
);
}
}
const apexContactPos=this._compute3DContactPoint('player_to_foe',dbFoe);
this._lastStrikeApexSync={actor:'hero',clipName:hero?.activeAnim?.name||null,apexFrac,animTimeSec,lungeM:this.playerLungeSpring.value,bladeTipWorld,contactPos:[apexContactPos[0],apexContactPos[1],apexContactPos[2]],hitstopSec:visualHitstopSec,};
return apexContactPos;
}
_syncFoeStrikeApexAndContact(dbFoe=null,visualHitstopSec=0){const foe=this.sceneActors.foe;
const cam=this.renderer?.camera;
if(foe&&cam){this.foeLungeSpring.target=Math.max(this.foeLungeSpring.target,0.42);
this.foeLungeSpring.value=Math.max(this.foeLungeSpring.value,0.38);
const pFwd=cam.playerForward||[0,0,-1];
const tp=[this.combatFoeAnchor[0]-pFwd[0]*this.foeLungeSpring.value,this.combatFoeAnchor[1],this.combatFoeAnchor[2]-pFwd[2]*this.foeLungeSpring.value,];
const tYaw=computeYawFacing(this.combatFoeAnchor,this.combatPlayerAnchor);
foe.setTransform(tp,Quat.setAxisAngle(Quat.create(),[0,1,0],tYaw),1.0);
}
if(foe?.activeAnim&&!foe.animLoop){this._seekActorClipTime(foe,resolveFoeStrikeApexTime(foe.activeAnim.name,foe.activeAnim.duration||0.60));
// the follow-through plays at the clip's own speed again (the active window may have slowed or sped it to the apex)
if(foe._activeSwingSpeedFor&&Number.isFinite(foe._preActiveSwingSpeed))foe.animSpeed=foe._preActiveSwingSpeed;
foe._activeSwingSpeedFor=null;
}
if(visualHitstopSec>0&&this.renderer?.camera){this.hitstopTimerSec=Math.max(this.hitstopTimerSec,visualHitstopSec);
this.renderer.camera.hitstopRemaining=Math.max(this.renderer.camera.hitstopRemaining||0,visualHitstopSec
);
}
return this._compute3DContactPoint('foe_to_player',dbFoe);
}
_applyBossEnrageAura(intensity=0.0,palette=null){const safeIntensity=Number.isFinite(intensity)&&intensity>0?+intensity.toFixed(4):0.0;
const safePalette=safeIntensity>0?palette:null;
this._lastBossEnrageAura={actorId:'foe',intensity:safeIntensity,palette:safePalette,};
this.renderer?.setBossEnrageAura?.('foe',safeIntensity,safePalette);
}
_syncBossEnrageAura(){if(!this.combatFSM||!this.sceneActors?.foe){this._applyBossEnrageAura(0.0,null);
return;
}
const{intensity,palette}=resolveBossEnrageAuraState(this.combatFSM.foe,this.combatFSM.state
);
this._applyBossEnrageAura(intensity,palette);
}
_onCombatEvent(evt,dbFoe){const hero=this.sceneActors.hero;
const foe=this.sceneActors.foe;
const wpnId=this.slot.equipped?.weapon||'wpn_01';
const isFoeStrikeEvt=
evt.type==='PLAYER_HIT'||
(evt.type==='BANNER_CALLOUT'&&
(String(evt.banner||'').includes('Blocked')||
String(evt.banner||'').includes('Shield Broken')));
const contactPos=this._compute3DContactPoint(isFoeStrikeEvt?'foe_to_player':'player_to_foe',dbFoe
);
if(this._pendingGearTransfer?.mode==='UNSHEATHE'&&
(evt.type==='PLAYER_DODGE_START'||
evt.type==='PLAYER_BLOCK_START'||
evt.type==='PLAYER_PARRY_SUCCESS'||
evt.type==='FOE_GUARD_DEFLECTED'||
evt.type==='PLAYER_WHIFF_SLASH'||
evt.type==='PLAYER_SLASH_HIT'||
evt.type==='PLAYER_HIT'||
(evt.type==='STATE_CHANGED'&&
(evt.to===DUEL_STATES.MAGIC_RUNE_CANVAS||
evt.to===DUEL_STATES.SUPER_SEQUENCE||
evt.to===DUEL_STATES.SWORD_CLASH_QTE)))
){this._flushPendingGearTransfer({immediate:false});
}
switch(evt.type){case 'BOSS_INTRO_TAUNT':{if(foe){const introCands=
evt.candidates||resolveBossIntroTauntCandidates(evt.foeId||dbFoe?.id);
foe.desiredIdleClip='Idle_Combat';
playBestClip(foe,introCands,{loop:false,speed:1.0,restart:true});
this._lastBossIntroTaunt={foeId:evt.foeId||dbFoe?.id||null,candidates:[...introCands],playedClip:foe.activeAnim?.name||null,hasBespokeBossIntro:Boolean(evt.hasBespokeBossIntro),};
}
break;
}
case 'STATE_CHANGED':{if(evt.to===DUEL_STATES.FOE_WINDUP&&this.combatFSM?.currentSwing){this.renderer?.vfx?.clearTrail?.('foe_sword');
this.renderer?.vfx?.clearTrail?.('foe_offhand');
const sw=this.combatFSM.currentSwing;
if(sw.isArenaPvpSwipe||(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe')){this._pvpFoeTrailRemainSec=Math.max(this._pvpFoeTrailRemainSec,(sw.scaledWindupSec||0.50)+0.28
);
const sliderVal=sw.speedPowerSlider??this.arenaFoeCtrl?.speedPowerSlider??0;
if(sliderVal>=0.65){const tAnchor=foe?.position||this.combatFoeAnchor||[0,0,-1.5];
const pvpSlamGround=[tAnchor[0],(tAnchor[1]??0)+0.03,tAnchor[2]+0.65];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(pvpSlamGround,{radius:1.95,color:[1.0,0.56,0.22],count:36,});
}
}
const{candidates,speed,matchedClipName}=resolveFoeSwingAnimAndSpeed(sw,dbFoe,foe
);
playBestClip(foe,candidates,{loop:false,speed,restart:true});
this._lastFoeSwingRouting={swingName:sw.moveName||sw.name||'Strike',attackCategory:sw.attackCategory||'WEAPON_LIGHT',blockBehavior:sw.blockBehavior||'BLOCKABLE',candidates:[...candidates],matchedClipName,playedClip:foe?.activeAnim?.name||null,speed,};
const isHeavyFoeSw=sw.attackCategory==='WEAPON_HEAVY'||Boolean(sw.isChop);
this._playFoeSwingAudio(dbFoe,{isHeavy:isHeavyFoeSw});
this.audio?.playCombatVocal?.(isHeavyFoeSw?'FOE_HEAVY_ATTACK':'FOE_ATTACK',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass}
);
const isUnblockable=sw.blockBehavior==='GUARD_CRUSH_UNBLOCKABLE';
const isUnparryable=sw.parryable===false||isUnblockable;
if(isUnparryable){const isKick=String(sw.attackCategory||'').includes('KICK');
const tPos=foe?.position||this.combatFoeAnchor||[0,0,-1.05];
const glintPos=[tPos[0],tPos[1]+(isKick?0.58:1.34),tPos[2]+0.36];
this.renderer?.vfx?.spawnElementalBurst?.(glintPos,isUnblockable?'drain':'fire');
this.renderer?.triggerContactFlash?.(glintPos);
this._lastTelegraphGlint={kind:isUnblockable?'CRIMSON_UNBLOCKABLE':'AMBER_UNPARRYABLE',pos:glintPos,swingName:sw.name||sw.moveName||'Strike',};
}else{const[,bladeTip]=foe?.getWeaponBladeSegmentWorld?.(1.30)||[contactPos,contactPos];
const glintPos=bladeTip||contactPos;
this.renderer?.vfx?.spawnParrySparks?.(glintPos,[0,0.65,0.75],12);
this._lastTelegraphGlint={kind:'SILVER_PARRYABLE',pos:glintPos,swingName:sw.name||sw.moveName||'Strike',};
}
}else if(evt.to===DUEL_STATES.FOE_STEPBACK){playBestClip(foe,['Stepback_Retreat','Dodge_Left','Idle_Combat'],{loop:false,speed:1.15,restart:true,});
}else if(evt.to===DUEL_STATES.BREAK_STUN_WINDOW){this._activeFoeTelegraph=null;
this.audio?.playCombatVocal?.('FOE_STAGGER',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass});
if(foe)foe.desiredIdleClip='Dizzy_Stun_Open';
playBestClip(foe,['Dizzy_Stun_Open','Parry_Staggered_Open'],{loop:true,speed:1.0,restart:true});
this.renderer.camera.setState(CAMERA_STATES.PARRY_BREAK);
}else if(evt.to===DUEL_STATES.SWORD_CLASH_QTE){this._activeFoeTelegraph=null;
playBestClip(hero,CLASH_STRAIN_CLIP_CANDIDATES,{loop:true,restart:true});
playBestClip(foe,CLASH_STRAIN_CLIP_CANDIDATES,{loop:true,restart:true});
this.renderer.camera.setState(CAMERA_STATES.SWORD_CLASH_QTE);
this.audio.playSFX('clash_lock_tick');
}else if(evt.to===DUEL_STATES.STAB_OPPORTUNITY){this._activeFoeTelegraph=null;
this.renderer.camera.setState(CAMERA_STATES.STAB_OPPORTUNITY,{focusPoint:contactPos});
}else if(evt.to===DUEL_STATES.MAGIC_RUNE_CANVAS){this._activeFoeTelegraph=null;
this.renderer.camera.setState(CAMERA_STATES.MAGIC_RUNE_CANVAS);
this.audio.setSlowMoDucking(true);
this._syncCombatHUD();
}else if(evt.from===DUEL_STATES.MAGIC_RUNE_CANVAS){this.audio.setSlowMoDucking(false);
this._syncCombatHUD();
}else if(evt.to===DUEL_STATES.FINISHING_BONUS_PHASE){this._activeFoeTelegraph=null;
this.renderer.camera.setState(CAMERA_STATES.FINISHING_BONUS);
}else if(evt.to===DUEL_STATES.NEUTRAL_STANDOFF){this._activeFoeTelegraph=null;
this.audio?.playCombatVocal?.('FOE_TAUNT',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass});
const desiredHeroIdle=this.combatFSM?.block?.held?'Block_Idle':'Idle_Combat';
if(hero)hero.desiredIdleClip=desiredHeroIdle;
if(foe)foe.desiredIdleClip='Idle_Combat';
if(!isActorPlayingOneShot(hero)){playBestClip(hero,[desiredHeroIdle,'Idle_Combat'],{loop:true,speed:1.0,restart:false});
}
if(!isActorPlayingOneShot(foe)){playBestClip(foe,['Idle_Combat'],{loop:true,speed:1.0,restart:false});
}
const isFoePvpNow=Boolean(this.mpMatch&&this.mpMatch.playerRole==='foe');
this.renderer.camera.setState(isFoePvpNow
?(CAMERA_STATES.FOE_PVP_STANDOFF||CAMERA_STATES.NEUTRAL_STANDOFF)
:CAMERA_STATES.NEUTRAL_STANDOFF
);
}else if(evt.to===DUEL_STATES.KEEPER_LENS_CHOICE){this._showDiegeticThroneChoice();
}
break;
}
case 'PLAYER_DODGE_START':{const isLeft=evt.side==='LEFT';
this.playerLateralSpring.target=isLeft?-0.46:0.46;
this.renderer.camera.setState(isLeft?CAMERA_STATES.DODGE_LEFT:CAMERA_STATES.DODGE_RIGHT);
playBestClip(hero,[isLeft?'Dodge_Left':'Dodge_Right'],{loop:false,speed:1.15,restart:true,});
break;
}
case 'PLAYER_DODGE_END':{this.playerLateralSpring.target=0.0;
break;
}
case 'PLAYER_BLOCK_START':{if(hero)hero.desiredIdleClip='Block_Idle';
playBestClip(hero,['Block_Idle'],{loop:true,speed:1.0,restart:true,crossFade:0.08,});
break;
}
case 'PLAYER_BLOCK_END':{if(hero)hero.desiredIdleClip='Idle_Combat';
if(!isActorPlayingOneShot(hero)){playBestClip(hero,['Idle_Combat'],{loop:true,speed:1.0,restart:false,crossFade:0.12,});
}
break;
}
case 'SHIELD_BLOCKED':{const isHeavy=Boolean(evt.isHeavy);
const skidM=evt.knockbackSkidM??(isHeavy?-0.28:-0.14);
const blockContact=this._syncFoeStrikeApexAndContact(dbFoe,isHeavy?0.052:0.036);
this.playerLungeHoldSec=0;
this.playerBlockSkidHoldSec=isHeavy?0.24:0.16;
this.playerBlockSkidTargetM=skidM;
this.playerLungeSpring.target=skidM;
this.playerLungeSpring.value=Math.min(this.playerLungeSpring.value,skidM*0.65);
this.playerLungeSpring.vel-=isHeavy?2.6:1.5;
const cam=this.renderer?.camera;
if(hero&&cam){const pFwd=cam.playerForward||[0,0,-1];
const pRight=cam.playerRight||[1,0,0];
const latOffset=this.playerLateralSpring?.value||0;
const pSkid=this.playerLungeSpring.value;
const sp=[this.combatPlayerAnchor[0]+pRight[0]*latOffset+pFwd[0]*pSkid,this.combatPlayerAnchor[1],this.combatPlayerAnchor[2]+pRight[2]*latOffset+pFwd[2]*pSkid,];
const sYaw=computeYawFacing(this.combatPlayerAnchor,this.combatFoeAnchor);
hero.setTransform(sp,Quat.setAxisAngle(Quat.create(),[0,1,0],sYaw),1.0);
}
const footAnchor=hero?.position||this.combatPlayerAnchor||[0,0,1.025];
const bootDustPos=[footAnchor[0],(footAnchor[1]??0)+0.03,footAnchor[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(bootDustPos,{radius:0.68,color:[0.84,0.79,0.72],count:isHeavy?18:12,duration:0.30,});
const eqShieldId=
(this.slot.currentNodeId==='NODE_00'&&!this.slot.prologueCompleted
?PROLOGUE_LOADOUT.shield
:this.slot.equipped?.shield)||'shd_01';
const shieldMatClass=classifyShieldMaterial(ITEMS_BY_ID[eqShieldId]||eqShieldId);
this._lastShieldBlockSkid={isHeavy,knockbackSkidM:skidM,springTarget:this.playerLungeSpring.target,springValue:this.playerLungeSpring.value,bootDustRadius:0.68,bootDustPos,shieldMaterialClass:shieldMatClass,};
if(typeof this.audio?.playMaterialShieldBlock==='function'){this.audio.playMaterialShieldBlock(shieldMatClass,isHeavy);
}else{this.audio.playSFX('shield_block_thud');
}
this.ui?.combatHUD.flashShieldImpact();
playBestClip(hero,['Block_Impact'],{loop:false,restart:true});
this.renderer.vfx.spawnParrySparks(blockContact,[0,0.5,0.85],isHeavy?28:20);
const blockShieldRatio=
(evt.maxShieldHP??1)>0
?clamp((evt.shieldHP??0)/ Math.max(1,evt.maxShieldHP??1),0.0,1.0)
:0.0;
this._lastShieldDamageRatio=blockShieldRatio;
this.renderer?.setShieldDamageRatio?.('hero',blockShieldRatio);
this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT,{shieldDrain:evt.shieldDrain??1,shieldBroken:false,});
this.gamepad?.triggerRumble?.('SHIELD_BLOCK',isHeavy?1.15:1.0);
break;
}
case 'STATE_CHANGED':{if(evt.to===DUEL_STATES.SWORD_CLASH_QTE){this.gamepad?.triggerRumble?.('SWORD_CLASH',1.0);
}
break;
}
case 'PERFECT_PARRY':{this._perfectParryRumbleBattleTime=evt.battleTimeSec??-1;
this.audio?.playSFX?.('parry_perfect_ring',{weaponId:wpnId});
this.gamepad?.triggerRumble?.('PERFECT_PARRY',1.0);
break;
}
case 'CLASH_TUG_TAP':{this.audio?.playSFX?.('clash_lock_tick');
this.gamepad?.triggerRumble?.('SWORD_CLASH',0.85);
break;
}
case 'SHIELD_UNAVAILABLE_CLICK':{this._lastShieldUnavailableClick={battleTimeSec:evt.battleTimeSec??0};
this.ui?.combatHUD?.showCallout?.('SHIELD BROKEN!','crimson',{subAlert:true});
break;
}
case 'PARRY_MISSED_ANGLE':{this._lastParryMissedAngle={dir:evt.dir,trajectory:evt.trajectory??null,windowPhase:evt.windowPhase??null,dot:evt.dot??null,deviationFromOpposingDeg:evt.deviationFromOpposingDeg??null,idealOpposingDir:evt.idealOpposingDir??null,reason:evt.reason??null,};
this.ui?.combatHUD?.showCallout?.('WRONG PARRY ANGLE!','gold',{subAlert:true});
break;
}
case 'PLAYER_PARRY_SUCCESS':{this.renderer?.vfx?.clearTrail?.('player_sword');
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.20);
if(evt.isPerfectParry&&
this._perfectParryRumbleBattleTime!==(evt.battleTimeSec??-2)
){this._perfectParryRumbleBattleTime=evt.battleTimeSec??-1;
this.gamepad?.triggerRumble?.('PERFECT_PARRY',1.0);
}
playBestClip(hero,resolveParryClipCandidates(evt),{loop:false,speed:1.20,restart:true,});
break;
}
case 'FOE_GUARD_DEFLECTED':{this.renderer?.vfx?.clearTrail?.('player_sword');
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.24);
const wpnSpecDef=ITEMS_BY_ID[wpnId];
const wpnWeightDef=resolveWeaponWeightProfile(wpnSpecDef);
const deflectClip=evt.animClip||DIR_ANIM_CLIPS[evt.dir&7]||'Slash_L2R';
playBestClip(hero,[deflectClip,'Slash_L2R'],{loop:false,speed:1.35*wpnWeightDef.clipSpeedScale,restart:true,});
playBestClip(foe,['Block_Impact_Light','Block_Impact','Parry_Deflect'],{loop:false,speed:1.15,restart:true,});
this.audio.playSFX('parry_clang',{pitchScale:wpnWeightDef.sfxPitchScale,weaponId:wpnId});
this.renderer.vfx.spawnParrySparks(contactPos,[0,1,0],26);
if(wpnWeightDef.specialFeedback==='RELIC_AEGIS'){this.renderer.vfx.spawnElementalBurst(contactPos,'relic');
}
this.renderer.triggerContactFlash(contactPos);
this.ui?.combatHUD.showCallout('Deflected!','silver');
break;
}
case 'PLAYER_WHIFF_SLASH':{this.renderer?.vfx?.clearTrail?.('player_sword');
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.20);
const wpnObjWhiff=ITEMS_BY_ID[wpnId]||wpnId;
const wpnWeightWhiff=resolveWeaponWeightProfile(ITEMS_BY_ID[wpnId]);
const pan=(DIR_VECTORS[(evt.dir??0)&7]?.x||0)*0.55;
const whiffClip=evt.animClip||DIR_ANIM_CLIPS[(evt.dir??0)&7]||'Slash_L2R';
this._playWeaponSwingAudio(wpnObjWhiff,{pan,weaponId:wpnId,pitchScale:wpnWeightWhiff.sfxPitchScale,});
playBestClip(hero,[whiffClip,'Slash_L2R'],{loop:false,speed:1.32*wpnWeightWhiff.clipSpeedScale,restart:true,});
break;
}
case 'FINISHING_BONUS_SLASH':{this.renderer?.vfx?.clearTrail?.('player_sword');
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.24);
const pan=(DIR_VECTORS[evt.dir]?.x||0)*0.65;
const finClip=evt.animClip||DIR_ANIM_CLIPS[evt.dir&7]||'Slash_L2R';
const wpnObjFin=ITEMS_BY_ID[wpnId]||wpnId;
this._playWeaponSwingAudio(wpnObjFin,{pan,weaponId:wpnId});
this._playWeaponHitAudio(wpnObjFin,{pan,weaponId:wpnId});
playBestClip(hero,[finClip,'Slash_L2R'],{loop:false,speed:1.50,restart:true,});
playBestClip(foe,['Hit_React','Hit_React_Light'],{loop:false,speed:1.25,restart:true,});
this.renderer.vfx.spawnBloodAndArmorHit(contactPos,[pan,0.2,-1],2);
if(evt.damage){this.ui?.combatHUD.showDamageNumber(evt.damage,{element:evt.weaponElement});
}
break;
}
case 'BANNER_CALLOUT':{const b=evt.banner||'';
const wpnWeightBanner=resolveWeaponWeightProfile(ITEMS_BY_ID[wpnId]);
let tone='gold';
if(b.includes('Parry!')){tone=wpnWeightBanner.specialFeedback==='RELIC_AEGIS'?'cyan':'silver';
this.audio.playSFX('parry_clang',{pitchScale:wpnWeightBanner.sfxPitchScale,weaponId:wpnId,});
playBestClip(hero,resolveParryClipCandidates(evt),{loop:false,speed:1.20,restart:true});
const isInfParry=wpnWeightBanner.specialFeedback==='RELIC_AEGIS';
this.renderer.vfx.spawnParrySparks(contactPos,[0,1,0],isInfParry?60:52,{clashRing:true,ringRadius:1.35,accent:isInfParry?'cyan':'gold'}
);
if(isInfParry){this.renderer.vfx.spawnElementalBurst(contactPos,'relic');
}
this.renderer.triggerContactFlash(contactPos);
this.renderer.camera.setState(CAMERA_STATES.PARRY_SUCCESS);
this.renderer?.camera?.triggerImpactPunch?.({kind:'PARRY_SUCCESS',slashVector:[evt.swipeX||0,0],dirX:evt.swipeX||0,strength:0.52*wpnWeightBanner.cameraImpulseScale,intensity:0.52*wpnWeightBanner.cameraImpulseScale,});
}else if(b.includes('Parry Break')){tone='gold';
this.audio?.playSFX?.('parry_perfect_ring',{pitchScale:wpnWeightBanner.sfxPitchScale,weaponId:wpnId,});
this.audio.playSFX('parry_break_chord',{pitchScale:wpnWeightBanner.sfxPitchScale,weaponId:wpnId,});
const isInfBreak=wpnWeightBanner.specialFeedback==='RELIC_AEGIS';
this.renderer.vfx.spawnParrySparks(contactPos,[0,1,0],isInfBreak?72:64,{clashRing:true,ringRadius:1.85,accent:isInfBreak?'cyan':'gold'}
);
const breakGround=[contactPos[0],(foe?.position?.[1]??0)+0.03,contactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(breakGround,{radius:1.75,color:isInfBreak?[0.25,0.92,1.0]:[1.0,0.84,0.38],count:30,});
if(isInfBreak){this.renderer.vfx.spawnElementalBurst(contactPos,'relic');
}
this.renderer.triggerContactFlash(contactPos);
this.renderer.camera.setState(CAMERA_STATES.PARRY_BREAK);
this.renderer?.camera?.triggerImpactPunch?.({kind:'PARRY_BREAK',slashVector:[evt.swipeX||0,0],dirX:evt.swipeX||0,strength:0.92*wpnWeightBanner.cameraImpulseScale,intensity:0.92*wpnWeightBanner.cameraImpulseScale,});
}else if(b.includes('Dodge')){tone='cyan';
this.audio.playSFX('dodge_evade');
const curSw=this.combatFSM?.currentSwing;
if(curSw&&
(curSw.isChop||
curSw.attackCategory==='WEAPON_HEAVY'||
curSw.attackCategory==='GRAB_BITE'||
curSw.blockBehavior==='GUARD_CRUSH_UNBLOCKABLE')
){const slamGround=[contactPos[0],(hero?.position?.[1]??0)+0.03,contactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(slamGround,{radius:1.85,color:[1.0,0.58,0.24],count:34,});
}
}else if(b.includes('Blocked')){tone='silver';
if(!evt.fromShieldBlocked){const blockContact=this._syncFoeStrikeApexAndContact(dbFoe,0.036);
this.audio.playSFX('shield_block_thud');
this.ui?.combatHUD.flashShieldImpact();
playBestClip(hero,['Block_Impact'],{loop:false,restart:true});
this.renderer.vfx.spawnParrySparks(blockContact,[0,0.5,0.85],20);
this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT,{shieldDrain:1,shieldBroken:false});
}
}else if(b.includes('Shield Broken')){tone='crimson';
const breakContact=this._syncFoeStrikeApexAndContact(dbFoe,0.075);
this._lastShieldDamageRatio=0.0;
this.renderer?.setShieldDamageRatio?.('hero',0.0);
this.audio.playSFX('shield_shatter');
this.audio?.playCombatVocal?.('HERO_HIT');
playBestClip(hero,['Shield_Break_Stagger'],{loop:false,restart:true});
this.renderer.vfx.spawnShieldShatter(breakContact);
this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT,{shieldBroken:true});
this.gamepad?.triggerRumble?.('SHIELD_SHATTERED',1.0);
}else if(b==='Scratch!'){tone='silver';
this.renderer?.vfx?.clearTrail?.('player_sword');
const scrClip=evt.animClip||DIR_ANIM_CLIPS[(evt.dir??0)&7]||'Slash_L2R';
const scrSpec=ITEMS_BY_ID[wpnId];
const scrContact=this._syncPlayerStrikeApexAndContact({clips:[scrClip,'Slash_L2R'],speed:1.35*wpnWeightBanner.clipSpeedScale,lungeTargetM:0.28,lungeHoldSec:0.22,visualHitstopSec:0.022,wpnSpec:scrSpec,wpnWeight:wpnWeightBanner,dbFoe,});
this._playWeaponSwingAudio(scrSpec||wpnId,{weaponId:wpnId});
this._playWeaponHitAudio(scrSpec||wpnId,{weaponId:wpnId});
this.renderer.vfx.spawnParrySparks(scrContact,[0,1,0],18);
if(evt.damage){this.ui?.combatHUD.showDamageNumber(evt.damage,{element:evt.weaponElement});
}
}else if(b==='Missed!'){tone='silver';
this.playerLungeHoldSec=Math.max(this.playerLungeHoldSec,0.20);
const missClip=evt.animClip||DIR_ANIM_CLIPS[(evt.dir??0)&7]||'Slash_L2R';
this._playWeaponSwingAudio(ITEMS_BY_ID[wpnId]||wpnId,{weaponId:wpnId});
playBestClip(hero,[missClip,'Slash_L2R'],{loop:false,speed:1.30,restart:true});
this.audio?.playAnimationVocal?.(missClip,{isPlayer:true});
}else if(b==='HUGE HIT!'){this.audio.playSFX('hit_huge');
}else if(b==='MEGA HIT!'){this.audio.playSFX('hit_mega');
}else if(b==='ULTRA HIT!'){this.audio.playSFX('hit_ultra');
}else if(b==='Stab!'){tone='cyan';
this.renderer?.vfx?.clearTrail?.('player_sword');
const stabWpnSpec=ITEMS_BY_ID[wpnId];
const stabHitstop=+((wpnWeightBanner.baseHitstopSec??0.058)*1.12).toFixed(3);
const stabContact=this._syncPlayerStrikeApexAndContact({clips:['Stab_Thrust'],speed:1.15*wpnWeightBanner.clipSpeedScale,lungeTargetM:0.38,lungeHoldSec:0.30,visualHitstopSec:stabHitstop,wpnSpec:stabWpnSpec,wpnWeight:wpnWeightBanner,dbFoe,});
this.audio.playSFX('stab_pierce');
this.audio?.playCombatVocal?.('HERO_HEAVY_ATTACK');
this.audio?.playCombatVocal?.('FOE_STAGGER',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass});
this.renderer.vfx.spawnParrySparks(stabContact,[0,0.35,0.92],34);
this.renderer.vfx.spawnBloodAndArmorHit(stabContact,[0,0.2,-1],2);
this.renderer.triggerContactFlash(stabContact);
}else if(b==='SUPER READY!'){tone='cyan';
this.audio.playSFX('super_ready');
}else if(b==='Shock Stun!'){tone='cyan';
this.audio.playSFX('parry_break_chord',{pitchScale:1.12*(wpnWeightBanner.sfxPitchScale??1.0),weaponId:wpnId,});
}else if(b==='IMMUNE!'){tone='crimson';
}
this.ui?.combatHUD.showCallout(b,tone);
break;
}
case 'PLAYER_SLASH_HIT':{this.renderer?.vfx?.clearTrail?.('player_sword');
const finSpec=evt.finisherSpec||null;
const wpnSpecHit=ITEMS_BY_ID[wpnId];
const wpnWeight=evt.weightProfile||resolveWeaponWeightProfile(wpnSpecHit);
const isFinisher=Boolean(evt.combo?.isFinisher);
const isRiposte=Boolean(evt.isRiposte);
const isDodgeCounter=Boolean(evt.isDodgeCounter);
const tierRank=finSpec?.tierRank||evt.combo?.tierRank||1;
const lungeTargetM=finSpec
?finSpec.lungeTargetM+0.14
:isRiposte
?0.56
:isDodgeCounter
?0.52
:(evt.inSuperFlurry?0.52:0.44);
const lungeHoldSec=finSpec?finSpec.lungeHoldSec:isRiposte?0.32:0.26;
const escalation=
evt.escalation||
computeComboEscalationProfile(evt.combo,wpnWeight,evt.inSuperFlurry);
const rawVisualHitstopSec=finSpec&&!evt.inSuperFlurry
?finSpec.hitstopSec
:escalation.hitstopSec;
const visualHitstopSec=isRiposte
?Math.max(rawVisualHitstopSec,evt.riposteHitstopSec||PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec)
:rawVisualHitstopSec;
const slashDirX=DIR_VECTORS[evt.dir]?.x||0;
const pan=slashDirX*0.65;
const crescendo=evt.crescendo||computeComboCrescendoProfile(evt.combo,evt.inSuperFlurry);
const effectivePitchScale=+((wpnWeight.sfxPitchScale??1.0)*(crescendo.pitchMult??1.0)
).toFixed(4);
this._playWeaponSwingAudio(wpnSpecHit||wpnId,{pan,weaponId:wpnId,pitchScale:effectivePitchScale,});
this._playWeaponHitAudio(wpnSpecHit||wpnId,{pan,weaponId:wpnId,pitchScale:effectivePitchScale,});
const heroClips=evt.inSuperFlurry
?['Super_Strike',evt.animClip,'Combo_Finish_Heavy']
:isRiposte
?(evt.riposteCandidates||['Parry_Counter_Slash',evt.animClip,'Slash_UL2DR','Slash_L2R'])
:isFinisher
?[finSpec?.finisherClip,'Combo_Finish_Heavy',evt.animClip].filter(Boolean)
:[evt.animClip];
const baseClipSpd=evt.inSuperFlurry
?1.30
:isRiposte
?1.15
:isFinisher
?(tierRank>=3?1.02:tierRank===2?1.12:1.20)
:1.25;
const heroClipSpeed=
baseClipSpd*(wpnWeight.clipSpeedScale??1.0)*(crescendo.animSpeedMult??1.0);
this._lastComboCrescendo={hitNumber:crescendo.hitNumber,animSpeedMult:crescendo.animSpeedMult,pitchMult:crescendo.pitchMult,effectiveClipSpeed:heroClipSpeed,effectivePitchScale,isFinisher,};
const apexContactPos=this._syncPlayerStrikeApexAndContact({clips:heroClips,speed:heroClipSpeed,lungeTargetM,lungeHoldSec,visualHitstopSec,wpnSpec:wpnSpecHit,wpnWeight,dbFoe,useAltApex:Boolean(evt.inSuperFlurry&&(evt.combo?.hitNumber??1)%2===0),});
if(isRiposte){this.ui?.combatHUD?.showCallout?.(PERFECT_PARRY_RIPOSTE_SPEC.subAlertText,'riposte',{subAlert:true}
);
this.audio?.playSFX?.('parry_perfect_ring',{pitchScale:1.04*(wpnWeight.sfxPitchScale??1.0),weaponId:wpnId,});
this.audio.playSFX('parry_break_chord',{pitchScale:1.08*(wpnWeight.sfxPitchScale??1.0),weaponId:wpnId,});
this.renderer.vfx.spawnParrySparks(apexContactPos,[pan,0.45,0.85],64,{clashRing:true,ringRadius:1.65,accent:'cyan',});
const ripGround=[apexContactPos[0],(foe?.position?.[1]??0)+0.03,apexContactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(ripGround,{radius:1.55,color:[0.38,0.92,1.0],count:26,});
this.renderer.triggerContactFlash(apexContactPos);
const riposteStrength=0.78*(wpnWeight.cameraImpulseScale??1.0);
this.renderer?.camera?.triggerImpactPunch?.({kind:'PARRY_RIPOSTE',slashVector:[slashDirX,DIR_VECTORS[evt.dir]?.y||0],dirX:slashDirX,strength:riposteStrength,intensity:riposteStrength,});
this._lastParryRiposte={dir:evt.dir,playedClip:hero?.activeAnim?.name||null,riposteMultiplier:evt.riposteMultiplier||PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier,hitstopSec:visualHitstopSec,totalDamage:evt.damage.totalHitDmg,subAlertText:PERFECT_PARRY_RIPOSTE_SPEC.subAlertText,};
}else if(isDodgeCounter){this.ui?.combatHUD?.showCallout?.(DODGE_COUNTER_FLANK_SPEC.subAlertText,'dodge-counter',{subAlert:true}
);
this.renderer.vfx.spawnParrySparks(apexContactPos,[pan,0.40,0.80],52,{clashRing:true,ringRadius:1.42,accent:'cyan',});
const dodgeGround=[apexContactPos[0],(foe?.position?.[1]??0)+0.03,apexContactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(dodgeGround,{radius:1.32,color:[0.35,0.94,0.96],count:22,});
const dodgeCounterStrength=0.52*(wpnWeight.cameraImpulseScale??1.0);
this.renderer?.camera?.triggerImpactPunch?.({kind:'DODGE_COUNTER',slashVector:[slashDirX,DIR_VECTORS[evt.dir]?.y||0],dirX:slashDirX,strength:dodgeCounterStrength,intensity:dodgeCounterStrength,});
this._lastDodgeCounter={dir:evt.dir,dodgeSide:evt.dodgeSide||null,flankMultiplier:evt.dodgeCounterMultiplier||DODGE_COUNTER_FLANK_SPEC.damageMultiplier,totalDamage:evt.damage.totalHitDmg,subAlertText:DODGE_COUNTER_FLANK_SPEC.subAlertText,};
}
const hitElementType=evt.elementType||normalizeCombatElementType(evt.damage?.weaponElement);
const hitElementalDamage=evt.elementalDamage??evt.damage?.elemHitDmg??0;
const hitElementResisted=Boolean(evt.elementResisted??evt.damage?.elementResisted);
if(hitElementType){this.renderer?.vfx?.spawnElementalHitBurst?.(apexContactPos,hitElementType,hitElementResisted
);
if(hitElementResisted){this.ui?.combatHUD?.showCallout?.('RESISTED!','silver',{subAlert:true,elementType:hitElementType,elementResisted:true,});
}
this._lastElementalHitFeedback={elementType:hitElementType,elementalDamage:hitElementalDamage,elementResisted:hitElementResisted,hitWorldPos:[apexContactPos[0],apexContactPos[1],apexContactPos[2]],};
}
const slashVecForRecoil=DIR_VECTORS[evt.dir]||{x:0,y:0};
const isHeavyFoeRecoil=Boolean((isFinisher&&tierRank>=2)||
evt.inSuperFlurry||
wpnWeight.weightClass==='HEAVY'
);
const foeRecoilCandidates=resolveDirectionalHitReactCandidates({slashDirX:slashVecForRecoil.x??0,slashDirY:slashVecForRecoil.y??0,isHeavy:isHeavyFoeRecoil,});
playBestClip(foe,foeRecoilCandidates,{loop:false,speed:isHeavyFoeRecoil?(tierRank>=3?0.86:0.94):1.0,restart:true,});
if(this.foeLungeSpring){this.foeLungeSpring.vel-=
(isHeavyFoeRecoil?(tierRank>=3?2.4:1.4):0.45)*wpnWeight.cameraImpulseScale;
}
this._lastDirectionalHitReact={defender:'foe',candidates:foeRecoilCandidates,playedClip:foe?.activeAnim?.name||null,slashDirX:slashVecForRecoil.x??0,slashDirY:slashVecForRecoil.y??0,isHeavy:isHeavyFoeRecoil,};
this.audio?.playCombatVocal?.(isFinisher||isRiposte?'HERO_HEAVY_ATTACK':'HERO_ATTACK');
this.audio?.playCombatVocal?.(isHeavyFoeRecoil?'FOE_STAGGER':'FOE_HIT',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass}
);
this.renderer.vfx.spawnBloodAndArmorHit(apexContactPos,[pan,0.2,-1],tierRank);
if(wpnWeight.specialFeedback==='RELIC_AEGIS'){this.renderer.vfx.spawnElementalBurst(apexContactPos,'relic');
}else if(wpnWeight.specialFeedback==='BALLOON_BOUNCE'){this.renderer.vfx.spawnElementalBurst(apexContactPos,'rainbow');
if(this.foeLungeSpring)this.foeLungeSpring.vel-=0.85;
if(isFinisher)this.ui?.combatHUD.showCallout('SQUEAK!','cyan');
}else if(wpnWeight.specialFeedback==='FINGER_POKE'){this.renderer.vfx.spawnElementalBurst(apexContactPos,'drain');
const pokeGround=[apexContactPos[0],(foe?.position?.[1]??0)+0.03,apexContactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(pokeGround,{radius:isFinisher?1.80:1.15,color:[1.0,0.55,0.35],count:isFinisher?34:18,});
}
if(finSpec){this.gamepad?.triggerRumble?.('COMBO_FINISHER',tierRank>=3?1.15:tierRank===2?1.0:0.85
);
this.renderer.vfx.spawnParrySparks(apexContactPos,[pan,0.35,0.85],finSpec.sparkCount??escalation.sparkCount,{clashRing:true,minBurstCount:tierRank>=3?72:tierRank===2?60:52,ringRadius:tierRank>=3?1.95:tierRank===2?1.62:1.38,accent:wpnWeight.specialFeedback==='RELIC_AEGIS'?'cyan':'gold',}
);
this.renderer.triggerContactFlash(apexContactPos);
if(tierRank>=3){this.renderer.vfx.spawnElementalBurst(apexContactPos,evt.damage.weaponElement||'relic');
}
if(tierRank>=2){const groundPos=[apexContactPos[0],(foe?.position?.[1]??0)+0.03,apexContactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(groundPos,{radius:tierRank>=3?2.15:1.45,color:tierRank>=3?[1.0,0.86,0.42]:[0.55,0.90,1.0],count:tierRank>=3?44:28,});
}
}else if(evt.inSuperFlurry){this.gamepad?.triggerRumble?.('SUPER_STRIKE',1.0);
this.renderer.vfx.spawnParrySparks(apexContactPos,[pan,0.35,0.85],36);
this.renderer.triggerContactFlash(apexContactPos);
const superGround=[apexContactPos[0],(foe?.position?.[1]??0)+0.03,apexContactPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(superGround,{radius:1.65,color:[0.35,0.92,1.0],count:32,});
}else if(!isRiposte&&!isDodgeCounter){this.renderer.vfx.spawnParrySparks(apexContactPos,[pan,0.35,0.85],escalation.sparkCount
);
}
const subBoomTier=
evt.subBassBloomTier||
resolveSubBassImpactTier({isRiposte,isFinisher,tierRank,inSuperFlurry:Boolean(evt.inSuperFlurry),});
if(subBoomTier){this._triggerImpactSubBoom(subBoomTier,wpnId);
}
if(escalation.subCalloutText&&
!isRiposte&&
!isDodgeCounter&&
!hitElementResisted&&
!evt.inSuperFlurry
){this.ui?.combatHUD?.showCallout?.(escalation.subCalloutText,escalation.subCalloutTone||'gold',{subAlert:true}
);
}
const slashVec=DIR_VECTORS[evt.dir]||{x:0,y:0};
const punchStrength=escalation.cameraPunchStrength;
this._lastComboEscalation={...escalation,visualHitstopSec,punchStrength,};
this.renderer.camera.setState(CAMERA_STATES.COMBO_EXECUTION,{comboHit:evt.combo?.hitNumber||1,isFinisher,tierRank,finisherTier:finSpec?.tier||evt.combo?.tier||null,comboTier:finSpec?.tier||evt.combo?.tier||null,slashVector:[slashVec.x||0,slashVec.y||0],dirX:slashDirX,});
this.renderer?.camera?.triggerImpactPunch?.({kind:isFinisher?'FINISHER':'SLASH',finisherTier:isFinisher?(finSpec?.tier||'HUGE'):null,tierRank,slashVector:[slashVec.x||0,slashVec.y||0],dirX:slashDirX,strength:punchStrength,intensity:punchStrength,});
this.ui?.combatHUD.showDamageNumber(evt.damage.totalHitDmg,{element:evt.damage.weaponElement,elementType:hitElementType,elementalDamage:hitElementalDamage,physDamage:evt.damage.physHitDmg,physicalDamage:evt.damage.physHitDmg,elementResisted:hitElementResisted,});
if(this.slot.currentNodeId==='NODE_00'&&
(this.combatFSM?.metrics.counterHitsLanded??0)+1>=2
){const m=this.combatFSM?.metrics;
const hasRealCombatDefense=Boolean(m&&(m.parries+m.dodges+m.blocks+m.parryBreaks+m.dodgeBreaks+m.blockBreaks+m.clashWins+m.stabsLanded+m.scratches)>0);
const usePlayableEnrage=Boolean(this._rafId!==null||hasRealCombatDefense||this._forcePlayablePrologueEnrage||this.combatFSM?.forcePlayablePrologueEnrage);
if(!usePlayableEnrage){this._handlePrologueCounterComplete();
}else if(!this._prologueEnrageTriggered){this._triggerPrologueReeveEnrage(dbFoe);
}
}
break;
}
case 'PLAYER_HIT':{const hitSw=this.combatFSM?.currentSwing;
const isHeavyFoeImpact=Boolean(evt.isHeavy||
(hitSw&&
(hitSw.isChop||
hitSw.attackCategory==='WEAPON_HEAVY'||
hitSw.attackCategory==='GRAB_BITE'||
hitSw.blockBehavior==='GUARD_CRUSH_UNBLOCKABLE'))
);
this._playFoeHitPlayerAudio(dbFoe,{isHeavy:isHeavyFoeImpact});
this.audio?.playCombatVocal?.('HERO_HIT');
const foeHitContact=this._syncFoeStrikeApexAndContact(dbFoe,isHeavyFoeImpact?0.058:0.032
);
const heroRecoilCandidates=resolveDirectionalHitReactCandidates({slashDirX:evt.incomingDirX??0,slashDirY:evt.incomingDirY??-1,isHeavy:isHeavyFoeImpact,});
playBestClip(hero,heroRecoilCandidates,{loop:false,restart:true});
this._lastDirectionalHitReact={defender:'hero',candidates:heroRecoilCandidates,playedClip:hero?.activeAnim?.name||null,slashDirX:evt.incomingDirX??0,slashDirY:evt.incomingDirY??-1,isHeavy:isHeavyFoeImpact,};
this.renderer.vfx.spawnBloodAndArmorHit(foeHitContact,[0,0.2,1],isHeavyFoeImpact?2:1);
if(isHeavyFoeImpact){this.renderer.triggerContactFlash(foeHitContact);
const slamGround=[foeHitContact[0],(hero?.position?.[1]??0)+0.03,foeHitContact[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(slamGround,{radius:1.90,color:[1.0,0.45,0.20],count:38,});
}
this.ui?.combatHUD.showDamageNumber(evt.totalDmg,{nx:0.24,ny:0.30});
break;
}
case 'SUPER_ACTIVATED':{this.audio.playSFX('super_burst');
playBestClip(hero,['Super_Activation'],{loop:false});
const burstGround=[hero?.position?.[0]??0,(hero?.position?.[1]??0)+0.03,hero?.position?.[2]??0,];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(burstGround,{radius:2.30,color:[0.40,0.94,1.0],count:48,});
this.renderer.camera.setState(CAMERA_STATES.SUPER_SEQUENCE);
this.gamepad?.triggerRumble?.('SUPER_STRIKE',1.0);
break;
}
case 'MAGIC_CAST_SUCCESS':
case 'MAGIC_CAST':{if(evt.type==='MAGIC_CAST'&&evt.emittedSuccessCompanion){break;
}
const spellId=String(evt.spellId||'fire').toLowerCase();
const isSelfSpell=spellId==='heal'||spellId==='shield';
const cue=`magic_cast_${spellId}`;
this.audio.playSFX(cue);
playBestClip(hero,['Magic_Cast_Rune'],{loop:false,restart:true});
if(hero?.activeAnim){const castApex=resolveStrikeApexSpec('Magic_Cast_Rune');
this._seekActorClipTime(hero,(hero.activeAnim.duration||0.95)*castApex.apexFrac);
}
const pFwd=this.renderer?.camera?.playerForward||[0,0,-1];
const sPos=hero?.position||this.combatPlayerAnchor||[0,0,1.025];
const heroCastOrigin=[sPos[0]+pFwd[0]*(isSelfSpell?0.0:0.24),(sPos[1]??0)+1.15,sPos[2]+pFwd[2]*(isSelfSpell?0.0:0.24),];
const tid=dbFoe?.id||this.combatFSM?.foe?.id||this.currentEncounterSpec?.foeId||null;
const tScale=dbFoe?.scale??(tid?getFoeById(tid)?.scale:1.0)??1.0;
const tPos=foe?.position||this.combatFoeAnchor||[0,0,-1.025];
let foeChestPos=[tPos[0],(tPos[1]??0)+1.28*tScale,tPos[2]];
if(typeof foe?.getSocketWorldPosition==='function'){const chestPt=foe.getSocketWorldPosition('chest',STAB_SOCKETS.chest?.localOffset||[0,0.05,0.16]
);
if(chestPt){foeChestPos=[chestPt[0],chestPt[1],chestPt[2]];
}
}
if(typeof this.renderer?.vfx?.spawnSpellCastEffect==='function'){this.renderer.vfx.spawnSpellCastEffect(spellId,heroCastOrigin,foeChestPos);
}else{this.renderer?.vfx?.spawnElementalBurst?.(isSelfSpell?heroCastOrigin:foeChestPos,spellId
);
}
this.renderer?.triggerContactFlash?.(isSelfSpell?heroCastOrigin:foeChestPos);
this._lastSpellCastVfx={spellId,heroCastOrigin,foeChestPos,wasImmune:Boolean(evt.wasImmune),shockStunTriggered:Boolean(evt.shockStunTriggered),};
if(evt.wasImmune){this.audio.playSFX('parry_clang',{weaponId:wpnId});
if(foe){playBestClip(foe,['Block_Impact_Light','Block_Impact','Parry_Deflect'],{loop:false,restart:true,});
}
const immuneElem=normalizeCombatElementType(evt.element||spellId);
if(immuneElem){this.renderer?.vfx?.spawnElementalHitBurst?.(foeChestPos,immuneElem,true);
}
this.ui?.combatHUD?.showCallout?.('IMMUNE!','silver',{subAlert:true});
}else if(!isSelfSpell&&foe){if(evt.shockStunTriggered){foe.desiredIdleClip='Dizzy_Stun_Open';
playBestClip(foe,['Dizzy_Stun_Open','Hit_React'],{loop:true,restart:true});
}else{playBestClip(foe,['Hit_React','Hit_React_Light'],{loop:false,restart:true});
}
}
if(spellId==='shield'){const maxShd=Math.max(1,evt.maxShieldHP??this.combatFSM?.player?.maxShieldHP??1);
const curShd=evt.shieldHP??this.combatFSM?.player?.shieldHP??0;
const shdRatio=clamp(curShd / maxShd,0.0,1.0);
this._lastShieldDamageRatio=shdRatio;
this.renderer?.setShieldDamageRatio?.('hero',shdRatio);
if((evt.actualRestoredShield??evt.restoredShield??0)>0){this.ui?.combatHUD.showDamageNumber(evt.actualRestoredShield??evt.restoredShield,{nx:0.22,ny:0.28,element:'shield',});
}
}else if(spellId==='heal'&&evt.healedHP){this.ui?.combatHUD.showDamageNumber(evt.actualHealedHP||evt.healedHP,{nx:0.22,ny:0.24,element:'heal',});
}else if(evt.upfrontDamage){this.ui?.combatHUD.showDamageNumber(evt.upfrontDamage,{element:spellId,elementType:normalizeCombatElementType(evt.element||spellId),elementalDamage:evt.upfrontDamage,});
}
break;
}
case 'DOT_TICK':{const dotElem=normalizeCombatElementType(evt.element||evt.spellId);
if(dotElem){this.renderer?.vfx?.spawnElementalHitBurst?.(contactPos,dotElem,false);
}
if(evt.damage){this.ui?.combatHUD?.showDamageNumber?.(evt.damage,{element:evt.element||evt.spellId,elementType:dotElem,elementalDamage:evt.damage,});
}
break;
}
case 'MAGIC_FIZZLE':{this.audio.playSFX('magic_fizzle');
this.ui?.combatHUD.showCallout('FIZZLE','silver');
break;
}
case 'GIANT_DISARM_STAGE_1':
case 'GIANT_DISARM_STAGE_2':{if(evt.emittedStageCompanion)break;
const fallbackStage=evt.type==='GIANT_DISARM_STAGE_1'?1:2;
const wStage=evt.weaponStage||getGiantWeaponStage(fallbackStage);
this._lastGiantWeaponStage=wStage;
this.renderer?.setFoeWeaponStage?.(wStage);
this._syncFoeWeaponAttachment(this.sceneActors.foe,dbFoe,fallbackStage);
break;
}
case 'GIANT_DISARM_STAGE':
case 'GIANT_WEAPON_DISARMED':{if(evt.type==='GIANT_WEAPON_DISARMED'&&evt.emittedStageCompanion){break;
}
const stage=evt.newDisarmStage??1;
const weaponStage=evt.weaponStage||getGiantWeaponStage(stage);
this._lastGiantWeaponStage=weaponStage;
this.renderer?.setFoeWeaponStage?.(weaponStage);
const resolvedFoeId=dbFoe?.id||evt.foeId||this.combatFSM?.foe?.id||'';
const isPillarGiant=resolvedFoeId==='foe_24'||evt.backupWeaponKind==='UPROOTED_PILLAR';
const disarmSubText=
stage===1
?(isPillarGiant?'WEAPON DISARMED! • UPROOTED PILLAR!':'WEAPON DISARMED!')
:'WEAPON DISARMED! • BARE-HANDED RAGE!';
this.ui?.combatHUD?.showCallout?.(disarmSubText,'gold',{subAlert:true});
const gPos=foe?.position||this.combatFoeAnchor||[0,0,-1.375];
const disarmGround=[gPos[0],(gPos[1]??0)+0.03,gPos[2]];
const sparkOrigin=[gPos[0],(gPos[1]??0)+1.45,gPos[2]+0.35];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(disarmGround,{radius:2.1,color:stage===1?[1.0,0.78,0.36]:[1.0,0.44,0.22],count:46,duration:0.48,});
this.renderer?.vfx?.spawnParrySparks?.(sparkOrigin,[0,0.75,0.65],stage===1?52:64);
this.renderer?.vfx?.spawnShieldShatter?.(sparkOrigin);
this.renderer?.triggerContactFlash?.(sparkOrigin,4.8,3.4,1.5);
this.audio.playSFX('shield_shatter');
const punchStrength=stage===1?0.92:1.08;
this.renderer?.camera?.triggerImpactPunch?.({kind:'GIANT_DISARM',dirX:stage===1?-0.6:0.6,slashVector:[stage===1?-0.6:0.6,0.35],strength:punchStrength,intensity:punchStrength,});
this._lastGiantDisarmSpectacle={foeId:resolvedFoeId,stage,subAlertText:disarmSubText,shockwaveRadius:2.1,punchStrength,};
this._syncFoeWeaponAttachment(this.sceneActors.foe,dbFoe,stage);
break;
}
case 'KEEPER_PHASE_2_ENRAGE':
case 'LENS_BREAK_CHOSEN':{this._syncBossEnrageAura();
this.audio?.playCombatVocal?.('FOE_TAUNT',{foeId:dbFoe?.id,rigClass:dbFoe?.rigClass});
break;
}
case 'FOE_DEFEATED':{this._applyBossEnrageAura(0.0,null);
const rigClass=evt.rigClass||dbFoe?.rigClass||this.combatFSM?.foe?.rig||'RIG_A_KNIGHT';
const deathCandidates=evt.deathClipCandidates||resolveRigDeathCollapseCandidates(rigClass);
const schedule=evt.shockwaveSchedule||resolveRigDeathShockwaveSchedule(rigClass);
this.renderer?.camera?.setState?.(CAMERA_STATES.NEUTRAL_STANDOFF);
playBestClip(foe,deathCandidates,{loop:false,speed:1.0,restart:true});
const anchorPos=foe?.position?[...foe.position]:[...this.combatFoeAnchor];
this._pendingDeathShockwaves=schedule.map((beat)=>({...beat,remainSec:beat.delaySec,anchorPos,foeId:evt.foeId||dbFoe?.id||this.combatFSM?.foe?.id||null,arenaRef:this.sceneActors.arena,}));
this._lastFoeDeathCollapse={foeId:evt.foeId||dbFoe?.id||null,rigClass,candidates:[...deathCandidates],playedClip:foe?.activeAnim?.name||null,scheduledBeats:schedule.map((b)=>({delaySec:b.delaySec,kind:b.kind})),};
break;
}
case 'BATTLE_VICTORY':{this._applyBossEnrageAura(0.0,null);
this._flushPendingGearTransfer({immediate:true});
if(!this._lastFoeDeathCollapse||this._lastFoeDeathCollapse.foeId!==(dbFoe?.id||this.combatFSM?.foe?.id||null)){const rigClass=dbFoe?.rigClass||this.combatFSM?.foe?.rig||'RIG_A_KNIGHT';
const deathCandidates=evt.deathClipCandidates||resolveRigDeathCollapseCandidates(rigClass);
this.renderer?.camera?.setState?.(CAMERA_STATES.NEUTRAL_STANDOFF);
playBestClip(foe,deathCandidates,{loop:false,speed:1.0,restart:true});
}
const isCampaignExplorationVictory=
!this.mpMatch&&
!this.survivorSession&&
!(this.slot.currentNodeId==='NODE_18'&&this.rootVaultPhase===1);
if(isCampaignExplorationVictory&&hero){hero.desiredIdleClip='Idle_Exploration';
playBestClip(hero,['Sheathe_Stow','Intro_Taunt','Idle_Exploration'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
this._pendingGearTransfer={mode:'SHEATHE',remainSec:0.55};
}
this._handleBattleVictory(evt.rewards);
break;
}
case 'PROLOGUE_REEVE_ENRAGE':{this._applyBossEnrageAura(1.0,'RAGE_CRIMSON');
break;
}
case 'PROLOGUE_SAFETY_TRIGGER':{this._lastPrologueSafetyReason=evt.reason||null;
if(!this._prologueEnrageTriggered){this._triggerPrologueReeveEnrage(dbFoe);
}
break;
}
case 'PROLOGUE_DISARM_CLIMAX':{const disarmContact=this._syncFoeStrikeApexAndContact(dbFoe,0.35);
playBestClip(hero,['Cutscene_Disarmed_Stumble_Kneel','Shield_Break_Stagger','Hit_React_Heavy','Hit_React'],{loop:false,restart:true});
this._lastShieldDamageRatio=0.0;
this.renderer?.setShieldDamageRatio?.('hero',0.0);
this.renderer?.vfx?.spawnParrySparks?.(disarmContact,[0,0.55,0.85],76,{clashRing:true,ringRadius:2.10,accent:'crimson'});
this.renderer?.triggerContactFlash?.(disarmContact);
const disGround=[disarmContact[0],(hero?.position?.[1]??0)+0.03,disarmContact[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(disGround,{radius:2.15,color:[1.0,0.22,0.22],count:44});
this.renderer?.camera?.triggerImpactPunch?.({kind:'PROLOGUE_DISARM_CLIMAX',slashVector:[0,-1],dirX:0,strength:0.95,intensity:0.95});
this.gamepad?.triggerRumble?.('COMBO_FINISHER',1.20);
this.audio?.playSFX?.('shield_shatter');
this.audio?.playSFX?.('parry_break_chord',{pitchScale:0.82});
this.audio?.playCombatVocal?.('HERO_STAGGER',{bypassCooldown:true});
this._lastPrologueDisarmCallout='DISARMED!';
this.ui?.combatHUD?.showCallout?.('DISARMED!','crimson',{subAlert:true,durationMs:1400});
this._syncCombatHUD();
this._prologueDisarmPendingSec=0.80;
this._prologueDisarmJCutFired=false;
break;
}
case 'BATTLE_DEFEAT':{if(this.slot?.currentNodeId==='NODE_00'&&!this.mpMatch&&!this.survivorSession&&(this._prologueEnrageTriggered||!this._springTideRouteArmed)){// the prologue is unloseable: the story continues to the boarding/execution cutscene
this._handlePrologueCounterComplete();
break;
}
this._applyBossEnrageAura(0.0,null);
playBestClip(hero,['Death_Collapse'],{loop:false});
this._handleBattleDefeat(evt);
break;
}
default:
break;
}
}
_triggerPrologueReeveEnrage(dbFoe=null){if(this._prologueEnrageTriggered)return false;
this._prologueEnrageTriggered=true;
this._prewarmCutsceneMedia('SCENE_01B_BOARDING',{musicTrackId:'track_02'});
this._applyBossEnrageAura(1.0,'RAGE_CRIMSON');
const foe=this.sceneActors.foe;
const tPos=foe?.position||this.combatFoeAnchor||[0,0,-1.25];
const roarGround=[tPos[0],(tPos[1]??0)+0.03,tPos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(roarGround,{radius:2.35,color:[1.0,0.18,0.22],count:48});
this.renderer?.vfx?.spawnElementalBurst?.([tPos[0],(tPos[1]??0)+1.28,tPos[2]],'drain');
this.renderer?.triggerContactFlash?.([tPos[0],(tPos[1]??0)+1.28,tPos[2]]);
this.renderer?.camera?.triggerImpactPunch?.({kind:'PROLOGUE_ENRAGE_ROAR',slashVector:[0,-1],dirX:0,strength:0.92,intensity:0.92});
this.gamepad?.triggerRumble?.('COMBO_FINISHER',1.15);
this.audio?.playCombatVocal?.('FOE_ENRAGE',{foeId:dbFoe?.id||'foe_17',rigClass:dbFoe?.rigClass||'RIG_A_KNIGHT',forceTaunt:true,bypassCooldown:true});
this.audio?.playSFX?.('foe_swing_colossus',{pitchScale:0.92});
const banner='THE REEVE IS ROUSED — UNSTOPPABLE FURY!';
this._lastPrologueEnrageBanner=banner;
this.ui?.combatHUD?.showCallout?.(banner,'crimson',{subAlert:true,durationMs:3200});
this.combatFSM?.enterPrologueEnrageOverdrive?.();
return true;
}
_handlePrologueCounterComplete(){this._prologueDisarmPendingSec=0;
this._prologueEnrageTriggered=false;
this._applyBossEnrageAura(0.0,null);
this.combatFSM=null;
this.renderer?.setFoeBladeGlint?.(false);
this.renderer?.camera?.setFoeWindupHint?.(null);
const res=completePrologueNormal(this.slot,this._getWorldEnchantmentTiers());
this._notifyAchievements(res.unlockedAchievements);
this._persist();
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
if(this.ui){if(this.sceneActors.foe){this.renderer.removeInstance(this.sceneActors.foe);
this.sceneActors.foe=null;
}
const hasBrowserCinemaVideo=Boolean(this.ui?.cutscenePlayer&&this.renderer?.useThreePipeline&&!this.renderer?.headlessThree);
if(!hasBrowserCinemaVideo){const execHeroPos=[-0.26,0,0.25];
const execRaidPos=[0.26,0,-0.45];
const heroTask=this.sceneActors.hero
?Promise.resolve().then(()=>{const sYaw=computeYawFacing(execHeroPos,execRaidPos);
this.sceneActors.hero.setTransform(execHeroPos,Quat.setAxisAngle(Quat.create(),[0,1,0],sYaw),1.0);
})
:this.spawnEquippedKnight(execHeroPos,PROLOGUE_LOADOUT,execRaidPos);
const raidTask=this.spawnFoeActor('foe_07',execRaidPos,0,execHeroPos);
Promise.all([heroTask,raidTask]).then(()=>{if(this.phase==='CUTSCENE'){playBestClip(this.sceneActors.hero,['Cutscene_Impaled_Collapse','Hit_React','Death_Collapse'],{loop:false});
playBestClip(this.sceneActors.foe,['Cutscene_Execute_Impale','Slash_U2D','Intro_Taunt'],{loop:false});
}
});
}
}
this.playCutscene(res.executionCutscene,()=>{if(this.ui){this._pendingEbbVow=res.nextEbbIntro||CUTSCENES.SCENE_02_FIRST_EBB;
this.phase='MODAL';
this.audio?.playMusic?.('track_02',{fadeSec:0.45,zone:'garrow_wind',inCombat:false});
this.ui.showScreen(UI_SCREENS.EBB_CARD,{yearsLater:res.generationalCard.yearsLater,ebb:1,note:'Two hundred and twelve. Start again.',autoMusic:false,});
const vowStageSeq=this._enterNodeSeq;
this._ebbVowStagePromise=(async()=>{const n1=CASTLE_NODES.NODE_01;
const eq=this.slot.equipped||STARTER_LOADOUT;
const vowTotals=computePlayerTotals(this.slot);
const vowEnc=n1.encounter
?computeNodeEncounterSpec('NODE_01',this.slot,{playerMaxHP:vowTotals.maxHP,playerBaseSlashDmg:vowTotals.rawPhysicalDamage,phase:1,})
:null;
await Promise.all([
this._prefetchUrlsParallel([n1.modelPath,...this._collectKnightLoadoutPaths(eq),...(vowEnc?this._collectFoeLoadoutPaths(vowEnc.foeId):[]),]),
this._prewarmCutsceneMedia('SCENE_02_FIRST_EBB',{musicTrackId:'track_05'}),
]);
if(this._enterNodeSeq===vowStageSeq&&this.phase==='MODAL'){this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this.renderer.clearScene();
this.renderer.setZoneByNode('NODE_01');
this._syncEbbAtmosphere('NODE_01');
const pPos=n1.encounter?.playerCombatPos||[0,0,1.8];
const tPos=n1.encounter?.foeSpawnPos||[0,0,-2.2];
if(!(await this._spawnArenaForNode(n1.id,n1.modelPath,()=>this._enterNodeSeq===vowStageSeq)))return;
await this.spawnEquippedKnight(pPos,eq,tPos);
if(this._enterNodeSeq!==vowStageSeq)return;
this.currentEncounterSpec=vowEnc;
if(vowEnc){await this.spawnFoeActor(vowEnc.foeId,tPos,0,pPos);
if(this._enterNodeSeq!==vowStageSeq)return;
}
await this._spawnNodeWorldProps(n1,vowStageSeq);
if(this._enterNodeSeq!==vowStageSeq)return;
this._stagedEbbVowNode='NODE_01';
await this._finalizeSceneLoadAndWarmGPUAsync();
}
})();
}else{return this.enterNode('NODE_01');
}
},{eye:[0.10,1.48,1.35],target:[0.0,1.45,-0.10],fov:34.0,}
);
}
_showDiegeticThroneChoice(){this.phase='MODAL';
this._prewarmCutsceneMedia('SCENE_05_THE_LENS',{musicTrackId:'track_11'});
this._prewarmCutsceneMedia('SCENE_05A_ENDING_TEND');
this._prewarmCutsceneMedia('SCENE_05B_BREAK_PHASE_2');
this.audio?.setCombatMixState?.(false,0.25);
this.audio?.setAmbienceZone?.('astral_hall',{fadeSec:0.25});
const W=this._viewportWidth();
const H=this._viewportHeight();
const raidPos=this.renderer.camera.projectToViewport([0,1.5,-2.0],W,H);
const swordPos=this.renderer.camera.projectToViewport([-0.4,0.15,0.8],W,H);
this.ui?.showScreen(UI_SCREENS.LENS_CHOICE,{keeperScreenX:raidPos.visible?raidPos.x / W:0.52,keeperScreenY:raidPos.visible?raidPos.y / H:0.36,swordScreenX:swordPos.visible?swordPos.x / W:0.38,swordScreenY:swordPos.visible?swordPos.y / H:0.76,});
}
async _handleBattleVictory(fsmRewards){const nodeId=this.slot.currentNodeId;
this.slot.superMeter=this.combatFSM?.superMeter??0;
if(this.mpMatch){this._lastDuelPerformanceReport=
this.combatFSM?.getDuelPerformanceReport?.({baseGold:0})??null;
const roundRes=this._resolveMultiplayerRoundOutcome('knight');
await this._enterMultiplayerLobbyAfterRound(roundRes);
return;
}
if(this.survivorSession){const remHP=Math.max(1,this.combatFSM?.player.hp??this.slot.currentHP);
const waveRes=this.survivorSession.completeWave({remainingPlayerHP:remHP,maxShieldHP:this.combatFSM?.player.maxShieldHP??19,});
this._lastDuelPerformanceReport=
this.combatFSM?.getDuelPerformanceReport?.({baseGold:waveRes.goldEarned??0})??null;
this.slot.currentHP=waveRes.persistentHP;
const dist=distributeBattleXPToLoadout(this.slot,fsmRewards.totalXP);
if(dist.levelUpSummary.fullHealTriggered){this.survivorSession.persistentHP=dist.levelUpSummary.maxHP;
}
const survCs=this._recordDuelCareerVictory(this._lastDuelPerformanceReport);
survCs.survivorBestWave=Math.max(survCs.survivorBestWave,waveRes.clearedWave??0,this.slot.bestSurvivorWave??0
);
this.slot.careerStats=normalizeCareerStats(survCs,this.slot);
this._notifyAchievements(waveRes.unlockedAchievements);
this._persist();
this.phase='ARENA_PVP';
this.ui?.showScreen(UI_SCREENS.ARENA_PVP,{subMode:'SURVIVOR_BANNER',waveNumber:waveRes.clearedWave,knightHP:this.survivorSession.persistentHP,knightMaxHP:this.survivorSession.maxHP,});
return;
}
if(nodeId==='NODE_18'&&this.rootVaultPhase===1){const postZeroHP=Math.max(1,this.combatFSM?.player.hp??this.slot.currentHP);
const zeroDuelReport=
this.combatFSM?.getDuelPerformanceReport?.({baseGold:fsmRewards.battleGoldDrop})??null;
this._lastDuelPerformanceReport=zeroDuelReport;
distributeBattleXPToLoadout(this.slot,fsmRewards.totalXP);
this.slot.gold+=fsmRewards.battleGoldDrop+(zeroDuelReport?.flawlessBonusGold??0);
this.slot.currentHP=postZeroHP;
this._recordDuelCareerVictory(zeroDuelReport);
this._persist();
this.rootVaultPhase=2;
const totals=computePlayerTotals(this.slot);
this.currentEncounterSpec=computeNodeEncounterSpec('NODE_18',this.slot,{playerMaxHP:totals.maxHP,playerBaseSlashDmg:totals.rawPhysicalDamage,phase:2,});
this.audio?.setCombatMixState?.(false,0.22);
this.audio?.setAmbienceZone?.('astral_hall',{fadeSec:0.25});
this.audio?.stopMusic?.(0.25);
this.audio?.startSceneMaster?.('SCENE_08B_THE_ROOT',{offsetSec:0,playbackRate:1,fadeInSec:0.22});
await this.spawnFoeActor('foe_08',CASTLE_NODES.NODE_18.encounter.foeSpawnPos,0,CASTLE_NODES.NODE_18.encounter.playerCombatPos
);
this.playCutscene(CUTSCENES.SCENE_08B_THE_ROOT,()=>{this.engageCurrentEncounter({skipIntro:true,preserveAllState:true});
});
return;
}
this.slot.currentHP=Math.max(1,this.combatFSM?.player.hp??this.slot.currentHP);
const xpCalc=computeBattleVictoryXP({foeLevel:this.currentEncounterSpec?.level??1,battleDurationSec:this.combatFSM?.battleTimeSec??20,overkillHits:this.combatFSM?.metrics.overkillHits??0,maxComboTierReached:this.combatFSM?.comboTracker.maxComboTierReached??0,shieldHPEnd:this.combatFSM?.player.shieldHP??19,maxShieldHP:this.combatFSM?.player.maxShieldHP??19,supersUsed:this.combatFSM?.metrics.supersUsed??0,spellsCast:this.combatFSM?.metrics.magicsUsed??0,xpBonusMultiplier:fsmRewards.xpGearMultiplier??1.0,});
const dist=distributeBattleXPToLoadout(this.slot,xpCalc.totalXP);
const baseGoldEarned=computeBattleGoldDrop({foeLevel:this.currentEncounterSpec?.level??1,overkillHits:this.combatFSM?.metrics.overkillHits??0,ebb:this.slot.ebb,ngPlusCycle:this.slot.ngPlusCycle,goldPlusBonus:computePlayerTotals(this.slot).enchantments.goldBonus,});
const duelReport=this.combatFSM
?this.combatFSM.getDuelPerformanceReport({baseGold:baseGoldEarned})
:computeDuelPerformanceReport({baseGold:baseGoldEarned});
const flawlessBonusGold=duelReport.flawlessBonusGold??0;
const goldEarned=baseGoldEarned+flawlessBonusGold;
this._lastDuelPerformanceReport=duelReport;
this.slot.gold+=goldEarned;
const nodeVictoryInfo=recordNodeVictory(this.slot,nodeId);
if(nodeVictoryInfo.droppedItemId){grantFreeItemDrop(this.slot,nodeVictoryInfo.droppedItemId);
}
this._recordDuelCareerVictory(duelReport);
this._notifyAchievements(nodeVictoryInfo.unlockedAchievements);
this._persist();
if(nodeId==='NODE_11'){this._prewarmCutsceneMedia('SCENE_06_ENDING_BREAK',{musicTrackId:'track_11'});
}else if(nodeId==='NODE_18'&&this.rootVaultPhase===2){this._prewarmCutsceneMedia('SCENE_08C_DAWN_CAUSEWAY',{musicTrackId:'track_11'});
}
const slotResults=dist.slotBreakdown.map((sb)=>({slot:sb.slot,itemName:ITEMS_BY_ID[sb.itemId]?.name||sb.itemId,xpGained:sb.absorbedXP,wastedXp:sb.discardedXP,pct:Math.round((sb.xpAfter / Math.max(1,sb.targetXP))*100),wasAlreadyMastered:sb.status==='discarded_mastered',justMastered:sb.newlyMastered,}));
const screenData={baseXp:xpCalc.baseBattleXP,totalXp:xpCalc.totalXP,characterXpGained:dist.characterXPGained,baseGoldEarned,flawlessBonusGold,goldEarned,duelReport,modifiers:{speed:xpCalc.modifiers.speed,finishing:xpCalc.modifiers.finishing,shield:xpCalc.modifiers.shieldRemaining,super:xpCalc.modifiers.superUsed,magic:xpCalc.modifiers.magicUsed,},slotResults,newlyMasteredIds:dist.newlyMasteredIds,leveledUp:dist.levelUpSummary.levelsGained>0,unspentStatPoints:this.slot.unspentSkillPoints,};
if(this.ui&&this._pendingGearTransfer?.mode==='SHEATHE'){this.phase='VICTORY_SHEATHE';
this._pendingVictoryModal={remainSec:0.95,screenData};
}else{this.phase='MODAL';
if(this.ui){this.ui.showScreen(UI_SCREENS.VICTORY,screenData);
}
}
}
_handleBattleDefeat(defeatEvt={}){const nodeId=this.slot.currentNodeId;
if(this.mpMatch){const roundRes=this._resolveMultiplayerRoundOutcome('foe');
this._enterMultiplayerLobbyAfterRound(roundRes);
return;
}
if(this.survivorSession){this.survivorSession.completeWave({remainingPlayerHP:0});
this.survivorSession=null;
this.slot.currentHP=this.slot.maxHP;
this._persist();
this.phase='MODAL';
this.ui?.showScreen(UI_SCREENS.DEFEAT,{isPrologueTutorial:false,isKeeper:false});
return;
}
if(nodeId&&nodeId!=='NODE_00'){this._prewarmCutsceneMedia(nodeId==='NODE_11'?'SCENE_04C_BLEACHED':'SCENE_03_THE_FLOOD',{musicTrackId:'track_02'});
this._prewarmCutsceneMedia('SCENE_02_FIRST_EBB',{musicTrackId:'track_05'});
}
this._lastPrologueCounterHits=defeatEvt.counterHitsLanded??0;
this.phase='MODAL';
this.ui?.showScreen(UI_SCREENS.DEFEAT,{isPrologueTutorial:nodeId==='NODE_00',isKeeper:nodeId==='NODE_11',});
}
async continueAfterVictoryModal(){this._pendingVictoryModal=null;
this._flushPendingGearTransfer({immediate:true});
const nodeId=this.slot.currentNodeId;
this.currentEncounterSpec=null;
if(this.sceneActors.foe){this.renderer.removeInstance(this.sceneActors.foe);
this.sceneActors.foe=null;
}
if(nodeId==='NODE_11'){const endB=completeKeeperVictory(this.slot,this._getWorldEnchantmentTiers());
this._recordEndingUnlocked('ENDING_BREAK');
this._notifyAchievements(endB.unlockedAchievements);
this._persist();
this.renderer.hologramMode='FLOOR_GLOW';
this.playCutscene(endB.cutscene,()=>{this.phase='MODAL';
this.ui?.showScreen(UI_SCREENS.CREDITS,{endingId:'ENDING_BREAK',subtitle:'THE KEEPER HAS FALLEN — DEAD RECKONING AWAITS IN THE STORE',});
});
return;
}
if(nodeId==='NODE_18'&&this.rootVaultPhase===2){const endC=completeRootVaultVictory(this.slot);
this._recordEndingUnlocked('ENDING_ROOT');
this._notifyAchievements(endC.unlockedAchievements);
this._persist();
this.renderer.hologramMode='COAST_LIGHT';
this.playCutscene(endC.cutscene,()=>{this.phase='MODAL';
this.ui?.showScreen(UI_SCREENS.CREDITS,{endingId:'ENDING_ROOT',subtitle:'ALL HANDS ANSWERED — ANOTHER LIGHT, FURTHER UP THE COAST',});
});
return;
}
this._activeGuidedWalk=null;
this.phase='EXPLORATION';
this._applyActiveVantageCamera(nodeId,{snap:true});
this._updateExplorationKnightPose();
this._syncExplorationHUD();
this.ui?.showScreen(UI_SCREENS.EXPLORATION,{nodeId});
}
async _applyStorePortraitFraming(equippedOverride=null,{changedSlot=null,suppressEquipSfx=false}={}){this._pendingGearTransfer=null;
const useDedicatedStoreState=Boolean(CAMERA_STATES.STORE_PORTRAIT);
const portraitPos=useDedicatedStoreState?[0,8.0,0]:[0.33,8.0,0];
const eq=equippedOverride||this.slot.equipped||STARTER_LOADOUT;
this._syncWeaponTrailElement(eq?.weapon||null);
const existingHero=this.sceneActors.hero;
const prevEq=existingHero?._spawnedEquippedIds||null;
let detectedSlot=changedSlot;
if(!detectedSlot&&prevEq&&existingHero?._inStorePortraitStage){if((eq.armor||'arm_01')!==(prevEq.armor||'arm_01'))detectedSlot='armor';
else if((eq.weapon||'wpn_01')!==(prevEq.weapon||'wpn_01'))detectedSlot='weapon';
else if((eq.shield||'shd_01')!==(prevEq.shield||'shd_01'))detectedSlot='shield';
else if((eq.helmet||'hlm_01')!==(prevEq.helmet||'hlm_01'))detectedSlot='helmet';
else if((eq.ring||null)!==(prevEq.ring||null))detectedSlot='ring';
}
const canUpdateInPlace=
Boolean(existingHero&&existingHero._inStorePortraitStage&&prevEq)&&
((eq.armor||'arm_01')===(prevEq.armor||'arm_01')||existingHero._castBody===true);
if(canUpdateInPlace){existingHero.visible=true;
existingHero.desiredIdleClip='Idle_Store_Portrait';
if(existingHero._gearStowedOnBack){this._setKnightGearStowedOnBack(existingHero,false,{smoothTransferSec:0});
}
const swapTasks=[];
if((eq.weapon||'wpn_01')!==(prevEq.weapon||'wpn_01')){const wpnSpec=getEffectiveItemSpec(eq.weapon||'wpn_01');
swapTasks.push(this._safeLoadGLB(wpnSpec?.modelPath||`assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`).then((wpnAsset)=>{const wInst=new GLTFInstance(wpnAsset);
this._cacheOrigRootPose(wInst);
existingHero.attachEquipment('weapon',wInst);
}
)
);
}
if((eq.shield||'shd_01')!==(prevEq.shield||'shd_01')){const shdSpec=getEffectiveItemSpec(eq.shield||'shd_01');
swapTasks.push(this._safeLoadGLB(shdSpec?.modelPath||`assets/models/equipment/${eq.shield || 'shd_01'}.glb`).then((shdAsset)=>{const sInst=new GLTFInstance(shdAsset);
this._cacheOrigRootPose(sInst);
existingHero.attachEquipment('shield',sInst);
}
)
);
}
if((eq.helmet||'hlm_01')!==(prevEq.helmet||'hlm_01')){const hlmSpec=getEffectiveItemSpec(eq.helmet||'hlm_01');
swapTasks.push(this._safeLoadGLB(hlmSpec?.modelPath||`assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`).then((hlmAsset)=>{const hInst=new GLTFInstance(hlmAsset);
if(existingHero._wearsHelmet!==false)existingHero.attachEquipment('helmet',hInst);
}
)
);
}
if(swapTasks.length>0){await Promise.all(swapTasks);
}
existingHero._spawnedEquippedIds={armor:eq.armor||'arm_01',weapon:eq.weapon||'wpn_01',shield:eq.shield||'shd_01',helmet:eq.helmet||'hlm_01',ring:eq.ring||null,};
const yawRad=(this.storePortraitYawDeg*Math.PI)/ 180;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yawRad);
existingHero.setTransform(portraitPos,rot,1.0);
existingHero.updateMatrices();
}else{await this.spawnEquippedKnight(portraitPos,eq,[portraitPos[0],8.0,1.5]);
const hero=this.sceneActors.hero;
if(hero){hero.visible=true;
hero._inStorePortraitStage=true;
hero.desiredIdleClip='Idle_Store_Portrait';
this._setKnightGearStowedOnBack(hero,false,{smoothTransferSec:0});
const yawRad=(this.storePortraitYawDeg*Math.PI)/ 180;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],yawRad);
hero.setTransform(portraitPos,rot,1.0);
}
}
const hero=this.sceneActors.hero;
if(hero){hero.desiredIdleClip='Idle_Store_Portrait';
if(detectedSlot==='weapon'){this.renderer?.vfx?.clearTrail?.('player_sword');
playBestClip(hero,['Equip_Weapon_Flourish','Slash_D2U','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
this._storeTrailRemainSec=Math.max(this._storeTrailRemainSec,0.45);
const storeWpnId=eq.weapon||'wpn_01';
this._playWeaponSwingAudio(ITEMS_BY_ID[storeWpnId]||storeWpnId,{weaponId:storeWpnId});
}else if(detectedSlot==='shield'){playBestClip(hero,['Equip_Shield_Brace','Block_Idle','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
this.audio.playSFX('shield_block_thud');
}else if(detectedSlot==='armor'){playBestClip(hero,['Equip_Armor_Flex','Intro_Taunt','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
if(!suppressEquipSfx)this.audio.playSFX(resolveEquipFoleyCue('armor'));
}else if(detectedSlot==='helmet'){playBestClip(hero,['Equip_Helm_Check','Intro_Taunt','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
if(!suppressEquipSfx)this.audio.playSFX(resolveEquipFoleyCue('helmet'));
}else if(detectedSlot==='ring'){playBestClip(hero,['Equip_Ring_Check','Magic_Cast_Rune','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
const ringElem=ITEMS_BY_ID[eq.ring]?.spells?.[0]?.spellId||'fire';
this.renderer.vfx.spawnElementalBurst([hero.position[0]-0.18,hero.position[1]+1.25,hero.position[2]+0.25],ringElem,22
);
this.audio.playSFX('magic_canvas_hum');
}else if(detectedSlot==='potion'){playBestClip(hero,['Use_Potion_Drink','Equip_Ring_Check','Idle_Store_Portrait'],{loop:false,speed:1.0,restart:true,crossFade:0.10,});
this.renderer.vfx.spawnElementalBurst([hero.position[0],hero.position[1]+1.35,hero.position[2]+0.15],'heal',20
);
}else if(!canUpdateInPlace){playBestClip(hero,['Idle_Store_Portrait','Idle_Exploration','Idle_Combat'],{loop:true,speed:0.75,restart:false,});
}
}
this.renderer?.setStoreZoomMode?.(this.storeZoomMode);
this.renderer.camera.setCombatAnchors(portraitPos,[portraitPos[0],8.0,2.5]);
if(useDedicatedStoreState){this.renderer.camera.setState(CAMERA_STATES.STORE_PORTRAIT,{snap:!canUpdateInPlace});
}else{Vec3.set(this.renderer.camera.cutsceneEye,-0.03,9.37,1.52);
Vec3.set(this.renderer.camera.cutsceneTarget,-0.03,9.34,0.0);
this.renderer.camera.cutsceneFov=36.0;
this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT,{snap:!canUpdateInPlace});
}
this.renderer.camera.update(0.001);
}
setStoreZoomMode(mode=STORE_ZOOM_MODES.HERO,{source='API',playSfx=false,syncUI=true}={}){const raw=String(mode||STORE_ZOOM_MODES.HERO).trim().toUpperCase();
const nextMode=raw==='FULL_BODY'||raw==='FULL'
?STORE_ZOOM_MODES.FULL_BODY
:STORE_ZOOM_MODES.HERO;
this.storeZoomMode=nextMode;
this.renderer?.setStoreZoomMode?.(nextMode);
if(this.phase==='STORE'){this.renderer?.camera?.update?.(0.001);
}
if(playSfx){this.audio?.playSFX?.('ui_tab_switch');
}
if(this.ui?.characterStoreUI?.state){this.ui.characterStoreUI.state.storeZoomMode=nextMode;
}
if(syncUI){if(this.ui?.characterStoreUI&&this.phase==='STORE'){this.ui.characterStoreUI.update({storeZoomMode:nextMode});
}else if(this.uiRoot&&typeof this.uiRoot.querySelectorAll==='function'){const isFull=nextMode===STORE_ZOOM_MODES.FULL_BODY;
const btns=this.uiRoot.querySelectorAll('[data-store-zoom-toggle]');
for(const btn of btns){btn.classList?.toggle?.('is-full-body',isFull);
btn.setAttribute?.('data-zoom-mode',nextMode);
btn.textContent=isFull?'🧍 FULL ARMOR':'🔍 WAIST-UP';
}
}
}
this._lastStoreZoomChange={mode:nextMode,source};
return nextMode;
}
toggleStoreZoomMode({explicitMode=null,source='TOGGLE',playSfx=true,syncUI=true}={}){const targetMode=explicitMode
?explicitMode
:this.storeZoomMode===STORE_ZOOM_MODES.FULL_BODY
?STORE_ZOOM_MODES.HERO
:STORE_ZOOM_MODES.FULL_BODY;
return this.setStoreZoomMode(targetMode,{source,playSfx,syncUI});
}
_triggerImpactSubBoom(tier,weaponId=null){const normTier=String(tier||SUB_BASS_IMPACT_TIERS.ULTRA).trim().toUpperCase().includes('RIPOSTE')
?SUB_BASS_IMPACT_TIERS.RIPOSTE
:SUB_BASS_IMPACT_TIERS.ULTRA;
let mixerSummary=null;
let usedFallbackSfx=false;
if(typeof this.audio?.playImpactSubBoom==='function'){mixerSummary=this.audio.playImpactSubBoom(normTier,{weaponId})||null;
}else{usedFallbackSfx=true;
this.audio?.playSFX?.(normTier===SUB_BASS_IMPACT_TIERS.ULTRA?'hit_ultra':'parry_break_chord',{pitchScale:normTier===SUB_BASS_IMPACT_TIERS.ULTRA?0.68:0.76,weaponId,subBoomFallback:true,});
}
const record={tier:normTier,weaponId,usedFallbackSfx,mixerSummary,battleTimeSec:this.combatFSM?.battleTimeSec??0,};
this._lastImpactSubBoom=record;
return record;
}
async openCharacterStore({category='weapon',openOptions=false,returnScreen=UI_SCREENS.EXPLORATION}={}){this._closeAchievementsModal();
this.returnScreenAfterStore=returnScreen;
this.phase='STORE';
this._driveLoadingScreen(true,{title:'ARMORY & CHARACTER HUB',subtitle:'PREPARING PILOT TURNTABLE',progressPct:45,});
try{await this._applyStorePortraitFraming(null);
this._driveLoadingScreen(true,{title:'ARMORY & CHARACTER HUB',subtitle:'READY',progressPct:85,});
}finally{this._driveLoadingScreen(false,{progressPct:100});
}
this._syncCharacterStoreUI();
this.ui?.showScreen(UI_SCREENS.CHARACTER_STORE,{category,openOptions});
}
_closeAchievementsModal(){if(!this.uiRoot||typeof this.uiRoot.querySelector!=='function')return;
const existing=this.uiRoot.querySelector('[data-achievements-modal]');
if(existing)existing.remove();
}
openAchievementsModal(){if(!this.uiRoot||!this.uiRoot.ownerDocument)return null;
this._closeAchievementsModal();
const doc=this.uiRoot.ownerDocument;
const unlockedMap=this.slot.unlockedAchievements||{};
const allList=ALL_ACHIEVEMENT_IDS.map((id)=>ACHIEVEMENTS_DB[id]).filter(Boolean);
const unlockedCount=allList.filter((a)=>Boolean(unlockedMap[a.id])).length;
const totalPoints=allList.reduce((acc,a)=>acc+(a.points||0),0);
const earnedPoints=allList.reduce((acc,a)=>acc+(unlockedMap[a.id]?(a.points||0):0),0
);
const backdrop=doc.createElement('div');
backdrop.className='eb-modal-backdrop eb-interactive';
backdrop.setAttribute('data-achievements-modal','1');
backdrop.style.cssText='position:absolute;inset:0;z-index:950;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(4,8,14,0.82);pointer-events:auto;';
const rowsHtml=allList
.map((ach)=>{const isUnlocked=Boolean(unlockedMap[ach.id]);
const borderCol=isUnlocked?'rgba(238,196,98,0.65)':'rgba(115,130,145,0.32)';
const titleCol=isUnlocked?'var(--eb-gold-bright)':'var(--eb-text-silver)';
const badgeText=isUnlocked?'UNLOCKED':(ach.secret?'SECRET':'LOCKED');
const badgeCol=isUnlocked?'#4ed16e':'#8d9aa8';
return `
     <div data-ach-id="${ach.id}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;border-radius:8px;background:rgba(10,16,24,0.92);border:1px solid ${borderCol};">
      <div style="text-align:left;">
       <div style="font-family:var(--eb-font-display);font-size:0.88rem;color:${titleCol};">
        ${isUnlocked ? '🏆 ' : ''}${ach.title} <span style="font-size:0.7rem;opacity:0.7;">(${ach.patch})</span>
       </div>
       <div style="font-size:0.76rem;color:var(--eb-text-silver);margin-top:3px;">
        ${ach.description}
       </div>
      </div>
      <div style="text-align:right;white-space:nowrap;">
       <div style="font-family:var(--eb-font-num);font-weight:800;font-size:0.86rem;color:var(--eb-gold-bright);">${ach.points} G</div>
       <div style="font-size:0.66rem;font-weight:800;letter-spacing:0.06em;color:${badgeCol};">${badgeText}</div>
      </div>
     </div>
    `;
})
.join('');
backdrop.innerHTML=`
   <div class="eb-panel eb-panel-gold eb-modal-card" style="width:min(640px,92vw);max-height:84vh;display:flex;flex-direction:column;gap:12px;padding:18px 20px;">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(238,196,98,0.38);padding-bottom:8px;">
     <div>
      <div style="font-family:var(--eb-font-display);font-size:1.15rem;color:var(--eb-gold-bright);letter-spacing:0.08em;">
       GAME CENTER ACHIEVEMENTS
      </div>
      <div style="font-size:0.76rem;color:var(--eb-text-silver);">
       Unlocked ${unlockedCount} / ${allList.length} • ${earnedPoints} / ${totalPoints} G
      </div>
     </div>
     <button class="eb-btn eb-btn-gold" data-ach-close>CLOSE</button>
    </div>
    <div style="display:grid;gap:8px;overflow-y:auto;max-height:58vh;padding-right:4px;">
     ${rowsHtml}
    </div>
   </div>
  `;
const closeBtn=backdrop.querySelector('[data-ach-close]');
closeBtn?.addEventListener('click',()=>{this.audio?.playSFX?.('ui_modal_close');
this._closeAchievementsModal();
});
backdrop.addEventListener('click',(e)=>{if(e.target===backdrop){this.audio?.playSFX?.('ui_modal_close');
this._closeAchievementsModal();
}
});
this.uiRoot.appendChild(backdrop);
return backdrop;
}
_syncCharacterStoreUI(){if(!this.ui)return;
const totals=syncSaveSlotState(this.slot);
const unlockCtx={ngPlusCycle:this.slot.ngPlusCycle,...this.slot.unlockFlags,};
const catalog=ALL_ITEMS.map((it)=>({...getEffectiveItemSpec(it.id),category:it.slot,locked:!this.slot.itemProgress[it.id]?.owned&&!isItemUnlockedInStore(it,unlockCtx),}));
const masteryById={};
for(const it of ALL_ITEMS){const rec=this.slot.itemProgress[it.id]||{xp:0,masteryCount:0,masteredCycle:-1};
const targetXp=getItemMasteryTargetXP(it,this.slot.ngPlusCycle);
masteryById[it.id]={xp:rec.masteredCycle===this.slot.ngPlusCycle?targetXp:rec.xp,targetXp,masteredLevel:rec.masteredCycle===this.slot.ngPlusCycle?(this.slot.ngPlusCycle+1):0,};
}
const slotsSummary=this.saveSystem.listSlots().map((s)=>({slot:s.slotIndex+1,label:s.exists
?`Slot ${s.slotIndex + 1} — EBB ${s.ebb} • LVL ${s.level} (${s.gold.toLocaleString()}G)`
:`Slot ${s.slotIndex + 1} — Empty`,}));
const careerStats=this.getCareerStats();
this.ui.characterStoreUI.update({ebb:this.slot.ebb||1,ngPlusCycle:this.slot.ngPlusCycle||0,level:this.slot.level,xpCurrent:this.slot.currentLevelXP,xpNextLevel:xpRequiredForNextLevel(this.slot.level),gold:this.slot.gold,potions:(this.slot.potions?.full||0)+(this.slot.potions?.small||0),playerHP:this.survivorSession?this.survivorSession.persistentHP:this.slot.currentHP,playerMaxHP:totals.maxHP,unspentStatPoints:this.slot.unspentSkillPoints,restatCount:this.slot.restatCount||0,stats:totals.allocatedStats,totalStats:totals.totalStats,equipped:{...this.slot.equipped},ownedIds:[...this.slot.ownedItems],masteryById,catalog,careerStats,activeSlot:this.activeSlotIndex+1,saveSlotsSummary:slotsSummary,musicVolume:this.settings.musicVolume,sfxVolume:this.settings.sfxVolume,dodgeScale:this.settings.dodgeButtonScale,storeZoomMode:this.storeZoomMode,turntablePassthrough:true,});
}
async startSurvivorMode(){this.mpMatch=null;
syncSaveSlotState(this.slot);
this.survivorSession=new SurvivorArenaSession(this.slot,{seed:Date.now()&0xffff});
await this._launchNextSurvivorWave();
}
async _launchNextSurvivorWave(){if(!this.survivorSession)return;
const navSeq=++this._enterNodeSeq;
this._transitionLock=true;
try{const waveSpec=this.survivorSession.getCurrentWaveSpec();
await this._prefetchUrlsParallel([CASTLE_NODES.ARENA_DRY_DOCK.modelPath,...this._collectKnightLoadoutPaths(null),...this._collectFoeLoadoutPaths(waveSpec.foeId),]);
if(this._enterNodeSeq!==navSeq||!this.survivorSession)return;
this.slot.currentNodeId='ARENA_DRY_DOCK';
this._syncWeaponTrailElement(null);
this.renderer.clearScene();
this.renderer.setZoneByNode('ARENA_DRY_DOCK');
this._syncEbbAtmosphere('ARENA_DRY_DOCK');
await this._spawnArenaForNode('ARENA_DRY_DOCK',CASTLE_NODES.ARENA_DRY_DOCK.modelPath);
await this.spawnEquippedKnight([0,0,1.8],null,[0,0,-2.2]);
await this.spawnFoeActor(waveSpec.foeId,[0,0,-2.2],0,[0,0,1.8]);
this.renderer.evictUnusedAssets?.();
const survivorWaveRate=Math.min(1.36,+(1.04+0.014*Math.max(0,(waveSpec.wave??1)-1)).toFixed(3)
);
this.currentEncounterSpec={nodeId:'ARENA_DRY_DOCK',foeId:waveSpec.foeId,level:waveSpec.level,maxHP:waveSpec.maxHP,slashDamage:waveSpec.slashDamage,shieldDrain:2,animRate:survivorWaveRate,isBoss:waveSpec.isMilestoneBoss,magicAndElementalImmune:false,};
await this.engageCurrentEncounter({skipIntro:true});
}finally{if(this._enterNodeSeq===navSeq){this._transitionLock=false;
}
}
}
async startMultiplayerMode({autoStartRoundAsFoe=false}={}){this.survivorSession=null;
syncSaveSlotState(this.slot);
this.mpMatch=new MultiplayerArenaMatch(this.slot,{playerRole:'foe'});
this.mpUnlockedTiers=new Set([1]);
this.mpLobbyCountdownSec=0;
if(autoStartRoundAsFoe){await this._launchMultiplayerRound();
return;
}
this.mpLobbyCountdownSec=15.0;
this.phase='ARENA_PVP';
this._syncMultiplayerLobbyHUD();
}
async _enterMultiplayerLobbyAfterRound(roundRes){this.combatFSM=null;
this.arenaFoeCtrl=null;
if(!this.mpMatch||roundRes?.matchOver){this.mpLobbyCountdownSec=0;
await this.enterTitleScreen({skipSplash:true});
return;
}
this.mpLobbyCountdownSec=15.0;
this.phase='ARENA_PVP';
this._syncMultiplayerLobbyHUD();
}
_syncMultiplayerLobbyHUD(){if(!this.ui||!this.mpMatch)return;
const activeSpec=this.mpMatch.getActivePlayableFoeSpec();
const roleUpper=this.mpMatch.playerRole==='knight'?'KNIGHT':'FOE';
const arenaGold=this.mpMatch.playerRole==='knight'
?this.mpMatch.knightGold
:this.mpMatch.foeGold;
this.ui.showScreen(UI_SCREENS.ARENA_PVP,{subMode:'MP_LOBBY',roundNumber:this.mpMatch.round,playerRole:roleUpper,knightWins:this.mpMatch.knightWins,foeWins:this.mpMatch.foeWins,lobbyCountdownSec:Math.max(0,Math.ceil(this.mpLobbyCountdownSec||15)),arenaGold,playableFoes:MP_PLAYABLE_FOES.map((t)=>{const isUnlocked=this.mpMatch.unlockedFoeIds.has(t.foeId)||t.unlockGold===0;
return{id:t.foeId,foeId:t.foeId,tier:t.tier,rig:t.rig,archetype:t.archetype,shortName:t.name,name:`${t.name} (Tier ${t.tier})`,cost:isUnlocked?0:t.unlockGold,unlocked:isUnlocked,};
}),selectedFoeId:activeSpec.foeId,});
}
_resolveMultiplayerRoundOutcome(winnerRole){if(!this.mpMatch)return null;
const playerRole=this.mpMatch.playerRole==='knight'?'knight':'foe';
const roundRes=this.mpMatch.recordRoundResult(winnerRole);
const R=Math.max(1,Number(roundRes.roundResolved||this.mpMatch.round||1));
const playerWonRound=roundRes.winnerRole===playerRole;
const playerArenaGoldEarned=playerWonRound
?Number(roundRes.winnerPayout||0)
:Number(roundRes.loserPayout||0);
const roundStipend=playerWonRound?120+40*R:90+30*R;
const matchBonus=roundRes.matchOver
?roundRes.matchWinner===playerRole
?400
:200
:0;
const campaignStipendGold=roundStipend+matchBonus;
this.slot.gold=Math.max(0,(this.slot.gold??0)+campaignStipendGold);
const enriched=Object.freeze({...roundRes,playerRole,playerWonRound,playerArenaGoldEarned,comebackGoldApplied:!playerWonRound,campaignStipendGold,});
this._lastArenaPvpRoundResult=enriched;
this._notifyAchievements(roundRes.unlockedAchievements||[]);
this._persist();
return enriched;
}
getLastArenaPvpRoundResult(){return this._lastArenaPvpRoundResult;
}
getArenaAiTelemetry(){return{...this._arenaAiTelemetry};
}
commandPlayableFoeSlash(dir8){if(this.phase!=='ARENA_PVP'||
this.mpMatch?.playerRole!=='foe'||
!this.arenaFoeCtrl||
!this.combatFSM
){return null;
}
if(this.combatFSM.state!==DUEL_STATES.NEUTRAL_STANDOFF&&
this.combatFSM.state!==DUEL_STATES.FOE_GUARD_DEFLECT
){return null;
}
const sw=this.arenaFoeCtrl.commandSwipeAttack(dir8);
if(!sw)return null;
this.combatFSM.startFoeChain([sw]);
this._lastPlayableFoeAction={kind:sw.isChop?'HEAVY_CHOP':'LIGHT_SLASH',dir:dir8&7,speedPowerSlider:this.arenaFoeCtrl.speedPowerSlider,damageMultiplier:sw.damageMultiplier,blockBehavior:sw.blockBehavior,swing:sw,};
this._syncArenaFoeHUD();
return sw;
}
commandPlayableFoeDefense(kind='GUARD',side='BACK'){if(this.phase!=='ARENA_PVP'||
this.mpMatch?.playerRole!=='foe'||
!this.arenaFoeCtrl||
!this.combatFSM
){return null;
}
if(this.combatFSM.state!==DUEL_STATES.NEUTRAL_STANDOFF&&
this.combatFSM.state!==DUEL_STATES.FOE_GUARD_DEFLECT
){return null;
}
const normKind=String(kind||'GUARD').trim().toUpperCase();
this.arenaFoeCtrl.remainingPips=this.arenaFoeCtrl.maxPips;
this.arenaFoeCtrl.timeSinceLastSwingSec=0;
this.arenaFoeCtrl.idleExhaustionRemainingSec=4.0;
if(normKind==='EVADE'||normKind==='DODGE'||normKind==='STEPBACK'){const durationSec=0.42;
this.combatFSM.activeChain=[];
this.combatFSM.chainIndex=0;
this.combatFSM.currentSwing=null;
this.combatFSM._enterState(DUEL_STATES.FOE_STEPBACK,durationSec);
if(this.sceneActors.foe){playBestClip(this.sceneActors.foe,['Dodge_Stepback','Stepback','Idle_Combat'],{loop:false,speed:1.05,restart:true,});
}
const action={kind:'EVADE',side:String(side||'BACK').toUpperCase(),durationSec,};
this._lastPlayableFoeAction=action;
this._syncArenaFoeHUD();
return action;
}
const durationSec=0.55;
this.combatFSM.activeChain=[];
this.combatFSM.chainIndex=0;
this.combatFSM.currentSwing=null;
this.combatFSM._enterState(DUEL_STATES.FOE_GUARD_DEFLECT,durationSec);
if(this.sceneActors.foe){playBestClip(this.sceneActors.foe,['Block_Idle','Parry_Deflect','Idle_Combat'],{loop:false,speed:1.0,restart:true,});
}
const action={kind:'GUARD',side:'CENTER',durationSec,};
this._lastPlayableFoeAction=action;
this._syncArenaFoeHUD();
return action;
}
triggerPlayableFoeFurySpecial({source='BUTTON'}={}){if(!this.arenaFoeCtrl||!this.combatFSM)return null;
const tier=Math.max(0,Math.min(3,this.arenaFoeCtrl.furyTier??0));
if(tier<1)return null;
if(this.arenaFoeCtrl.remainingPips<=0){this.arenaFoeCtrl.remainingPips=1;
}
const baseSwings=this.arenaFoeCtrl.activateFuryChain();
if(!baseSwings||baseSwings.length===0)return null;
this.combatInput.superReady=false;
const tierSpec=this.arenaFoeCtrl.tierSpec||{};
const speedScalar=tierSpec.speedScalar||1.0;
const elem=tierSpec.chopElement||null;
const elemBonus=tierSpec.chopElemBonus||0;
const foeActor=this.sceneActors.foe;
const tPos=foeActor?.position||this.combatFoeAnchor||[0,0,-1.2];
const tGround=[tPos[0],(tPos[1]??0)+0.03,tPos[2]];
const tSparkPos=[tPos[0],(tPos[1]??0)+1.35,tPos[2]+0.35];
let specialName='Fury Guard-Crush Bash';
let shockwaveRadius=1.65;
let shockwaveColor=[1.0,0.68,0.18];// Amber
let shockwaveCount=34;
let speedMultiplier=1.0;
let punchStrength=0.65;
let swings=baseSwings;
if(tier===1){specialName='Unblockable Guard-Crush Bash';
shockwaveRadius=1.65;
shockwaveColor=[1.0,0.68,0.18];
shockwaveCount=34;
speedMultiplier=1.05;
punchStrength=0.66;
swings=[{moveName:'Fury T1 Unblockable Guard-Crush Bash',attackCategory:'SHIELD_BASH',trajectory:'Center',windupDurationSec:0.68 / speedScalar,scratchable:false,parryable:false,blockBehavior:'GUARD_CRUSH_UNBLOCKABLE',shieldDrainPoints:3,validDodges:['LEFT','RIGHT'],damageMultiplier:1.35,bonusElement:elem,bonusElementDamage:elemBonus,triggersBreakOnDefense:{parry:false,dodge:true,block:false},isFinalChainPip:true,},];
}else if(tier===2){specialName='Blazing Fury Flurry';
shockwaveRadius=1.85;
shockwaveColor=[1.0,0.48,0.16];
shockwaveCount=42;
speedMultiplier=1.30;
punchStrength=0.86;
swings=[{moveName:'Blazing Fury Slash 1',attackCategory:'WEAPON_LIGHT',trajectory:'L -> R',windupDurationSec:0.56 /(speedScalar*1.30),furySpeedMult:1.30,scratchable:false,parryable:false,blockBehavior:'BLOCKABLE',shieldDrainPoints:2,validDodges:['LEFT'],damageMultiplier:1.20,bonusElement:elem,bonusElementDamage:elemBonus,triggersBreakOnDefense:{parry:false,dodge:false,block:false},isFinalChainPip:false,},{moveName:'Blazing Fury Slash 2',attackCategory:'WEAPON_LIGHT',trajectory:'R -> L',windupDurationSec:0.54 /(speedScalar*1.30),furySpeedMult:1.30,scratchable:false,parryable:false,blockBehavior:'BLOCKABLE',shieldDrainPoints:2,validDodges:['RIGHT'],damageMultiplier:1.30,bonusElement:elem,bonusElementDamage:elemBonus,triggersBreakOnDefense:{parry:false,dodge:false,block:false},isFinalChainPip:false,},{moveName:'Blazing Fury Finisher',attackCategory:'WEAPON_HEAVY',isChop:true,trajectory:'UL -> DR',windupDurationSec:0.68 /(speedScalar*1.30),furySpeedMult:1.30,scratchable:false,parryable:false,blockBehavior:'GUARD_CRUSH_UNBLOCKABLE',shieldDrainPoints:3,validDodges:['LEFT'],damageMultiplier:1.55,bonusElement:elem,bonusElementDamage:elemBonus,triggersBreakOnDefense:{parry:false,dodge:true,block:false},isFinalChainPip:true,},];
}else{specialName='Spring Tide Cataclysm Slam';
shockwaveRadius=2.2;
shockwaveColor=[1.0,0.14,0.22];
shockwaveCount=54;
speedMultiplier=1.22;
punchStrength=1.18;
swings=[{moveName:'Spring Tide Cataclysm Cleave 1',attackCategory:'WEAPON_HEAVY',trajectory:'R -> L',windupDurationSec:0.54 / speedScalar,scratchable:false,parryable:false,blockBehavior:'BLOCKABLE',shieldDrainPoints:3,validDodges:['RIGHT'],damageMultiplier:1.35,bonusElement:elem||'drain',bonusElementDamage:Math.max(15,elemBonus),triggersBreakOnDefense:{parry:false,dodge:false,block:false},isFinalChainPip:false,},{moveName:'Spring Tide Cataclysm Bash 2',attackCategory:'SHIELD_BASH',trajectory:'Center',windupDurationSec:0.64 / speedScalar,scratchable:false,parryable:false,blockBehavior:'GUARD_CRUSH_UNBLOCKABLE',shieldDrainPoints:3,validDodges:['LEFT','RIGHT'],damageMultiplier:1.45,bonusElement:elem||'drain',bonusElementDamage:Math.max(15,elemBonus),triggersBreakOnDefense:{parry:false,dodge:false,block:false},isFinalChainPip:false,},{moveName:'Spring Tide Cataclysm Overhead Slam',attackCategory:'WEAPON_HEAVY',isChop:true,isHeavyOvercommit:true,trajectory:'Up -> Down',windupDurationSec:0.82 / speedScalar,scratchable:false,parryable:false,blockBehavior:'GUARD_CRUSH_UNBLOCKABLE',shieldDrainPoints:4,validDodges:['LEFT','RIGHT'],damageMultiplier:1.85,bonusElement:elem||'drain',bonusElementDamage:Math.max(22,elemBonus),triggersBreakOnDefense:{parry:false,dodge:true,block:false},isFinalChainPip:true,},];
}
this._pvpFoeTrailRemainSec=Math.max(this._pvpFoeTrailRemainSec,1.45);
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(tGround,{radius:shockwaveRadius,color:shockwaveColor,count:shockwaveCount,duration:tier>=3?0.52:0.40,});
this.renderer?.vfx?.spawnParrySparks?.(tSparkPos,[0,0.65,0.75],tier*20);
if(tier>=3){this.renderer?.vfx?.spawnElementalBurst?.(tSparkPos,'drain');
this.renderer?.triggerContactFlash?.(tSparkPos,4.8,1.1,1.4);
}
this.audio?.playSFX?.('super_burst');
this.renderer?.camera?.triggerImpactPunch?.({kind:`FOE_FURY_T${tier}`,dirX:0,slashVector:[0,-1],strength:punchStrength,intensity:punchStrength,});
this.combatFSM.startFoeChain(swings);
if(tier===2&&foeActor){foeActor.animSpeed=Math.max(foeActor.animSpeed||1.0,1.30);
}
const baseSlashDmg=Number(this.combatFSM.foe?.slashDamage||65);
const totalDamageMultiplier=+swings
.reduce((acc,sw)=>acc+Number(sw.damageMultiplier||1.0),0)
.toFixed(4);
const totalElemBonus=swings.reduce((acc,sw)=>acc+Number(sw.bonusElementDamage||0),0
);
const estimatedRawDamage=Math.round(baseSlashDmg*totalDamageMultiplier+totalElemBonus);
const summary={tier,source,specialName,foeId:tierSpec.id||this.combatFSM.foe?.id||null,swingCount:swings.length,totalDamageMultiplier,estimatedRawDamage,shockwaveRadius,speedMultiplier,punchStrength,};
this._lastFoeFurySpecial=summary;
this._syncArenaFoeHUD();
return summary;
}
async _launchMultiplayerRound(){if(!this.mpMatch)return;
this._transitionLock=true;
try{this.mpLobbyCountdownSec=0;
const foeTierSpec=this.mpMatch.getActivePlayableFoeSpec();
await this._prefetchUrlsParallel([CASTLE_NODES.ARENA_DRY_DOCK.modelPath,...this._collectKnightLoadoutPaths(null),...this._collectFoeLoadoutPaths(foeTierSpec.foeId),]);
this.slot.currentNodeId='ARENA_DRY_DOCK';
this.combatFSM=null;
this.arenaFoeCtrl=null;
this.sceneActors.arena=null;
this.sceneActors.hero=null;
this.sceneActors.foe=null;
this._syncWeaponTrailElement(null);
this.renderer.clearScene();
this.renderer.setZoneByNode('ARENA_DRY_DOCK');
this._syncEbbAtmosphere('ARENA_DRY_DOCK');
await this._spawnArenaForNode('ARENA_DRY_DOCK',CASTLE_NODES.ARENA_DRY_DOCK.modelPath);
const foeSpec=getFoeById(foeTierSpec.foeId)||getFoeById('foe_01');
const rigClass=foeSpec?.rigClass||foeTierSpec.rig||'RIG_A_KNIGHT';
const standoff=resolveCombatStandoffPositions('ARENA_DRY_DOCK',rigClass);
await this.spawnEquippedKnight(standoff.playerPos,null,standoff.foePos);
await this.spawnFoeActor(foeTierSpec.foeId,standoff.foePos,0,standoff.playerPos);
this.renderer.evictUnusedAssets?.();
const isFoeRole=this.mpMatch.playerRole==='foe';
this.renderer.camera.setCombatAnchors(standoff.playerPos,standoff.foePos,{rigClass,foeScale:foeSpec?.scale||1.0,isFoePvp:isFoeRole,});
this.currentEncounterSpec={nodeId:'ARENA_DRY_DOCK',foeId:foeTierSpec.foeId,level:12+this.mpMatch.round*6,maxHP:1400+foeTierSpec.tier*350,slashDamage:45+foeTierSpec.attackBonus,elementalType:foeTierSpec.chopElement||null,elementalDamage:foeTierSpec.chopElemBonus||0,shieldDrain:2,animRate:foeTierSpec.speedScalar,isBoss:true,magicAndElementalImmune:false,};
this.aiKnightCooldownSec=0.55;
this.aiKnightMagicCooldownSec=1.15;
this._arenaAiTelemetry={parriesAttempted:0,dodgesAttempted:0,blocksAttempted:0,magicCasts:0,comboHitsAttempted:0,guardProbesDeflected:0,};
this._lastPlayableFoeAction=null;
await this.engageCurrentEncounter({skipIntro:true});
}finally{this._transitionLock=false;
}
}
_bindUIActions(){this.ui.on('*',async(action,payload)=>{switch(action){case 'CYCLE_SAVE_SLOT':{this.activeSlotIndex=(this.activeSlotIndex+1)%5;
this.settings=this.saveSystem.saveGlobalSettings({activeSlotIndex:this.activeSlotIndex});
this.slot=this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
syncSaveSlotState(this.slot);
await this.enterTitleScreen({skipSplash:true});
break;
}
case 'START_CAMPAIGN':{if(this._transitionLock)break;
this.survivorSession=null;
this.mpMatch=null;
if(!this.slot.prologueCompleted){await this.enterNode('NODE_00',{autoEngage:true});
}else{await this.enterNode(this.slot.currentNodeId||'NODE_01');
}
break;
}
case 'START_SURVIVOR':
if(this._transitionLock)break;
await this.startSurvivorMode();
break;
case 'START_MULTIPLAYER':
if(this._transitionLock)break;
await this.startMultiplayerMode();
break;
case 'OPEN_ACHIEVEMENTS':
this.openAchievementsModal();
break;
case 'CUTSCENE_BEAT_ADVANCE':{if(Number.isFinite(payload?.videoSeekSec)){this.cutsceneElapsedSec=Math.max(0,Number(payload.videoSeekSec));
}
break;
}
case 'CUTSCENE_PLAYBACK_SPEED':{this._cutscenePlaybackSpeed=payload?.speed===2?2:1;
break;
}
case 'CUTSCENE_AUDIO_TAIL':{if(payload?.nextTrackId){this._lastCutsceneTailHandoff={...payload,triggeredAt:this.cutsceneElapsedSec};
this.audio?.playMusic?.(payload.nextTrackId,{fadeSec:payload.nextFadeSec??0.30,nodeId:payload.nextNodeId||null,zone:payload.nextZone||null,inCombat:Boolean(payload.nextInCombat),});
}
break;
}
case 'CUTSCENE_COMPLETE':{this._restorePreCutsceneActorTransforms();
const cb=this.postCutsceneCallback;
this.postCutsceneCallback=null;
if(cb)await cb();
if(this._rafId!==null&&this.phase!=='CUTSCENE'&&(this.renderer?.instances?.size||0)>0&&!this.renderer?._isContextLost){this.renderer?.renderFrame?.(0);
}
break;
}
case 'CREDITS_COMPLETE':{const endingId=payload.endingId;
if(endingId==='ENDING_TEND'){this.renderer.hologramMode=null;
this.phase='MODAL';
const genCard=formatGenerationalCard(this.slot.ebb||1,this.rng);
this.ui.showScreen(UI_SCREENS.EBB_CARD,{yearsLater:genCard.yearsLater,ebb:this.slot.ebb,headline:genCard.headline,note:'The ebb sets her back on the Shingle.',});
}else{const canNgPlus=endingId==='ENDING_ROOT'&&Boolean(this.slot.newGamePlusEligible);
this.phase='MODAL';
this.ui.showScreen(UI_SCREENS.HOLOGRAM_CONSOLE,{endingId,canStartNgPlus:canNgPlus,consoleScreenX:0.50,consoleScreenY:0.58,});
}
break;
}
case 'HOLOGRAM_PROCEED_NEXT_EBB':{this.renderer.hologramMode=null;
if(payload.endingId==='ENDING_ROOT'){continueCurrentCycleAfterCantor(this.slot,this._getWorldEnchantmentTiers());
this._persist();
}
this.phase='MODAL';
const genCard=formatGenerationalCard(this.slot.ebb||1,this.rng);
this.ui.showScreen(UI_SCREENS.EBB_CARD,{yearsLater:genCard.yearsLater,ebb:this.slot.ebb,headline:genCard.headline,});
break;
}
case 'START_NEW_GAME_PLUS':{this.renderer.hologramMode=null;
startEbbNewGamePlus(this.slot);
for(const it of ALL_ITEMS){const rec=this.slot.itemProgress[it.id];
rec.owned=Boolean(it.starter);
rec.xp=0;
}
syncSaveSlotState(this.slot);
this._persist();
this.phase='MODAL';
this.ui.showScreen(UI_SCREENS.EBB_CARD,{yearsLater:20,ebb:1,note:`NewGame+${this.slot.ngPlusCycle}: Level & Stats Kept — Re-Master Gear (Item^${this.slot.ngPlusCycle + 1})!`,});
break;
}
case 'EBB_CARD_COMPLETE':{if(this._transitionLock)break;
if(this._pendingEbbVow){const vowScene=this._pendingEbbVow;
this._pendingEbbVow=null;
this._transitionLock=true;
this._setTransitionLoadingPill(true);
try{if(this._ebbVowStagePromise){await this._ebbVowStagePromise;
this._ebbVowStagePromise=null;
}else if(!this.sceneActors.arena||!this.sceneActors.hero){const n1=CASTLE_NODES.NODE_01;
const eq=this.slot.equipped||STARTER_LOADOUT;
const vowTotals=computePlayerTotals(this.slot);
const vowEnc=n1.encounter
?computeNodeEncounterSpec('NODE_01',this.slot,{playerMaxHP:vowTotals.maxHP,playerBaseSlashDmg:vowTotals.rawPhysicalDamage,phase:1,})
:null;
await Promise.all([
this._prefetchUrlsParallel([n1.modelPath,...this._collectKnightLoadoutPaths(eq),...(vowEnc?this._collectFoeLoadoutPaths(vowEnc.foeId):[]),]),
this._prewarmCutsceneMedia('SCENE_02_FIRST_EBB',{musicTrackId:'track_05'}),
]);
this._prewarmedPrologueFoe=null;
this._prologueThroneObserver=null;
this.renderer.clearScene();
this.renderer.setZoneByNode('NODE_01');
this._syncEbbAtmosphere('NODE_01');
const pPos=n1.encounter?.playerCombatPos||[0,0,1.8];
const tPos=n1.encounter?.foeSpawnPos||[0,0,-2.2];
await this._spawnArenaForNode(n1.id,n1.modelPath);
await this.spawnEquippedKnight(pPos,eq,tPos);
this.currentEncounterSpec=vowEnc;
if(vowEnc){await this.spawnFoeActor(vowEnc.foeId,tPos,0,pPos);
}
await this._spawnNodeWorldProps(n1);
this._stagedEbbVowNode='NODE_01';
this.renderer.evictUnusedAssets?.();
}
}finally{this._transitionLock=false;
this._setTransitionLoadingPill(false);
}
this.playCutscene(vowScene,async()=>{await this.enterNode('NODE_01',{reuseStagedScene:true,skipWalk:false});
},{eye:[-0.85,1.55,3.65],target:[0.0,1.42,1.80],fov:40.0,}
);
}else{await this.enterNode('NODE_01',{skipWalk:false});
}
break;
}
case 'PAN_EXPLORATION_CAMERA':{this.panExplorationCamera(payload.deltaYawDeg||0,payload.deltaPitchDeg||0);
break;
}
case 'TAP_EXPLORATION_VIEWPORT':{if(this._transitionLock||this.phase!=='EXPLORATION')break;
const rect=this.canvas?.getBoundingClientRect?.()||{left:0,top:0,width:this._viewportWidth(),height:this._viewportHeight(),};
const W=Math.max(1,rect.width||this._viewportWidth());
const H=Math.max(1,rect.height||this._viewportHeight());
const lx=Number(payload?.clientX??0)-(rect.left||0);
const ly=Number(payload?.clientY??0)-(rect.top||0);
this.tryPickWorldProp3D(lx,ly,W,H,{poiGuided:true});
break;
}
case 'COMPLETE_GUIDED_WALK':{await this.completeGuidedPoiWalk();
break;
}
case 'SELECT_VANTAGE_POI':{if(this._transitionLock||this.phase!=='EXPLORATION'||!payload?.vantageId)break;
const targetVantageId=String(payload.vantageId);
if(this._activeGuidedWalk?.category===POI_CATEGORIES.VANTAGE&&
this._activeGuidedWalk.id===targetVantageId
){await this.completeGuidedPoiWalk();
break;
}
const curNodeId=this.slot?.currentNodeId||'NODE_01';
const vp=
targetVantageId==='entry'
?resolveEntryVantageSpec(curNodeId)
:getNodeVantageWaypoints(curNodeId,{activeVantageId:this._activeVantageId||'entry',}).find((v)=>v.id===targetVantageId);
if(!vp)break;
this.startGuidedPoiWalk({id:vp.id,category:POI_CATEGORIES.VANTAGE,label:vp.label,targetPos:vp.heroPos,targetEye:vp.cameraEye,targetLookAt:vp.cameraLookAt,onArrive:()=>{this._activeVantageId=vp.id;
this._explorationHeroPos=[...vp.heroPos];
this._explorationHeroFaceTarget=[vp.cameraLookAt[0],0.0,vp.cameraLookAt[2]];
this.renderer.camera.setExplorationVantage(vp.cameraEye,vp.cameraLookAt,{snap:true});
this._updateExplorationKnightPose();
this._syncExplorationHUD();
},});
break;
}
case 'SELECT_PATH_NODE':{if(this._transitionLock||
!payload?.targetNodeId||
payload.targetNodeId===this.slot?.currentNodeId
){break;
}
const targetNodeId=payload.targetNodeId;
if(this._activeGuidedWalk?.category===POI_CATEGORIES.ROUTE&&
this._activeGuidedWalk.id===targetNodeId
){await this.completeGuidedPoiWalk();
break;
}
if(payload.poiGuided&&this.phase==='EXPLORATION'){const curNode=CASTLE_NODES[this.slot?.currentNodeId||'NODE_01'];
const link=curNode?.outgoingLinks?.find((l)=>l.targetNodeId===targetNodeId);
this.startGuidedPoiWalk({id:targetNodeId,category:POI_CATEGORIES.ROUTE,label:link?.label||'ADVANCE',targetPos:link?.worldAnchor||[0,1.4,-6.5],onArrive:async()=>{if(this._transitionLock||targetNodeId===this.slot?.currentNodeId)return;
advanceToCastleNode(this.slot,targetNodeId);
this._persist();
await this.enterNode(targetNodeId);
},});
break;
}
advanceToCastleNode(this.slot,targetNodeId);
this._persist();
await this.enterNode(targetNodeId);
break;
}
case 'COLLECT_WORLD_LOOT':{if(payload?.poiGuided&&this.phase==='EXPLORATION'){await this._triggerGuidedLootWalkOrCollect(payload.lootId,payload.kind);
}else{this.handleCollectWorldLoot(payload.lootId,payload.kind);
}
break;
}
case 'ENGAGE_FOE':{if(!this.currentEncounterSpec)break;
if(this._activeGuidedWalk?.category===POI_CATEGORIES.DUEL){await this.completeGuidedPoiWalk();
break;
}
if(payload?.poiGuided&&this.phase==='EXPLORATION'){const curNodeId=this.slot?.currentNodeId||'NODE_01';
const dbFoe=getFoeById(this.currentEncounterSpec.foeId)||getFoeById('foe_09');
const standoff=resolveCombatStandoffPositions(curNodeId,dbFoe?.rigClass||'RIG_A_KNIGHT'
);
this.startGuidedPoiWalk({id:this.currentEncounterSpec.foeId,category:POI_CATEGORIES.DUEL,label:dbFoe?.name?`CHALLENGE ${dbFoe.name}`:'CHALLENGE WRECKER',targetPos:standoff.foePos,standoffPos:standoff.playerPos,onArrive:async()=>{await this.engageCurrentEncounter();
},});
break;
}
await this.engageCurrentEncounter();
break;
}
case 'OPEN_CHARACTER_HUB':{await this.openCharacterStore({returnScreen:UI_SCREENS.EXPLORATION});
break;
}
case 'CLOSE_CHARACTER_HUB':{if(this.returnScreenAfterStore===UI_SCREENS.ARENA_PVP&&this.survivorSession){this.phase='ARENA_PVP';
this.ui.showScreen(UI_SCREENS.ARENA_PVP,{subMode:'SURVIVOR_BANNER',waveNumber:Math.max(1,this.survivorSession.wave-1),knightHP:this.survivorSession.persistentHP,knightMaxHP:this.survivorSession.maxHP,});
}else{await this.enterNode(this.slot.currentNodeId||'NODE_01',{skipWalk:true});
}
break;
}
case 'ROTATE_KNIGHT_TURNTABLE':{const deltaDeg=(payload.deltaRad||0)*(180 / Math.PI);
this.storePortraitYawDeg+=deltaDeg;
this.renderer.camera.turntableYawDeg+=deltaDeg;
if(this.phase==='STORE'&&this.sceneActors.hero){const pos=this.sceneActors.hero.position;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],(this.storePortraitYawDeg*Math.PI)/ 180);
this.sceneActors.hero.setTransform(pos,rot,1.0);
}
break;
}
case 'TOGGLE_STORE_ZOOM':
case 'SET_STORE_ZOOM':
case 'STORE_ZOOM_TOGGLE':{this._storeZoomHandledByUiActionStamp=true;
Promise.resolve().then(()=>{this._storeZoomHandledByUiActionStamp=false;
});
const explicit=payload?.mode||payload?.storeZoomMode||null;
if(explicit){this.setStoreZoomMode(explicit,{source:action,playSfx:false,syncUI:false});
}else{this.toggleStoreZoomMode({source:action,playSfx:false,syncUI:false});
}
break;
}
case 'PREVIEW_STORE_ITEM':{const item=ITEMS_BY_ID[payload.itemId];
if(item){const slotKey=item.slot||item.category||payload.category||'weapon';
const previewEq={...this.slot.equipped,[slotKey]:item.id};
await this._applyStorePortraitFraming(previewEq,{changedSlot:slotKey});
}
break;
}
case 'BUY_ITEM':{syncSaveSlotState(this.slot);
const itemSpec=ITEMS_BY_ID[payload.itemId];
const slotKey=itemSpec?.slot||itemSpec?.category||null;
const res=buyStoreItem(this.slot,payload.itemId,{autoEquip:true});
if(res.ok){const isArmor=slotKey==='armor';
if(this.survivorSession){const tot=computePlayerTotals(this.slot);
this.survivorSession.applyMaxHPUpgradeDelta(tot.maxHP,isArmor);
}
this.syncEquippedWeaponTrail();
this._persist();
if(!this.ui)this.audio?.playSFX?.('ui_purchase_gold');
await this._applyStorePortraitFraming(null,{changedSlot:slotKey,suppressEquipSfx:true});
this._syncCharacterStoreUI();
}
break;
}
case 'SELL_ITEM':{syncSaveSlotState(this.slot);
const res=sellInventoryItem(this.slot,payload.itemId);
if(res.ok){if(!this.ui)this.audio?.playSFX?.('ui_purchase_gold');
this.syncEquippedWeaponTrail();
this._persist();
await this._applyStorePortraitFraming(null);
this._syncCharacterStoreUI();
}
break;
}
case 'EQUIP_ITEM':{syncSaveSlotState(this.slot);
const itemSpec=ITEMS_BY_ID[payload.itemId];
const slotKey=itemSpec?.slot||itemSpec?.category||payload.category||null;
const res=equipItem(this.slot,payload.itemId,{fullHealOnArmorChange:false});
if(res.ok){if(!this.ui)this.audio?.playSFX?.(resolveEquipFoleyCue(slotKey));
this.syncEquippedWeaponTrail();
this._persist();
if(this.phase==='STORE'){await this._applyStorePortraitFraming(null,{changedSlot:slotKey,suppressEquipSfx:true});
this._syncCharacterStoreUI();
}
}
break;
}
case 'INSTANT_MASTER_ITEM':{syncSaveSlotState(this.slot);
const res=masterItemWithGold(this.slot,payload.itemId);
if(res.ok){if(!this.ui)this.audio?.playSFX?.('ui_mastered');
if(this.survivorSession&&res.levelUpSummary.fullHealTriggered){this.survivorSession.persistentHP=res.levelUpSummary.maxHP;
}
this._persist();
this._syncCharacterStoreUI();
}
break;
}
case 'ALLOCATE_STAT_POINT':{syncSaveSlotState(this.slot);
const res=allocateSkillPoint(this.slot,payload.stat,1);
if(res.ok){if(!this.ui)this.audio?.playSFX?.('ui_stat_upgrade');
if(this.survivorSession&&payload.stat==='health'){this.survivorSession.applyMaxHPUpgradeDelta(res.totals.maxHP,false);
}
this._persist();
this._syncCharacterStoreUI();
}
break;
}
case 'RESPEC_STATS':{syncSaveSlotState(this.slot);
const res=resetAllocatedStats(this.slot);
if(res.ok){this._persist();
this._syncCharacterStoreUI();
}
break;
}
case 'USE_POTION_OUT_OF_COMBAT':{syncSaveSlotState(this.slot);
const pType=(this.slot.potions?.full||0)>0?'full':'small';
const res=useHealthPotion(this.slot,pType,false);
if(res.ok){if(this.survivorSession){this.survivorSession.persistentHP=this.slot.currentHP;
}
this._persist();
if(this.phase==='STORE'){await this._applyStorePortraitFraming(null,{changedSlot:'potion'});
}
this._syncCharacterStoreUI();
}
break;
}
case 'DODGE_LEFT_DOWN':
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.commandPlayableFoeDefense('EVADE','LEFT');
}else{this.combatFSM?.handleIntent({type:'DODGE_START',side:'LEFT'});
}
break;
case 'DODGE_LEFT_UP':
if(!(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe')){this.combatFSM?.handleIntent({type:'DODGE_END',side:'LEFT'});
}
break;
case 'DODGE_RIGHT_DOWN':
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.commandPlayableFoeDefense('EVADE','RIGHT');
}else{this.combatFSM?.handleIntent({type:'DODGE_START',side:'RIGHT'});
}
break;
case 'DODGE_RIGHT_UP':
if(!(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe')){this.combatFSM?.handleIntent({type:'DODGE_END',side:'RIGHT'});
}
break;
case 'BLOCK_DOWN':
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.commandPlayableFoeDefense('GUARD','CENTER');
}else{this.combatFSM?.handleIntent({type:'BLOCK_START'});
}
break;
case 'BLOCK_UP':
if(!(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe')){this.combatFSM?.handleIntent({type:'BLOCK_END'});
}
break;
case 'TRIGGER_SUPER':
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.triggerPlayableFoeFurySpecial({source:'HUD_SUPER_BTN'});
}else{this.combatFSM?.handleIntent({type:'SUPER_TAP'});
}
break;
case 'FOE_GUARD':
this.commandPlayableFoeDefense('GUARD','CENTER');
break;
case 'FOE_EVADE':
this.commandPlayableFoeDefense('EVADE',payload?.side||'BACK');
break;
case 'OPEN_MAGIC_CANVAS':
this.combatFSM?.handleIntent({type:'MAGIC_TAP'});
this._syncCombatHUD();
break;
case 'SUBMIT_MAGIC_RUNE_STROKES':{if(!this.combatFSM)break;
const convertedStrokes=(payload.strokes||[]).map((st)=>
st.map((p)=>({x:p.x,yUp:640-p.y}))
);
const allowed=this.combatFSM.magicController.getAllowedSpellIds();
const evalRes=this.runeRecognizer.recognize(convertedStrokes,allowed);
const castRes=this.combatFSM.magicController._finalizeEvaluation(evalRes);
this.combatFSM._resolveMagicCanvasResult(castRes);
this._syncCombatHUD();
break;
}
case 'TAP_STAB_RETICLE':
this.combatFSM?.handleIntent({type:'STAB_KEY_TAP'});
break;
case 'TAP_SWORD_CLASH':
this.combatFSM?.handleIntent({type:'CLASH_TAP'});
break;
case 'PAUSE_COMBAT':
this.combatPaused=true;
break;
case 'RESUME_COMBAT':
this.combatPaused=false;
break;
case 'RETURN_TO_TITLE':
this.combatPaused=false;
await this.enterTitleScreen({skipSplash:true});
break;
case 'LENS_CHOICE_TEND':{this.combatFSM?.chooseTendLight();
const tendRes=resolveKeeperMidFightChoice(this.slot,'CHOICE_TEND_LIGHT',this._getWorldEnchantmentTiers()
);
this._recordEndingUnlocked('ENDING_TEND');
this._notifyAchievements(tendRes.unlockedAchievements);
this._persist();
this.playCutscene(tendRes.cutscene,()=>{this.phase='MODAL';
this.ui.showScreen(UI_SCREENS.CREDITS,{endingId:'ENDING_TEND',subtitle:'OFF THE CHART — KEEPER OF THE LIGHT',});
});
break;
}
case 'LENS_CHOICE_BREAK':{const refRes=resolveKeeperMidFightChoice(this.slot,'CHOICE_BREAK_LENS',this._getWorldEnchantmentTiers()
);
this.playCutscene(refRes.cutscene,()=>{this.combatFSM?.chooseBreakTheLens();
this.phase='COMBAT';
this.ui.showScreen(UI_SCREENS.COMBAT,{nodeId:'NODE_11',foeId:'foe_07',});
});
break;
}
case 'VICTORY_OPEN_STATS':
await this.continueAfterVictoryModal();
if(this.phase==='EXPLORATION'){await this.openCharacterStore({returnScreen:UI_SCREENS.EXPLORATION});
}
break;
case 'VICTORY_CONTINUE':
await this.continueAfterVictoryModal();
break;
case 'DEFEAT_RESTART_BATTLE':
if(this.slot.currentNodeId==='NODE_00'){await this.enterNode('NODE_00',{autoEngage:true,skipIntro:true});
}else{this.slot.currentHP=this.slot.maxHP;
await this.engageCurrentEncounter({skipIntro:true});
}
break;
case 'PROLOGUE_ENTER_SPRING_TIDE':{const negRes=triggerSpringTideFromPrologue(this.slot,{landedCounterHitsInTutorial:this._lastPrologueCounterHits||0,selectedRestartCastle:true,});
syncSaveSlotState(this.slot);
this._notifyAchievements(negRes.unlockedAchievements);
this._persist();
await this.enterNode('NODE_01');
break;
}
case 'DEFEAT_NEXT_EBB':{const deathRes=handlePlayerDeath(this.slot,this._getWorldEnchantmentTiers());
syncSaveSlotState(this.slot);
this._notifyAchievements(deathRes.unlockedAchievements);
this._persist();
this.playCutscene(deathRes.deathCutscene,()=>{this.phase='MODAL';
this.ui.showScreen(UI_SCREENS.EBB_CARD,{yearsLater:deathRes.generationalCard.yearsLater,ebb:deathRes.newEbb,});
});
break;
}
case 'SET_MUSIC_VOLUME':
this.settings=this.saveSystem.saveGlobalSettings({musicVolume:payload.value});
this.audio.setMusicVolume(payload.value);
break;
case 'SET_SFX_VOLUME':
this.settings=this.saveSystem.saveGlobalSettings({sfxVolume:payload.value});
this.audio.setSFXVolume(payload.value);
break;
case 'SET_DODGE_BUTTON_SCALE':
this.settings=this.saveSystem.saveGlobalSettings({dodgeButtonScale:payload.value});
this.combatInput.setDodgeSizeScale(payload.value);
this.ui.setDodgeButtonScale(payload.value);
break;
case 'ACCESSIBILITY_CHANGED':
case 'ACCESSIBILITY_OPTIONS_CHANGED':
case 'SET_ACCESSIBILITY_OPTIONS':
case 'INPUT_COMFORT_CHANGED':
case 'SET_INPUT_COMFORT':
if(!this._syncingUiAccessibility){this.setAccessibilityAndInputOptions(payload||{},{fromUI:
action==='ACCESSIBILITY_CHANGED'||
action==='ACCESSIBILITY_OPTIONS_CHANGED'||
action==='SET_ACCESSIBILITY_OPTIONS',});
}
break;
case 'SET_REDUCED_MOTION':
case 'SET_REDUCED_MOTION_SCALE':
this.setAccessibilityAndInputOptions({reducedMotionScale:payload?.reducedMotionScale??payload?.scale??payload?.value,});
break;
case 'SET_COLORBLIND_MODE':
this.setAccessibilityAndInputOptions({colorblindMode:payload?.colorblindMode??payload?.mode??payload?.value,});
break;
case 'SET_SUBTITLE_SIZE':
this.setAccessibilityAndInputOptions({subtitleSize:payload?.subtitleSize??payload?.size??payload?.value,});
break;
case 'SET_SWIPE_SENSITIVITY':
this.setAccessibilityAndInputOptions({swipeSensitivity:payload?.swipeSensitivity??payload?.multiplier??payload?.value,});
break;
case 'SET_GAMEPAD_DEADZONE':
case 'SET_STICK_DEADZONE':
this.setAccessibilityAndInputOptions({stickDeadzone:payload?.stickDeadzone??payload?.deadzone??payload?.value,flickThreshold:payload?.flickThreshold,rumbleEnabled:payload?.rumbleEnabled,});
break;
case 'SET_GAMEPAD_FLICK_THRESHOLD':
this.setAccessibilityAndInputOptions({flickThreshold:payload?.flickThreshold??payload?.value,});
break;
case 'SET_RUMBLE_ENABLED':
case 'SET_HAPTIC_RUMBLE':
this.setAccessibilityAndInputOptions({rumbleEnabled:payload?.rumbleEnabled??payload?.enabled??payload?.value,});
break;
case 'SWITCH_SAVE_SLOT':{const newIdx=Math.max(0,Math.min(4,(payload.slot||1)-1));
this.activeSlotIndex=newIdx;
this.settings=this.saveSystem.saveGlobalSettings({activeSlotIndex:newIdx});
this.slot=this.saveSystem.getOrCreateSlot(newIdx);
syncSaveSlotState(this.slot);
this._loadCareerStatsForSlot(newIdx,this.slot);
await this.enterTitleScreen({skipSplash:true});
break;
}
case 'RESTART_EBB_ONE':
restartEbbOne(this.slot,this._getWorldEnchantmentTiers());
syncSaveSlotState(this.slot);
this._persist();
await this.enterNode('NODE_01');
break;
case 'REPLAY_TUTORIAL':
await this.enterNode('NODE_00',{autoEngage:true});
break;
case 'OPEN_CREDITS':
this.phase='MODAL';
this.ui.showScreen(UI_SCREENS.CREDITS,{endingId:'CREDITS_VIEW'});
break;
case 'SURVIVOR_OPEN_STORE':
await this.openCharacterStore({returnScreen:UI_SCREENS.ARENA_PVP});
break;
case 'SURVIVOR_NEXT_WAVE':
await this._launchNextSurvivorWave();
break;
case 'ARENA_SELECT_FOE':{if(this.mpMatch){const selRes=this.mpMatch.selectPlayableFoe(payload.foeId);
if(selRes.unlocked&&selRes.foeSpec){this.mpUnlockedTiers.add(selRes.foeSpec.tier);
const legacySpec=ARENA_PLAYABLE_FOES.find((t)=>t.foeId===payload.foeId);
if(legacySpec){this.mpUnlockedTiers.add(legacySpec.tier);
}
}
this._syncMultiplayerLobbyHUD();
}
break;
}
case 'ARENA_SWITCH_ROLE':{if(this.mpMatch){this.mpMatch.playerRole=String(payload.role||'FOE').toLowerCase();
this._syncMultiplayerLobbyHUD();
}
break;
}
case 'ARENA_START_ROUND':
await this._launchMultiplayerRound();
break;
case 'FOE_SET_SPEED_POWER':
this.arenaFoeCtrl?.setSlider(payload.value);
break;
case 'FOE_SPECIAL':
case 'FOE_ACTIVATE_SPECIAL':
case 'FOE_TRIGGER_FURY_COMBO':{this.triggerPlayableFoeFurySpecial({source:action});
break;
}
case 'FOE_TAP_FURY_SKULL':{if(this.arenaFoeCtrl&&this.combatFSM){const sk=this.arenaFoeCtrl.activeSkulls.find((s)=>s.id===payload.skullId);
if(sk){const pop=this.arenaFoeCtrl.tapSkull(sk.x,sk.yUp);
this.combatInput.superReady=(this.arenaFoeCtrl.furyTier??0)>=1;
if(pop.popped&&this.combatFSM.state===DUEL_STATES.BREAK_STUN_WINDOW){this.combatFSM.stateTimerSec=Math.max(0.1,this.combatFSM.stateTimerSec-pop.stunReductionSec);
}
}
}
break;
}
default:
break;
}
});
}
_bindViewportAnd3DPicking(canvas){const doc=canvas.ownerDocument||globalThis.document;
const win=doc?.defaultView||globalThis.window;
const rawUnbindCanvasInput=this.combatInput.attachDOMListeners(canvas,win);
const onLiveKeyDown=(e)=>{if(e?.target&&(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'))return;
this.audio?.unlockAudio?.();
this._setLiveInputMode('KEYBOARD');
};
const onCapturePointerOrTouch=(e)=>{this.audio?.unlockAudio?.();
if(e?.pointerType==='touch'||e?.type==='touchstart'){this._setLiveInputMode('TOUCH');
}
};
if(win&&typeof win.addEventListener==='function'){win.addEventListener('keydown',onLiveKeyDown);
win.addEventListener('pointerdown',onCapturePointerOrTouch,{capture:true,passive:true});
win.addEventListener('touchstart',onCapturePointerOrTouch,{capture:true,passive:true});
}
this._unbindCanvasInput=()=>{rawUnbindCanvasInput?.();
if(win&&typeof win.removeEventListener==='function'){win.removeEventListener('keydown',onLiveKeyDown);
win.removeEventListener('pointerdown',onCapturePointerOrTouch,{capture:true});
win.removeEventListener('touchstart',onCapturePointerOrTouch,{capture:true});
}
};
this.combatInput.onIntent=(intent)=>{if(!intent)return;
if(intent.fromKeyboard||intent.fromKey||intent.fromRightMouse){this._setLiveInputMode('KEYBOARD');
}
if(intent.type==='PAUSE_TAP'){if(this.uiRoot?.querySelector?.('[data-achievements-modal]')){this._closeAchievementsModal();
return;
}
if(this.phase==='STORE'){this.ui?.emit?.('CLOSE_CHARACTER_HUB',{});
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM){if(this.combatFSM.state===DUEL_STATES.MAGIC_RUNE_CANVAS&&!this.combatPaused){this.combatFSM._resolveMagicCanvasResult({outcome:'FIZZLE'});
this._syncCombatHUD();
return;
}
this.combatPaused=!this.combatPaused;
this.audio?.playSFX?.(this.combatPaused?'ui_modal_open':'ui_modal_close');
if(this.ui?.combatHUD){this.ui.combatHUD.pauseModalOpen=this.combatPaused;
this.ui.combatHUD._syncDOM?.();
}
}
return;
}
if(intent.type==='SUPER_TAP'&&
intent.fallbackMagicTap&&
this.phase==='COMBAT'&&
this.combatFSM&&
this.combatFSM.superMeter<100&&
this.combatFSM.magicController?.isReady?.()
){intent.type='MAGIC_TAP';
}
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'&&this.arenaFoeCtrl){if(intent.type==='SUPER_TAP'||
(intent.type==='BLOCK_START'&&this.combatInput.heldKeys?.has?.('Space'))
){this.triggerPlayableFoeFurySpecial({source:'SPACE_KEY'});
return;
}
if(intent.type==='SLASH_SWIPE'){this.commandPlayableFoeSlash(intent.dir);
return;
}
if(intent.type==='BLOCK_START'){this.commandPlayableFoeDefense('GUARD','CENTER');
return;
}
if(intent.type==='DODGE_START'){this.commandPlayableFoeDefense('EVADE',intent.side||'BACK');
return;
}
if(intent.type==='BLOCK_END'||intent.type==='DODGE_END'){return;
}
}
};
const onWheel=(e)=>{if(this.phase==='EXPLORATION'){if(e.cancelable)e.preventDefault();
this.panExplorationCamera((e.deltaX||0)*0.14,-(e.deltaY||0)*0.10);
}else if(this.phase==='STORE'){if(e.target?.closest?.('.eb-inv-carousel, .eb-modal-card'))return;
const dx=Math.abs(e.deltaX||0)>Math.abs(e.deltaY||0)?e.deltaX:e.deltaY;
if(Math.abs(dx)>0.2){if(e.cancelable)e.preventDefault();
this.storePortraitYawDeg+=dx*0.25;
this.renderer.camera.turntableYawDeg+=dx*0.25;
if(this.sceneActors.hero){const pos=this.sceneActors.hero.position;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],(this.storePortraitYawDeg*Math.PI)/ 180
);
this.sceneActors.hero.setTransform(pos,rot,1.0);
}
}
}
};
canvas.addEventListener('wheel',onWheel,{passive:false});
if(this.uiRoot&&typeof this.uiRoot.addEventListener==='function'){this.uiRoot.addEventListener('wheel',onWheel,{passive:false});
}
let storeDragX=null;
let canvasDownPt=null;
canvas.addEventListener('pointerdown',(e)=>{this.audio.unlockAudio();
if(e?.pointerType==='touch'){this._setLiveInputMode('TOUCH');
}else if(e?.pointerType==='mouse'){this._setLiveInputMode('KEYBOARD');
}
if(this.phase==='EXPLORATION'){canvasDownPt={x:e.clientX,y:e.clientY};
}else if(this.phase==='STORE'){storeDragX=e.clientX;
}
});
canvas.addEventListener('pointermove',(e)=>{if(this.phase==='STORE'&&storeDragX!==null){const dx=e.clientX-storeDragX;
storeDragX=e.clientX;
this.storePortraitYawDeg+=dx*0.65;
this.renderer.camera.turntableYawDeg+=dx*0.65;
if(this.sceneActors.hero){const pos=this.sceneActors.hero.position;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],(this.storePortraitYawDeg*Math.PI)/ 180);
this.sceneActors.hero.setTransform(pos,rot,1.0);
}
}
});
const endStoreDrag=(e)=>{storeDragX=null;
if(canvasDownPt&&this.phase==='EXPLORATION'&&e?.type==='pointerup'){const dist=Math.hypot((e.clientX??canvasDownPt.x)-canvasDownPt.x,(e.clientY??canvasDownPt.y)-canvasDownPt.y);
canvasDownPt=null;
if(dist<9){if(e)e._ebCanvasPropTapHandled=true;
const rect=canvas.getBoundingClientRect();
this.tryPickWorldProp3D(e.clientX-rect.left,e.clientY-rect.top,rect.width,rect.height,{poiGuided:true,});
}
}else{canvasDownPt=null;
}
};
canvas.addEventListener('pointerup',endStoreDrag);
canvas.addEventListener('pointercancel',endStoreDrag);
canvas.addEventListener('dblclick',(e)=>{if(this.phase!=='STORE')return;
if(e?._ebStoreZoomHandled)return;
if(e)e._ebStoreZoomHandled=true;
this.toggleStoreZoomMode({source:'CANVAS_DBLCLICK',playSfx:true,syncUI:true});
});
if(this.uiRoot&&typeof this.uiRoot.addEventListener==='function'){let downPt=null;
this.uiRoot.addEventListener('pointerdown',(e)=>{this.audio.unlockAudio();
if(this.phase==='ARENA_PVP'&&e.target?.closest?.('[data-foe-special]')){this.triggerPlayableFoeFurySpecial({source:'DOM_SPECIAL_BTN'});
return;
}
if(this.phase==='EXPLORATION'){downPt={x:e.clientX,y:e.clientY,target:e.target};
}else{downPt=null;
}
});
this.uiRoot.addEventListener('pointerup',(e)=>{if(!downPt||this.phase!=='EXPLORATION')return;
const dist=Math.hypot(e.clientX-downPt.x,e.clientY-downPt.y);
const tag=String(downPt.target?.tagName||'').toUpperCase();
const isButtonOrBadge=
tag==='BUTTON'||Boolean(downPt.target?.closest?.('button, .eb-world-node'));
downPt=null;
if(!e?._ebCanvasPropTapHandled&&dist<9&&!isButtonOrBadge){const rect=canvas.getBoundingClientRect();
this.tryPickWorldProp3D(e.clientX-rect.left,e.clientY-rect.top,rect.width,rect.height,{poiGuided:true,});
}
});
this.uiRoot.addEventListener('click',(e)=>{if(this.phase==='STORE'&&e.target?.closest?.('[data-store-zoom-toggle]')){if(this._storeZoomHandledByUiActionStamp||e?._ebStoreZoomHandled){this._storeZoomHandledByUiActionStamp=false;
return;
}
if(e)e._ebStoreZoomHandled=true;
this.toggleStoreZoomMode({source:'DOM_ZOOM_TOGGLE',playSfx:true,syncUI:true});
return;
}
if(this.phase==='ARENA_PVP'&&e.target?.closest?.('[data-foe-special]')){this.triggerPlayableFoeFurySpecial({source:'DOM_SPECIAL_CLICK'});
return;
}
if(this.phase!=='COMBAT'||!this.combatFSM)return;
const magicTarget=e.target?.closest?.('[data-magic-btn], .eb-radial-magic');
if(magicTarget&&this.combatFSM.magicController.isReady()){this.audio.playSFX('magic_canvas_hum');
this.combatFSM.handleIntent({type:'MAGIC_TAP'});
this._syncCombatHUD();
return;
}
const superTarget=e.target?.closest?.('[data-super-btn], .eb-radial-super');
if(superTarget&&this.combatFSM.superMeter>=100){this.audio.playSFX('super_burst');
this.combatFSM.handleIntent({type:'SUPER_TAP'});
this._syncCombatHUD();
}
});
this.uiRoot.addEventListener('dblclick',(e)=>{if(this.phase!=='STORE')return;
if(e.target?.closest?.('.eb-inv-left-rail, .eb-store-detail-card, .eb-modal-card, .eb-modal-backdrop, button, input, select, a, [data-store-zoom-toggle]'
)
){return;
}
if(e?._ebStoreZoomHandled)return;
if(e)e._ebStoreZoomHandled=true;
this.toggleStoreZoomMode({source:'STAGE_DBLCLICK',playSfx:true,syncUI:true});
});
}
if(!this._unbindOrientationListeners){this._bindOrientationListeners();
}
}
advanceTime(durationSec,stepDt=FIXED_DT){let remaining=Math.max(0,Number(durationSec)||0);
const chunk=Math.min(0.05,Math.max(0.001,stepDt));
let lastCam=null;
while(remaining>1e-6){const dt=Math.min(chunk,remaining);
lastCam=this.stepFrame(dt);
remaining-=dt;
}
return lastCam;
}
_setLiveInputMode(mode){const norm=
mode==='GAMEPAD'
?'GAMEPAD'
:mode==='KEYBOARD'
?'KEYBOARD'
:'TOUCH';
if(this.activeInputMode===norm&&this.ui?.getInputMode?.()===norm){return norm;
}
this.activeInputMode=norm;
this.ui?.setInputMode?.(norm);
return norm;
}
_isVisibleGamepadDOM(el){if(!el||el.disabled)return false;
let cur=el;
while(cur&&cur!==this.uiRoot){if(cur.classList?.contains?.('is-hidden')||cur.style?.display==='none'){return false;
}
cur=cur.parentElement||cur.parentNode||null;
}
return true;
}
_queryVisibleGamepadAll(selector){if(!this.uiRoot||typeof this.uiRoot.querySelectorAll!=='function')return[];
return[...this.uiRoot.querySelectorAll(selector)].filter((el)=>this._isVisibleGamepadDOM(el));
}
_queryVisibleGamepad(selector){return this._queryVisibleGamepadAll(selector)[0]||null;
}
_findVisibleGamepadButtonByText(substr){const needle=String(substr||'').toUpperCase();
for(const btn of this._queryVisibleGamepadAll('button, .eb-tap-start-prompt, .eb-world-node')){const txt=String(btn.textContent||btn.innerHTML||'').replace(/<[^>]+>/g,' ').toUpperCase();
if(txt.includes(needle))return btn;
}
return null;
}
_activateGamepadDOMTarget(el){if(!el||el.disabled)return false;
const win=el.ownerDocument?.defaultView||globalThis.window;
const PtrCtor=win?.PointerEvent||win?.Event||globalThis.PointerEvent||globalThis.Event;
if(typeof PtrCtor==='function'&&typeof el.dispatchEvent==='function'){try{el.dispatchEvent(new PtrCtor('pointerdown',{bubbles:true,cancelable:true}));
el.dispatchEvent(new PtrCtor('pointerup',{bubbles:true,cancelable:true}));
}catch{}
}
if(typeof el.click==='function'){el.click();
}else if(typeof PtrCtor==='function'&&typeof el.dispatchEvent==='function'){el.dispatchEvent(new PtrCtor('click',{bubbles:true,cancelable:true}));
}
return true;
}
_cycleStoreTabByDelta(delta=1){const orderedLabels=['Blades','Shields','Helms','Armor','Rings'];
const orderedSlots=['weapon','shield','helmet','armor','ring'];
const curCat=this.ui?.characterStoreUI?.activeCategory||'weapon';
const curIdx=Math.max(0,orderedSlots.indexOf(curCat));
const nextIdx=(curIdx+delta+orderedSlots.length)%orderedSlots.length;
const btn=this._findVisibleGamepadButtonByText(orderedLabels[nextIdx]);
if(btn){this._activateGamepadDOMTarget(btn);
return orderedSlots[nextIdx];
}
if(this.ui?.characterStoreUI){this.ui.characterStoreUI.show({category:orderedSlots[nextIdx],viewMode:'STORE'});
return orderedSlots[nextIdx];
}
return null;
}
_pollGamepadExtras(dt){const pad=this.gamepad?.getActiveGamepad?.();
if(!pad){this._gamepadExtraPrevBtns.clear();
return;
}
const axes=pad.axes||[];
const buttons=pad.buttons||[];
const readPressed=(idx)=>{const b=buttons[idx];
if(!b)return false;
if(typeof b==='boolean')return b;
if(typeof b==='number')return b>=0.50;
return Boolean(b.pressed)||(typeof b.value==='number'&&b.value>=0.50);
};
const consumeEdge=(idx)=>{const now=readPressed(idx);
const prev=Boolean(this._gamepadExtraPrevBtns.get(idx));
this._gamepadExtraPrevBtns.set(idx,now);
return now&&!prev;
};
const rsX=Number.isFinite(axes[2])?axes[2]:0;
const rsY=Number.isFinite(axes[3])?axes[3]:0;
if(this.phase==='EXPLORATION'&&(Math.abs(rsX)>=0.22||Math.abs(rsY)>=0.22)){this._setLiveInputMode('GAMEPAD');
this.panExplorationCamera(rsX*140*dt,-rsY*75*dt);
}else if(this.phase==='STORE'&&Math.abs(rsX)>=0.22){this._setLiveInputMode('GAMEPAD');
const deltaDeg=rsX*165*dt;
this.storePortraitYawDeg+=deltaDeg;
this.renderer.camera.turntableYawDeg+=deltaDeg;
if(this.sceneActors.hero){const pos=this.sceneActors.hero.position;
const rot=Quat.setAxisAngle(Quat.create(),[0,1,0],(this.storePortraitYawDeg*Math.PI)/ 180
);
this.sceneActors.hero.setTransform(pos,rot,1.0);
}
}
const bEdge=consumeEdge(GAMEPAD_BUTTONS.B_CIRCLE);
const backEdge=consumeEdge(GAMEPAD_BUTTONS.BACK_SELECT);
const upEdge=consumeEdge(GAMEPAD_BUTTONS.DPAD_UP);
const downEdge=consumeEdge(GAMEPAD_BUTTONS.DPAD_DOWN);
const leftEdge=consumeEdge(GAMEPAD_BUTTONS.DPAD_LEFT);
const rightEdge=consumeEdge(GAMEPAD_BUTTONS.DPAD_RIGHT);
if(bEdge){this._setLiveInputMode('GAMEPAD');
const achModal=this.uiRoot?.querySelector?.('[data-achievements-modal]');
if(achModal){const closeBtn=achModal.querySelector('[data-ach-close]');
if(closeBtn)closeBtn.click();
else this._closeAchievementsModal();
return;
}
if(this.combatPaused){const exitBtn=this._queryVisibleGamepad('[data-title]');
if(exitBtn)exitBtn.click();
else this.ui?.emit?.('RETURN_TO_TITLE',{});
return;
}
if(this.phase==='STORE'){const closeOpt=this._queryVisibleGamepad('[data-close-opt]');
if(closeOpt)closeOpt.click();
else{const retBtn=this._findVisibleGamepadButtonByText('< RETURN');
if(retBtn)retBtn.click();
else this.ui?.emit?.('CLOSE_CHARACTER_HUB',{});
}
return;
}
if(this.ui?.activeScreen===UI_SCREENS.LENS_CHOICE){this.ui.emit('LENS_CHOICE_TEND',{});
return;
}
}
if(backEdge){this._setLiveInputMode('GAMEPAD');
if(this.phase==='TITLE'){if(this.uiRoot?.querySelector?.('[data-achievements-modal]')){this._closeAchievementsModal();
}else{this.openAchievementsModal();
}
return;
}
if(this.phase==='EXPLORATION'){const inspBtn=this._queryVisibleGamepad('.eb-inspect-btn');
if(inspBtn)inspBtn.click();
return;
}
if(this.combatPaused){const exitBtn=this._queryVisibleGamepad('[data-title]');
if(exitBtn)exitBtn.click();
else this.ui?.emit?.('RETURN_TO_TITLE',{});
return;
}
}
const inUnpausedKnightDuel=
(this.phase==='COMBAT'||(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole!=='foe'))&&
this.combatFSM&&
!this.combatPaused;
if(inUnpausedKnightDuel)return;
if(upEdge||downEdge||leftEdge||rightEdge){this._setLiveInputMode('GAMEPAD');
const delta=upEdge||leftEdge?-1:1;
if(this.phase==='TITLE'&&!this.uiRoot?.querySelector?.('[data-achievements-modal]')){const menuBtns=['SOLO CAMPAIGN','SURVIVOR ARENA','MULTIPLAYER 1V1','ACHIEVEMENTS']
.map((lbl)=>this._findVisibleGamepadButtonByText(lbl))
.filter(Boolean);
if(menuBtns.length>0){this._gamepadTitleMenuIndex=
(this._gamepadTitleMenuIndex+delta+menuBtns.length)%menuBtns.length;
}
}else if(this.phase==='EXPLORATION'&&(leftEdge||rightEdge)){const pathBadges=this._queryVisibleGamepadAll('.eb-world-node').filter((n)=>
Boolean(n.querySelector?.('.eb-blue-path-ring'))
);
if(pathBadges.length>0){this._gamepadExplorePathIndex=
(this._gamepadExplorePathIndex+delta+pathBadges.length)%pathBadges.length;
}
}else if(this.phase==='STORE'&&(leftEdge||rightEdge)){const cards=this._queryVisibleGamepadAll('.eb-carousel-card');
if(cards.length>0){const selId=this.ui?.characterStoreUI?.selectedItemId||null;
let curIdx=cards.findIndex((c)=>
(selId&&(c.dataset?.itemId===selId||c.getAttribute?.('data-item-id')===selId))||
c.classList?.contains?.('is-selected')
);
if(curIdx<0)curIdx=0;
const nextIdx=(curIdx+delta+cards.length)%cards.length;
cards[nextIdx]?.click?.();
}
}else if(this.phase==='ARENA_PVP'){const subMode=this.ui?.arenaHUD?.state?.subMode;
if(subMode==='MP_LOBBY'&&(leftEdge||rightEdge)){const picks=this._queryVisibleGamepadAll('[data-pick-foe]');
if(picks.length>0){const curFoeId=this.mpMatch?.getActivePlayableFoeSpec?.()?.foeId;
let idx=picks.findIndex((b)=>(b.dataset?.pickFoe||b.getAttribute?.('data-pick-foe'))===curFoeId
);
if(idx<0)idx=0;
const nextPick=picks[(idx+delta+picks.length)%picks.length];
nextPick?.click?.();
}
}else if(this.mpMatch?.playerRole==='foe'&&(upEdge||downEdge)){const slider=this._queryVisibleGamepad('[data-foe-slider]');
const curVal=Number(this.arenaFoeCtrl?.speedPowerSlider??0.5);
const nextVal=Math.max(0,Math.min(1,+(curVal+(upEdge?0.30:-0.30)).toFixed(2)));
if(slider){slider.value=String(nextVal);
const EventCtor=slider.ownerDocument?.defaultView?.Event||globalThis.Event;
if(typeof EventCtor==='function'){slider.dispatchEvent?.(new EventCtor('input',{bubbles:true}));
slider.dispatchEvent?.(new EventCtor('change',{bubbles:true}));
}else{this.arenaFoeCtrl?.setSlider?.(nextVal);
}
}else{this.arenaFoeCtrl?.setSlider?.(nextVal);
}
}
}
}
}
_handleGamepadAction(act){if(!act)return;
this.audio?.unlockAudio?.();
this._setLiveInputMode('GAMEPAD');
const activeScreen=this.ui?.activeScreen||null;
switch(act.type){case 'SLASH_SWIPE':{if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'&&this.arenaFoeCtrl){this.commandPlayableFoeSlash(act.dir);
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){this.combatFSM.handleIntent(act);
}
break;
}
case 'BLOCK_START':{if(this.phase==='STORE'&&act.source==='GAMEPAD_LB'){this._cycleStoreTabByDelta(-1);
return;
}
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'&&this.arenaFoeCtrl){this.commandPlayableFoeDefense('GUARD','CENTER');
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){this.combatFSM.handleIntent(act);
}
break;
}
case 'BLOCK_END':
case 'DODGE_START':
case 'DODGE_END':{if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'&&this.arenaFoeCtrl){if(act.type==='DODGE_START'){this.commandPlayableFoeDefense('EVADE',act.side||'BACK');
}
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){this.combatFSM.handleIntent(act);
}
break;
}
case 'PRIMARY_CONFIRM':{const achModal=this.uiRoot?.querySelector?.('[data-achievements-modal]');
if(achModal){const closeBtn=achModal.querySelector('[data-ach-close]');
if(closeBtn)closeBtn.click();
else this._closeAchievementsModal();
return;
}
if(this.combatPaused){const resumeBtn=this._queryVisibleGamepad('[data-resume]');
if(resumeBtn)resumeBtn.click();
else{this.combatPaused=false;
if(this.ui?.combatHUD){this.ui.combatHUD.pauseModalOpen=false;
this.ui.combatHUD._syncDOM?.();
}
}
return;
}
if(activeScreen===UI_SCREENS.CUTSCENE||this.phase==='CUTSCENE'){const skipBtn=this._queryVisibleGamepad('.eb-cutscene-ff-btn');
if(skipBtn)this._activateGamepadDOMTarget(skipBtn);
else this.ui?.emit?.('CUTSCENE_COMPLETE',{});
return;
}
if(activeScreen===UI_SCREENS.LENS_CHOICE||
(this.phase==='COMBAT'&&this.combatFSM?.state===DUEL_STATES.KEEPER_LENS_CHOICE)
){const swordBtn=this._findVisibleGamepadButtonByText('BREAK THE LENS');
if(swordBtn)this._activateGamepadDOMTarget(swordBtn);
else this.ui?.emit?.('LENS_CHOICE_BREAK',{});
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){const skullEl=this._queryVisibleGamepad('.eb-fury-skull-pop');
if(skullEl){skullEl.click();
return;
}
}
if(this.combatFSM.state===DUEL_STATES.SWORD_CLASH_QTE){this.combatFSM.handleIntent({type:'CLASH_TAP'});
this._syncCombatHUD();
return;
}
if(this.combatFSM.state===DUEL_STATES.STAB_OPPORTUNITY){this.combatFSM.handleIntent({type:'STAB_KEY_TAP'});
this._syncCombatHUD();
return;
}
}
if(activeScreen===UI_SCREENS.CUTSCENE||this.phase==='CUTSCENE'){const skipBtn=this._queryVisibleGamepad('.eb-cutscene-ff-btn');
if(skipBtn)skipBtn.click();
else this.ui?.emit?.('CUTSCENE_COMPLETE',{});
}else if(activeScreen===UI_SCREENS.EBB_CARD){const beginBtn=this._queryVisibleGamepad('[data-begin-bl]');
if(beginBtn)beginBtn.click();
else this.ui?.emit?.('EBB_CARD_COMPLETE',{});
}else if(activeScreen===UI_SCREENS.VICTORY){const contBtn=this._queryVisibleGamepad('[data-continue]');
if(contBtn)contBtn.click();
else this.ui?.emit?.('VICTORY_CONTINUE',{});
}else if(activeScreen===UI_SCREENS.DEFEAT){const retryBtn=
this._findVisibleGamepadButtonByText('RESTART BATTLE')||
this._findVisibleGamepadButtonByText('SAVE & NEXT EBB');
if(retryBtn)retryBtn.click();
else this.ui?.emit?.('DEFEAT_RESTART_BATTLE',{});
}else if(activeScreen===UI_SCREENS.CREDITS){const credBtn=
this._findVisibleGamepadButtonByText('CONTINUE')||
this._findVisibleGamepadButtonByText('PROCEED');
if(credBtn)credBtn.click();
else this.ui?.emit?.('CREDITS_COMPLETE',{endingId:'ENDING_BREAK'});
}else if(activeScreen===UI_SCREENS.HOLOGRAM_CONSOLE){const holoNode=this._queryVisibleGamepad('.eb-world-node');
if(holoNode)holoNode.click();
else this.ui?.emit?.('HOLOGRAM_PROCEED_NEXT_EBB',{endingId:'ENDING_BREAK'});
}else if(activeScreen===UI_SCREENS.ARENA_PVP){const subMode=this.ui?.arenaHUD?.state?.subMode;
if(subMode==='SURVIVOR_BANNER'){const nextWaveBtn=this._queryVisibleGamepad('[data-surv-next]');
if(nextWaveBtn)nextWaveBtn.click();
else this.ui?.emit?.('SURVIVOR_NEXT_WAVE',{});
}else if(subMode==='MP_LOBBY'){const startBtn=this._queryVisibleGamepad('[data-start-round]');
if(startBtn)startBtn.click();
else this.ui?.emit?.('ARENA_START_ROUND',{});
}
}else if(this.phase==='STORE'){if(this.ui?.characterStoreUI?.viewMode==='STATS'){const plusBtn=this._queryVisibleGamepadAll('button').find((b)=>String(b.textContent||'').trim()==='+'
);
if(plusBtn)plusBtn.click();
}else{const orb=this._queryVisibleGamepad('.eb-action-orb-lg');
if(orb&&String(orb.textContent||'').trim()!=='✓'){orb.click();
}
}
}else if(this.phase==='TITLE'){const splash=this._queryVisibleGamepad('.eb-splash-overlay');
if(splash){this._activateGamepadDOMTarget(splash);
return;
}
const tapStart=this._queryVisibleGamepad('.eb-tap-start-prompt');
if(tapStart){this._activateGamepadDOMTarget(tapStart);
return;
}
const menuBtns=['SOLO CAMPAIGN','SURVIVOR ARENA','MULTIPLAYER 1V1','ACHIEVEMENTS']
.map((lbl)=>
lbl==='SOLO CAMPAIGN'
?this._findVisibleGamepadButtonByText('SOLO CAMPAIGN')||
this._findVisibleGamepadButtonByText('CONTINUE EBB')
:this._findVisibleGamepadButtonByText(lbl)
)
.filter(Boolean);
const pick=menuBtns[this._gamepadTitleMenuIndex%Math.max(1,menuBtns.length)]||menuBtns[0];
if(pick)this._activateGamepadDOMTarget(pick);
else this.ui?.emit?.('START_CAMPAIGN',{});
}else if(this.phase==='EXPLORATION'){this.renderer?.updateLootGlintHalos?.(0.016);
if(this._activeGuidedWalk){if(this._activeGuidedWalk.elapsedSec>=0.25){this.completeGuidedPoiWalk();
}
return;
}
const engageOrb=this._queryVisibleGamepad('.eb-engage-reticle');
if(engageOrb){this._activateGamepadDOMTarget(engageOrb.parentElement||engageOrb.parentNode||engageOrb);
}else if(this.currentEncounterSpec){this.ui?.emit?.('ENGAGE_FOE',{foeId:this.currentEncounterSpec.foeId,poiGuided:true,});
}else{const pathBadges=this._queryVisibleGamepadAll('.eb-world-node').filter((n)=>
Boolean(n.querySelector?.('.eb-blue-path-ring'))
);
if(pathBadges.length>0){const targetBadge=pathBadges[this._gamepadExplorePathIndex%pathBadges.length];
this._activateGamepadDOMTarget(targetBadge);
}else{const links=getAvailableOutgoingLinks(this.slot.currentNodeId,{tideDoorOpen:Boolean(this.slot.tideDoorOpen),ownsRelic:Boolean(this.slot.itemProgress?.wpn_43?.owned),});
if(links[0]?.targetNodeId){this.ui?.emit?.('SELECT_PATH_NODE',{targetNodeId:links[0].targetNodeId,poiGuided:true,});
}
}
}
}
break;
}
case 'ACTIVATE_SUPER':{if(this.phase==='STORE'){if(act.source==='GAMEPAD_RB'){this._cycleStoreTabByDelta(1);
}else{const potBtn=
this._findVisibleGamepadButtonByText('POTION X')||
this._findVisibleGamepadButtonByText('USE POTION');
if(potBtn)potBtn.click();
}
return;
}
if(this.phase==='EXPLORATION'){const inspBtn=this._queryVisibleGamepad('.eb-inspect-btn');
if(inspBtn)inspBtn.click();
return;
}
if(this.phase==='TITLE'){const achBtn=this._findVisibleGamepadButtonByText('ACHIEVEMENTS');
if(achBtn)achBtn.click();
else this.openAchievementsModal();
return;
}
if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.triggerPlayableFoeFurySpecial({source:act.source||'GAMEPAD_SUPER'});
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){if(this.combatFSM.activateSuper()){this._syncCombatHUD();
}
}
break;
}
case 'CAST_PRIMARY_MAGIC':{if(this.phase==='EXPLORATION'){if(this._activeGuidedWalk){if(this._activeGuidedWalk.elapsedSec>=0.25){this.completeGuidedPoiWalk();
}
return;
}
const lootBadge=this._queryVisibleGamepad('.eb-loot-target:not(.is-locked-chest)');
if(lootBadge){this._activateGamepadDOMTarget(lootBadge.parentElement||lootBadge.parentNode||lootBadge);
return;
}
const curNode=CASTLE_NODES[this.slot.currentNodeId]||null;
const isEncounterAlive=Boolean(this.currentEncounterSpec);
const props=this.sceneActors.worldProps||[];
for(const p of props){if(p.kind==='chest'&&curNode?.chest?.type==='guarded_ornate'&&isEncounterAlive){continue;
}
this._triggerGuidedLootWalkOrCollect(p.id,p.kind);
return;
}
return;
}
if(this.phase==='STORE'){const toggleViewBtn=
this.ui?.characterStoreUI?.viewMode==='STATS'
?this._findVisibleGamepadButtonByText('STORE')||
this._findVisibleGamepadButtonByText('INVENTORY')||
this._findVisibleGamepadButtonByText('Blades')
:this._findVisibleGamepadButtonByText('STATS')||
this._findVisibleGamepadButtonByText('CHARACTER');
if(toggleViewBtn)toggleViewBtn.click();
return;
}
if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){if(this.combatFSM.castPrimaryMagicSpell(0)){this._syncCombatHUD();
}
}
break;
}
case 'TOGGLE_PAUSE_OR_STORE':{if(this.phase==='STORE'){if(this.ui){this.ui.emit('CLOSE_CHARACTER_HUB',{});
}else{this.enterNode(this.slot.currentNodeId||'NODE_01',{skipWalk:true});
}
}else if(this.phase==='EXPLORATION'){this.openCharacterStore({returnScreen:UI_SCREENS.EXPLORATION});
}else if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM){this.combatPaused=!this.combatPaused;
this.audio?.playSFX?.(this.combatPaused?'ui_modal_open':'ui_modal_close');
if(this.ui?.combatHUD){this.ui.combatHUD.pauseModalOpen=this.combatPaused;
this.ui.combatHUD._syncDOM?.();
}
}
break;
}
default:
break;
}
}
stepFrame(rawDt=FIXED_DT){const dt=Math.min(0.05,Math.max(0.0,rawDt));
if((this._portraitGuardActive&&typeof globalThis.window!=='undefined')||
this.renderer?._isContextLost||
this.renderer?.gl?.isContextLost?.()||
this._contextRestoreInFlight
){this._lastFrameMs=null;
return this.renderer?.camera?.update?.(0)||null;
}
this.gamepad?.poll(dt);
this._pollGamepadExtras(dt);
if(this._pendingGearTransfer){this._pendingGearTransfer.remainSec-=dt;
if(this._pendingGearTransfer.remainSec<=0){this._flushPendingGearTransfer({immediate:false});
}
}
if(this._pendingDeathShockwaves.length>0){if(this.phase==='CUTSCENE'||this.phase==='TITLE'){this._pendingDeathShockwaves.length=0;
}else{for(let i=0;i<this._pendingDeathShockwaves.length;i+=1){const beat=this._pendingDeathShockwaves[i];
if(beat.arenaRef&&this.sceneActors.arena!==beat.arenaRef){beat._done=true;
continue;
}
beat.remainSec-=dt;
if(beat.remainSec<=1e-6&&!beat._done){beat._done=true;
const livePos=this.sceneActors.foe?.position||beat.anchorPos||[0,0,-1.375];
const groundPos=[livePos[0],(livePos[1]??0)+0.03,livePos[2]];
this._groundShockwavesTriggered+=1;
this.renderer?.vfx?.spawnGroundShockwave?.(groundPos,{radius:beat.radiusM,color:beat.color||[1.0,0.58,0.28],count:beat.punchStrength>=0.95?52:32,duration:beat.punchStrength>=0.95?0.50:0.40,});
if(beat.kind==='MECH_REACTOR_CRASH'){this.renderer?.vfx?.spawnParrySparks?.([livePos[0],(livePos[1]??0)+0.85,livePos[2]],[0,0.85,0.5],44
);
this.renderer?.triggerContactFlash?.(groundPos);
this.audio?.playSFX?.('shield_shatter',{pitchScale:0.74});
}else if(beat.kind==='GIANT_FINAL_CRASH'){this.renderer?.triggerContactFlash?.(groundPos);
this.audio?.playSFX?.('foe_hit_colossus',{pitchScale:0.88});
}else{this.audio?.playSFX?.('shield_block_thud',{pitchScale:0.76});
}
this.renderer?.camera?.triggerImpactPunch?.({kind:beat.kind,dirX:0,slashVector:[0,-1],strength:beat.punchStrength,intensity:beat.punchStrength,});
this._deathShockwavesFired.push({kind:beat.kind,rigClass:beat.rigClass,foeId:beat.foeId,delaySec:beat.delaySec,radiusM:beat.radiusM,punchStrength:beat.punchStrength,groundPos,elapsedTime:this.renderer?.elapsedTime??0,});
}
}
this._pendingDeathShockwaves=this._pendingDeathShockwaves.filter((b)=>!b._done);
}
}
if(this._pendingVictoryModal){this._pendingVictoryModal.remainSec-=dt;
if(this._pendingVictoryModal.remainSec<=0){this._flushPendingVictoryModal();
}
}
if(this._prologueDisarmPendingSec>0){this._prologueDisarmPendingSec-=dt;
if(!this._prologueDisarmJCutFired&&this._prologueDisarmPendingSec<=0.20){this._prologueDisarmJCutFired=true;
this.audio?.stopMusic?.(0.30);
this.audio?.setCombatMixState?.(false,0.20);
this.audio?.setAmbienceZone?.('astral_hall',{fadeSec:0.20});
if(MEDIA_REGISTRY.cutscenes.SCENE_01B_BOARDING?.video?.nativeAudio)this.audio?.startSceneMaster?.('SCENE_01B_BOARDING',{offsetSec:0,playbackRate:1,fadeInSec:0.20});
}
if(this._prologueDisarmPendingSec<=1e-6){this._prologueDisarmPendingSec=0;
this._prologueDisarmJCutFired=false;
this._handlePrologueCounterComplete();
}
}
if(this._storeTrailRemainSec>0){this._storeTrailRemainSec=Math.max(0,this._storeTrailRemainSec-dt);
if(this.sceneActors.hero&&this.phase!=='COMBAT'&&this.phase!=='ARENA_PVP'){const eqWpnId=
this.sceneActors.hero._spawnedEquippedIds?.weapon||
this.slot.equipped?.weapon||
'wpn_01';
const wpnSpec=ITEMS_BY_ID[eqWpnId];
const bladeLen=wpnSpec?.visualRecipe?.length??1.15;
const[base,tip]=this.sceneActors.hero.getWeaponBladeSegmentWorld(bladeLen);
this.renderer.vfx.pushBladeSample('player_sword',base,tip,this.renderer.elapsedTime,resolveTrailPaletteKey(wpnSpec)
);
}
}
if(this.phase!=='COMBAT'&&this.phase!=='ARENA_PVP'){if((this._lastBossEnrageAura?.intensity??0)>0){this._applyBossEnrageAura(0.0,null);
}
if(this.renderer?._bladeGlintState?.active){this.renderer.setFoeBladeGlint?.(false);
}
if(this.renderer?.camera?.foeWindupHint?.active){this.renderer.camera.setFoeWindupHint?.(null);
}
}
const skip3DCutsceneRender=this._rafId!==null&&this.isCutsceneVideoCoveringViewport();
if(this.phase==='TITLE'){this.renderer.camera.turntableYawDeg+=dt*10.0;
}else if(this.phase==='CUTSCENE'){const cp=this.ui?.cutscenePlayer;
const vid=cp?._videoEl;
const spd=Math.max(1,cp?.playbackSpeed||this._cutscenePlaybackSpeed||1);
if(cp?._isVideoClockSyncSupported?.(vid)){if(!vid.paused&&!cp._gestureGatePending){this.cutsceneElapsedSec=Math.max(0,Number(vid.currentTime)||0);
}else if(Number.isFinite(vid?.currentTime)&&vid.currentTime>0){this.cutsceneElapsedSec=Number(vid.currentTime);
}
if(this._rafId===null)cp.stepClockSync?.(false);
}else if(!cp?._gestureGatePending){if(Number.isFinite(vid?.currentTime)&&vid.currentTime>0&&Math.abs(Number(vid.currentTime)-this.cutsceneElapsedSec)>0.05){this.cutsceneElapsedSec=Number(vid.currentTime);
}else{this.cutsceneElapsedSec+=dt*spd;
}
}
const lines=this.activeCutsceneCompiled?.lines||[];
let acc=0;
for(let i=0;i<lines.length;i+=1){const beat=lines[i];
const dur=Math.max(0.4,beat.durationSec||2.0);
if(this.cutsceneElapsedSec<=acc+dur){if(!skip3DCutsceneRender&&this._activeCutsceneBeatIndex!==i){this._applyCutsceneBeat(i,beat);
}else if(skip3DCutsceneRender){this._activeCutsceneBeatIndex=i;
}
const alpha=Math.max(0,Math.min(1,(this.cutsceneElapsedSec-acc)/ dur));
if(beat.eyeFrom&&beat.eyeTo){Vec3.lerp(this.renderer.camera.cutsceneEye,beat.eyeFrom,beat.eyeTo,alpha);
}
if(beat.lookAt){Vec3.copy(this.renderer.camera.cutsceneTarget,beat.lookAt);
}
if(beat.fov){this.renderer.camera.cutsceneFov=beat.fov;
}
break;
}
acc+=dur;
}
}else if(this.phase==='EXPLORATION'){this.renderer?.updateLootGlintHalos?.(dt);
if(this._activeGuidedWalk){const gw=this._activeGuidedWalk;
const prevProgress=this.renderer.camera.railProgress;
gw.elapsedSec+=dt;
this.renderer.camera.railProgress=Math.min(1.0,gw.elapsedSec / Math.max(0.4,gw.durationSec||1.2)
);
if(this.renderer.camera.railProgress>prevProgress&&dt>0){this._exploreFootstepAccumSec+=dt;
const FOOTSTEP_CADENCE_SEC=0.52;
while(this._exploreFootstepAccumSec>=FOOTSTEP_CADENCE_SEC){this._exploreFootstepAccumSec-=FOOTSTEP_CADENCE_SEC;
const curNodeId=this.slot?.currentNodeId||'NODE_01';
const surfaceType=resolveExplorationSurfaceType(curNodeId,CASTLE_NODES[curNodeId]?.zone
);
const stepIdx=this._exploreFootstepIndex;
this._exploreFootstepIndex+=1;
this._lastExplorationFootstep={surfaceType,stepIdx,nodeId:curNodeId,};
this.audio?.playExplorationFootstep?.(surfaceType,stepIdx);
}
}
this._updateExplorationKnightPose();
this._syncExplorationHUD();
if(this.renderer.camera.railProgress>=1.0){this.completeGuidedPoiWalk();
}
}else if(this.renderer.camera.isWalkingRail){if((this._explorePanPauseRemainingSec||0)>0){this._explorePanPauseRemainingSec=Math.max(0,this._explorePanPauseRemainingSec-dt);
}else{const prevProgress=this.renderer.camera.railProgress;
this.renderer.camera.railProgress=Math.min(1.0,prevProgress+dt / Math.max(0.5,this.exploreSplineDurationSec||3.5)
);
if(this.renderer.camera.railProgress>prevProgress&&dt>0){this._exploreFootstepAccumSec+=dt;
const FOOTSTEP_CADENCE_SEC=0.52;
while(this._exploreFootstepAccumSec>=FOOTSTEP_CADENCE_SEC){this._exploreFootstepAccumSec-=FOOTSTEP_CADENCE_SEC;
const curNodeId=this.slot?.currentNodeId||'NODE_01';
const surfaceType=resolveExplorationSurfaceType(curNodeId,CASTLE_NODES[curNodeId]?.zone
);
const stepIdx=this._exploreFootstepIndex;
this._exploreFootstepIndex+=1;
this._lastExplorationFootstep={surfaceType,stepIdx,nodeId:curNodeId,};
this.audio?.playExplorationFootstep?.(surfaceType,stepIdx);
}
}
if(this.renderer.camera.railProgress>=1.0){this.renderer.camera.isWalkingRail=false;
this._exploreFootstepAccumSec=0;
}
}
this._updateExplorationKnightPose();
this._syncExplorationHUD();
}else{this._updateExplorationKnightPose();
}
}else if(this.phase==='ARENA_PVP'&&!this.combatFSM&&this.mpMatch&&this.mpLobbyCountdownSec>0){const prevCeil=Math.ceil(this.mpLobbyCountdownSec);
this.mpLobbyCountdownSec=Math.max(0,this.mpLobbyCountdownSec-dt);
const nextCeil=Math.ceil(this.mpLobbyCountdownSec);
if(this.mpLobbyCountdownSec<=0){this._launchMultiplayerRound();
}else if(nextCeil!==prevCeil){this._syncMultiplayerLobbyHUD();
}
}else if((this.phase==='COMBAT'||this.phase==='ARENA_PVP')&&this.combatFSM&&!this.combatPaused){if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this.combatInput.drainIntents();
this._stepArenaAIKnight(dt);
}
const isFoePvpRole=this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe';
this.combatInput.superReady=isFoePvpRole
?(this.arenaFoeCtrl?.furyTier??0)>=1
:this.combatFSM.superMeter>=100;
this.combatInput.stabActive=this.combatFSM.state===DUEL_STATES.STAB_OPPORTUNITY;
this.combatInput.magicEquipped=Boolean(this.combatFSM.magicController?.hasCastableSpells?.()
);
this.combatFSM.step(dt);
if(!this.combatFSM){const camStep=this.renderer.renderFrame(dt);
this.playtestBot?.onFrame?.(dt,camStep);
this.zetaHarness?.onRealtimeFrame?.(dt,camStep);
return camStep;
}
if(this.hitstopTimerSec>0){this.hitstopTimerSec=Math.max(0,this.hitstopTimerSec-dt);
}
if(this.playerLungeHoldSec>0){this.playerLungeHoldSec=Math.max(0,this.playerLungeHoldSec-dt);
if(this.playerLungeHoldSec===0){this.playerLungePeakM=0.32;
}
}
if(this.playerBlockSkidHoldSec>0){this.playerBlockSkidHoldSec=Math.max(0,this.playerBlockSkidHoldSec-dt);
}
const fsmState=this.combatFSM.state;
const isClashQte=fsmState===DUEL_STATES.SWORD_CLASH_QTE;
const clashBalance=isClashQte
?clamp(this.combatFSM.clash?.meter??0.50,0.0,1.0)
:0.50;
const clashTugShiftM=isClashQte?(clashBalance-0.50)*2.0*0.18:0.0;
const clashTremorM=isClashQte
?Math.sin((this.combatFSM.clash?.timerSec??this.renderer.elapsedTime)*Math.PI*2.0*14.0)*0.016
:0.0;
const heroLungeTarget=
isClashQte
?0.36+clashTugShiftM
:this.playerLungeHoldSec>0
?this.playerLungePeakM
:this.playerBlockSkidHoldSec>0
?this.playerBlockSkidTargetM
:(this.combatFSM.slashBuffer.isSwinging()||fsmState===DUEL_STATES.SUPER_SEQUENCE)
?0.32
:0.0;
this.playerLungeSpring.target=heroLungeTarget;
let foeLungeTarget=0.0;
if(isClashQte){foeLungeTarget=0.36-clashTugShiftM;
}else if(fsmState===DUEL_STATES.FOE_STEPBACK){foeLungeTarget=-0.42;
}else if(fsmState===DUEL_STATES.FOE_ACTIVE_SWING||
(fsmState===DUEL_STATES.FOE_WINDUP&&
this.combatFSM.currentSwing&&
this.combatFSM.swingElapsedSec>=0.45*(this.combatFSM.currentSwing.scaledWindupSec||0.55))
){foeLungeTarget=0.30;
}
this.foeLungeSpring.target=foeLungeTarget;
const latOffset=this.playerLateralSpring.step(dt);
const pLunge=this.playerLungeSpring.step(dt)+clashTremorM;
const tLunge=this.foeLungeSpring.step(dt)-clashTremorM;
const cam=this.renderer.camera;
const pFwd=cam.playerForward;
const pRight=cam.playerRight;
let spWorld=null;
let tpWorld=null;
if(this.sceneActors.hero){spWorld=[this.combatPlayerAnchor[0]+pRight[0]*latOffset+pFwd[0]*pLunge,this.combatPlayerAnchor[1],this.combatPlayerAnchor[2]+pRight[2]*latOffset+pFwd[2]*pLunge,];
const sYaw=computeYawFacing(this.combatPlayerAnchor,this.combatFoeAnchor);
this.sceneActors.hero.setTransform(spWorld,Quat.setAxisAngle(Quat.create(),[0,1,0],sYaw),1.0);
}
if(this.sceneActors.foe){tpWorld=[this.combatFoeAnchor[0]-pFwd[0]*tLunge,this.combatFoeAnchor[1],this.combatFoeAnchor[2]-pFwd[2]*tLunge,];
const tYaw=computeYawFacing(this.combatFoeAnchor,this.combatPlayerAnchor);
this.sceneActors.foe.setTransform(tpWorld,Quat.setAxisAngle(Quat.create(),[0,1,0],tYaw),1.0);
}
const liveShieldRatio=
this.combatFSM.player.shieldBroken||this.combatFSM.player.maxShieldHP<=0
?0.0
:clamp(this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP,0.0,1.0);
this._lastShieldDamageRatio=liveShieldRatio;
this.renderer?.setShieldDamageRatio?.('hero',liveShieldRatio);
this._syncBossEnrageAura();
if(isClashQte){const sRef=spWorld||this.combatPlayerAnchor;
const tRef=tpWorld||this.combatFoeAnchor;
const clashMidpoint=[(sRef[0]+tRef[0])*0.5,Math.max(sRef[1],tRef[1])+1.28,(sRef[2]+tRef[2])*0.5+clashTremorM*0.5,];
this.renderer?.vfx?.spawnClashGrindSparks?.(clashMidpoint,clashBalance,dt);
this._lastClashTugTelemetry={clashBalance,clashTugShiftM,clashTremorM,clashMidpoint,heroZ:spWorld?spWorld[2]:null,foeZ:tpWorld?tpWorld[2]:null,};
}
const heroAnimName=this.sceneActors.hero?.activeAnim?.name||'';
const heroSwingingVisual=
this.combatFSM.slashBuffer.isSwinging()||
this.playerLungeHoldSec>0||
this._storeTrailRemainSec>0||
(isActorPlayingOneShot(this.sceneActors.hero)&&
(heroAnimName.startsWith('Slash_')||
heroAnimName.startsWith('Parry_')||
heroAnimName.startsWith('Combo_Finish_')||
heroAnimName==='Draw_Unsheathe'||
heroAnimName==='Stab_Thrust'||
heroAnimName==='Super_Strike'||
heroAnimName==='Super_Activation'));
if(this.sceneActors.hero&&heroSwingingVisual){const wpnSpec=ITEMS_BY_ID[this.slot.equipped?.weapon||'wpn_01'];
const wpnWeight=resolveWeaponWeightProfile(wpnSpec);
const bladeLen=wpnSpec?.visualRecipe?.length??1.15;
const[rawBase,rawTip]=this.sceneActors.hero.getWeaponBladeSegmentWorld(bladeLen);
const[scaledBase,scaledTip]=computeScaledRibbonSegment(rawBase,rawTip,wpnWeight.ribbonSpanScale
);
this.renderer.vfx.pushBladeSample('player_sword',scaledBase,scaledTip,this.renderer.elapsedTime,resolveTrailPaletteKey(wpnSpec)
);
}
if(this._pvpFoeTrailRemainSec>0){this._pvpFoeTrailRemainSec=Math.max(0,this._pvpFoeTrailRemainSec-dt);
}
const isFoeWindup=fsmState===DUEL_STATES.FOE_WINDUP;
const isFoeActiveSwing=
fsmState===DUEL_STATES.FOE_ACTIVE_SWING||
Boolean(DUEL_STATES.FOE_SWING&&fsmState===DUEL_STATES.FOE_SWING);
const curSw=this.combatFSM.currentSwing;
const windupPhaseDur=Math.max(0.16,curSw?.windupPhaseSec||(curSw?.scaledWindupSec?curSw.scaledWindupSec*0.56:0)||curSw?.windupDurationSec||0.36
);
const windupU=isFoeWindup&&curSw?clamp(this.combatFSM.swingElapsedSec / windupPhaseDur,0.0,1.0):0.0;
if((isFoeWindup||isFoeActiveSwing)&&curSw&&!isFoePvpRole){const travelKey=extractSwingTravelKey(curSw);
const ev=curSw.enemyVector2D||null;
const fallbackVec=DIR_VECTORS[DIR[travelKey]??0]||{x:0,y:-1};
const evX=ev?(ev[0]??0):(fallbackVec.x??0);
const evY=ev?(ev[1]??0):(fallbackVec.y??0);
const sweepBlend=isFoeActiveSwing?0.85:(-0.85+1.15*windupU);
const hintDirX=clamp(evX*sweepBlend,-1.0,1.0);
const hintDirY=clamp(isFoeActiveSwing?Math.max(0.15,evY):Math.max(-evY,Math.abs(evY)*0.45),-1.0,1.0
);
const hintWeight=isFoeActiveSwing
?1.0
:clamp(0.35+0.65*Math.sin(Math.min(1.0,windupU*1.25)*Math.PI*0.5),0.0,1.0);
this.renderer?.camera?.setFoeWindupHint?.({active:true,weight:hintWeight,dirX:hintDirX,dirY:hintDirY,phase:isFoeActiveSwing?'SWING':'WINDUP',});
}else if(this.renderer?.camera?.foeWindupHint?.active){this.renderer.camera.setFoeWindupHint?.(null);
}
if(isFoeWindup&&curSw&&!isFoePvpRole&&this.sceneActors.foe){if(!this.sceneActors.foe.activeAnim||this.sceneActors.foe.animLoop){const dbFoeWindup=getFoeById(this.combatFSM.foe.id);
const{candidates,speed}=resolveFoeSwingAnimAndSpeed(curSw,dbFoeWindup,this.sceneActors.foe);
playBestClip(this.sceneActors.foe,candidates,{loop:false,speed,restart:true});
}
if(this.sceneActors.foe.activeAnim&&
!this.sceneActors.foe.animLoop&&
(this.sceneActors.foe.activeAnim.duration||0)>0.70
){const tAnim=this.sceneActors.foe.activeAnim;
const tDur=tAnim.duration||0.95;
const aSpec=resolveStrikeApexSpec(tAnim.name);
const rawApex=tAnim.name==='Slash_L2R'&&tDur>0.90?0.450:aSpec.apexFrac;
const tChamberTime=computeFoeWindupClipTime(windupU,tDur,0.270,rawApex);
this._seekActorClipTime(this.sceneActors.foe,tChamberTime);
}
}
// active swing: retime the strike clip so it reaches its apex exactly when the window closes (contact)
const swingFoe=this.sceneActors.foe;
if(isFoeActiveSwing&&curSw&&!isFoePvpRole&&swingFoe?.activeAnim&&!swingFoe.animLoop&&(swingFoe.activeAnim.duration||0)>0.70&&
swingFoe._activeSwingSpeedFor!==curSw&&!Number.isFinite(curSw.enrageAnimSpeed)){swingFoe._activeSwingSpeedFor=curSw;
swingFoe._preActiveSwingSpeed=swingFoe.animSpeed;
swingFoe.animSpeed=computeFoeActiveSwingSpeed(swingFoe.animTime,resolveFoeStrikeApexTime(swingFoe.activeAnim.name,swingFoe.activeAnim.duration),
this.combatFSM.stateTimerSec);
}
const isFoePvpSwinging=
this.phase==='ARENA_PVP'&&
this.mpMatch?.playerRole==='foe'&&
(isFoeWindup||isFoeActiveSwing||this._pvpFoeTrailRemainSec>0);
const foeSwingingVisual=
this.sceneActors.foe&&
actorHoldsWeapon(this.sceneActors.foe,'weapon')&&
(isFoePvpSwinging||
isFoeActiveSwing||
(isFoeWindup&&curSw&&windupU>=0.12));
if(foeSwingingVisual){const isUnblockableSw=curSw?.blockBehavior==='GUARD_CRUSH_UNBLOCKABLE';
const isUnparryableSw=curSw?.parryable===false||isUnblockableSw;
const foeElem=this.combatFSM.foe.elementalType;
const foePalette=isUnblockableSw
?'crimson_crush'
:this.combatFSM.foe.id==='foe_07'
?'relic'
:foeElem&&['fire','ice','shock','poison','light','dark','drain'].includes(foeElem)
?foeElem
:'steel_telegraph';
const[tBase,tTip]=this.sceneActors.foe.getWeaponBladeSegmentWorld(1.32);
this.renderer.vfx.pushBladeSample('foe_sword',tBase,tTip,this.renderer.elapsedTime,foePalette
);
const glintKind=isUnblockableSw
?'CRIMSON_UNBLOCKABLE'
:isUnparryableSw
?'AMBER_UNPARRYABLE'
:'SILVER_PARRYABLE';
const glintIntensity=isFoeActiveSwing
?1.25
:0.55+0.72*Math.sin(clamp((windupU-0.10)/ 0.85,0.0,1.0)*Math.PI);
const swKey=extractSwingTravelKey(curSw);
const swEv=curSw?.enemyVector2D||null;
const swFallback=DIR_VECTORS[DIR[swKey]??0]||{x:0,y:-1};
const swX=swEv?(swEv[0]??0):(swFallback.x??0);
const swY=swEv?(swEv[1]??0):(swFallback.y??0);
const swPhase=isFoeActiveSwing?'SWING':'WINDUP';
const swU=isFoeActiveSwing?1.0:windupU;
this.renderer?.setFoeBladeGlint?.(true,{base:tBase,tip:tTip,swingDir:[swX,swY],parryDir:[-swX,-swY],windupU:swU,intensity:glintIntensity,kind:glintKind,phase:swPhase,});
this._activeFoeTelegraph=
!isFoePvpRole&&(isFoeWindup||isFoeActiveSwing)&&curSw
?{active:true,swingDirX:swX,swingDirY:swY,parryDirX:-swX,parryDirY:-swY,kind:glintKind,windupU:swU,phase:swPhase,}
:null;
if(actorHoldsWeapon(this.sceneActors.foe,'offhand')){const dbFoeActive=getFoeById(this.combatFSM.foe.id);
const offWpnId=dbFoeActive?.equipment?.offhandWeaponId||dbFoeActive?.equipment?.weaponId;
const offWpnSpec=offWpnId?ITEMS_BY_ID[offWpnId]:null;
const offLen=offWpnSpec?.visualRecipe?.length??1.05;
const offPalette=offWpnSpec?resolveTrailPaletteKey(offWpnSpec):foePalette;
const[offBase,offTip]=getActorOffhandBladeSegmentWorld(this.sceneActors.foe,offLen);
this.renderer.vfx.pushBladeSample('foe_offhand',offBase,offTip,this.renderer.elapsedTime,offPalette
);
}
}else{this._activeFoeTelegraph=null;
this.renderer?.setFoeBladeGlint?.(false);
}
this._projectActiveStabReticle();
if(this.phase==='COMBAT'){this._syncCombatHUD();
}else if(this.phase==='ARENA_PVP'&&this.mpMatch?.playerRole==='foe'){this._syncArenaFoeHUD();
}
}
if(skip3DCutsceneRender){this._cutsceneSkippedWebGLFrames=(this._cutsceneSkippedWebGLFrames||0)+1;
const camStep=this.renderer?.camera?.update?.(dt)||null;
this._stepMobileTelemetry(dt);
this.playtestBot?.onFrame?.(dt,camStep);
this.zetaHarness?.onRealtimeFrame?.(dt,camStep);
return camStep;
}
const camStep=this.renderer.renderFrame(dt);
this._stepMobileTelemetry(dt);
this.playtestBot?.onFrame?.(dt,camStep);
this.zetaHarness?.onRealtimeFrame?.(dt,camStep);
return camStep;
}
getMobileDiagnosticsSnapshot(){const mt=this._mobileTelemetry||{};
const ring=Array.isArray(mt.frameMsRing)?mt.frameMsRing:[];
const sorted=ring.length>0?[...ring].sort((a,b)=>a-b):[16.6];
const meanMs=sorted.reduce((acc,v)=>acc+v,0)/ sorted.length;
const p95Ms=sorted[Math.min(sorted.length-1,Math.floor(sorted.length*0.95))];
const maxMs=sorted[sorted.length-1];
const resTel=this.renderer?.getResourceTelemetry?.()||{};
const vramBk=resTel.vramBreakdown||this.renderer?.getVramByteBreakdown?.()||null;
return{ts:Date.now(),phase:this.phase,nodeId:this.slot?.currentNodeId||null,ebb:this.slot?.ebb||1,fps:+(1000 / Math.max(1,meanMs)).toFixed(1),p95FrameMs:+p95Ms.toFixed(2),maxFrameMs:+maxMs.toFixed(2),emptySceneFrames:mt.emptySceneFrames||0,lastAssetLoadMs:mt.lastAssetLoadMs||0,isMobileFastPath:Boolean(resTel.isMobileFastPath),portraitGuardActive:Boolean(this._portraitGuardActive),cachedAssets:resTel.cachedAssets??0,evictedAssetCount:resTel.evictedAssetCount??0,webglTextures:resTel.webglTextures??0,webglGeometries:resTel.webglGeometries??0,webglPrograms:resTel.webglPrograms??0,pooledUniqueTextures:resTel.pooledUniqueTextures??vramBk?.pooledUniqueTextures??0,cpuImageBitmapBytes:resTel.cpuImageBitmapBytes??vramBk?.cpuImageBitmapBytes??0,vramBytes:resTel.vramBytes??vramBk?.totalBytes??0,vramMB:resTel.vramMB??vramBk?.totalMB??0,shaderWarmCount:this.renderer?._shaderWarmCount||0,contextLostCount:resTel.contextLostCount??0,contextRestoredCount:resTel.contextRestoredCount??(this._sceneContextRestores||0),onDevicePack:deviceAssetStore.getStatus(),viewport:{w:this._viewportWidth?.()||0,h:this._viewportHeight?.()||0,dpr:globalThis.window?.devicePixelRatio||1,},userAgent:globalThis.navigator?.userAgent||'headless',errors:(mt.errors||[]).slice(-5),};
}
_stepMobileTelemetry(dt){const mt=this._mobileTelemetry;
if(!mt)return;
mt.frameCount=(mt.frameCount||0)+1;
const frameMs=Math.max(0.1,(Number(dt)||0.016)*1000);
mt.frameMsRing.push(frameMs);
if(mt.frameMsRing.length>120)mt.frameMsRing.shift();
if((this.phase==='TITLE'||
this.phase==='CUTSCENE'||
this.phase==='EXPLORATION'||
this.phase==='COMBAT'||
this.phase==='ARENA_PVP')&&
(this.renderer?.instances?.size||0)===0
){mt.emptySceneFrames=(mt.emptySceneFrames||0)+1;
}
if(!mt.enabled||this.playtestBot||globalThis.navigator?.onLine===false)return;
const proto=String(globalThis.location?.protocol||'');
if(proto!=='http:'&&proto!=='https:')return;
mt.accumSec=(mt.accumSec||0)+(Number(dt)||0.016);
if(mt.accumSec<2.5)return;
mt.accumSec=0;
try{const payload=JSON.stringify(this.getMobileDiagnosticsSnapshot());
if(typeof globalThis.fetch==='function'){globalThis.fetch('/__eb_telemetry',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:true,}).catch(()=>{mt.enabled=false;
});
}
}catch{mt.enabled=false;
}
}
_stepArenaAIKnight(dt){if(!this.combatFSM)return;
this.aiKnightCooldownSec-=dt;
this.aiKnightMagicCooldownSec=Math.max(0,(this.aiKnightMagicCooldownSec??0)-dt);
if(this.aiKnightCooldownSec>0)return;
const fsm=this.combatFSM;
if(fsm.state===DUEL_STATES.FOE_ACTIVE_SWING&&fsm.currentSwing){this.aiKnightCooldownSec=0.28;
const sw=fsm.currentSwing;
const roll=this.rng();
if(sw.parryable&&roll<0.38){const parsedSw=resolveEnemySwingTrajectory(sw);
const aiParryDir=
parsedSw?.travelDir!==null&&parsedSw?.travelDir!==undefined
?((parsedSw.travelDir+4)&7)
:DIR.L;
this._arenaAiTelemetry.parriesAttempted+=1;
fsm.handleIntent({type:'SLASH_SWIPE',dir:aiParryDir,vector:DIR_VECTORS[aiParryDir],});
}else if(sw.validDodges.length>0&&roll<0.72){this._arenaAiTelemetry.dodgesAttempted+=1;
fsm.handleIntent({type:'DODGE_START',side:sw.validDodges[0]});
}else if(sw.blockBehavior==='BLOCKABLE'&&!fsm.player.shieldBroken&&fsm.player.shieldHP>0){this._arenaAiTelemetry.blocksAttempted+=1;
fsm.handleIntent({type:'BLOCK_START'});
}
return;
}
if(fsm.block?.held){fsm.handleIntent({type:'BLOCK_END'});
}
if(fsm.dodge?.held){fsm.handleIntent({type:'DODGE_END',side:fsm.dodge.side||'LEFT'});
}
if(fsm.state===DUEL_STATES.SWORD_CLASH_QTE){this.aiKnightCooldownSec=0.24;
fsm.handleIntent({type:'CLASH_TAP'});
return;
}
if(fsm.state===DUEL_STATES.BREAK_STUN_WINDOW){if(fsm.hitstopTimerSec>0||!fsm.slashBuffer.canOffensiveCancel()){this.aiKnightCooldownSec=0.04;
return;
}
this.aiKnightCooldownSec=0.25;
const dirs=[DIR.L,DIR.R,DIR.U,DIR.D,DIR.L];
const pick=dirs[fsm.breakHitsLanded%dirs.length];
this._arenaAiTelemetry.comboHitsAttempted+=1;
fsm.handleIntent({type:'SLASH_SWIPE',dir:pick,vector:DIR_VECTORS[pick]});
return;
}
if(fsm.state===DUEL_STATES.FOE_GUARD_DEFLECT){this.aiKnightCooldownSec=0.42;
this._arenaAiTelemetry.guardProbesDeflected+=1;
fsm.handleIntent({type:'SLASH_SWIPE',dir:DIR.R,vector:DIR_VECTORS[DIR.R]});
return;
}
if(fsm.state===DUEL_STATES.NEUTRAL_STANDOFF){if(this.aiKnightMagicCooldownSec<=0&&
fsm.magicController?.isReady?.()&&
this.rng()<0.35
){const castRes=fsm.castPrimaryMagicSpell(0);
if(castRes?.outcome==='CAST_SUCCESS'){this._arenaAiTelemetry.magicCasts+=1;
this.aiKnightMagicCooldownSec=6.5;
this.aiKnightCooldownSec=0.55;
}
}
}
}
_projectActiveStabReticle(){if(!this.combatFSM||!this.sceneActors.foe)return null;
const snap=this.combatFSM.getSnapshot();
if(!snap.stabReticle)return null;
const W=this._viewportWidth();
const H=this._viewportHeight();
const sockSpec=STAB_SOCKETS[snap.stabReticle.socket]||STAB_SOCKETS.chest;
const worldPt=this.sceneActors.foe.getSocketWorldPosition(snap.stabReticle.socket,sockSpec.localOffset
);
const toCam=Vec3.sub(Vec3.create(),this.renderer.camera.eye,worldPt);
if(Vec3.length(toCam)>1e-4){Vec3.normalize(toCam,toCam);
Vec3.scaleAndAdd(worldPt,worldPt,toCam,0.14);
}
const proj=this.renderer.camera.projectToViewport(worldPt,W,H);
const sx=proj.visible?proj.x / Math.max(1,W):0.52;
const sy=proj.visible?proj.y / Math.max(1,H):0.46;
this.combatFSM.stabManager.updateSocketPosition(sx*W,(1.0-sy)*H);
if(this.combatFSM.stabManager.activeReticle){this.combatFSM.stabManager.activeReticle.hitboxRadius=Math.max(52,this.combatFSM.stabManager.activeReticle.hitboxRadius
);
}
return{id:snap.stabReticle.socket,screenX:sx,screenY:sy,remainingPct:1.0-snap.stabReticle.progress,};
}
_syncCombatHUD(){if(!this.ui||!this.combatFSM)return;
const snap=this.combatFSM.getSnapshot();
const stabHud=this._projectActiveStabReticle();
const isPrologueReeve=this.slot?.currentNodeId==='NODE_00'&&this.combatFSM.foe.id==='foe_17';
const hudFoeName=isPrologueReeve
?"THE SHINGLE REEVE — BOARDING MASTER"
:snap.foeName.toUpperCase();
this.ui.combatHUD.update({playerHP:snap.playerHP,playerMaxHP:snap.maxPlayerHP,foeName:hudFoeName,foeLevel:snap.foeLevel,foeHP:snap.foeHP,foeMaxHP:snap.maxFoeHP,foeAttackElement:this.combatFSM.foe.elementalType,foeResistances:this.combatFSM.foe.resistances,foeImmunities:this.combatFSM.foe.immuneToAllElements
?['ALL']
:this.combatFSM.foe.immunities,shieldHP:snap.shieldHP,maxShieldHP:snap.maxShieldHP,shieldRatio:snap.shieldRatio,isBlocking:snap.blocking,shieldBroken:snap.shieldBroken,superPct:snap.superMeter,hasMagicRing:this.combatFSM.magicController.hasCastableSpells(),magicPct:snap.magicProgress*100,equippedRingSpells:this.combatFSM.magicController.getEquippedRingSpells(),stabReticle:stabHud,clashMeter:snap.clashMeter,clashBalance:snap.clashBalance,runeCanvasActive:snap.magicCanvasOpen,foeTelegraph:this._activeFoeTelegraph,});
}
_syncArenaFoeHUD(){if(!this.ui||!this.combatFSM||!this.arenaFoeCtrl)return;
const W=this._viewportWidth();
const H=this._viewportHeight();
const remSec=this.arenaFoeCtrl.idleExhaustionRemainingSec;
this.ui.arenaHUD.update({subMode:'FOE_COMBAT',knightWins:this.mpMatch?.knightWins??0,foeWins:this.mpMatch?.foeWins??0,knightHP:this.combatFSM.player.hp,knightMaxHP:this.combatFSM.player.maxHP,foeHP:this.combatFSM.foe.hp,foeMaxHP:this.combatFSM.foe.maxHP,speedPowerSlider:this.arenaFoeCtrl.speedPowerSlider,chainPipsRemaining:this.arenaFoeCtrl.remainingPips,chainPipsMax:this.arenaFoeCtrl.maxPips,idleTimerRemainingSec:remSec,idleTimerMaxSec:4.0,furyTier:this.arenaFoeCtrl.furyTier,furyChargePct:Math.min(100,(this.arenaFoeCtrl.furyPoints / 3)*100),activeFurySkulls:this.arenaFoeCtrl.activeSkulls.map((sk)=>({id:sk.id,screenX:sk.x / Math.max(1,W),screenY:1.0-sk.yUp / Math.max(1,H),})),});
const arenaEl=this.ui.arenaHUD?.el;
if(arenaEl&&Array.isArray(arenaEl.children)&&arenaEl.children[1]){const idleWrap=arenaEl.children[1];
const isUrgent=remSec<=1.5;
if(idleWrap.style&&!idleWrap.hasAttribute?.('data-v2-styled')){idleWrap.style.background='rgba(6, 10, 18, 0.92)';
idleWrap.style.padding='6px 10px';
idleWrap.style.borderRadius='8px';
idleWrap.style.border=isUrgent
?'2px solid #ff3b3b'
:'1.5px solid rgba(0, 216, 255, 0.85)';
idleWrap.style.boxShadow='0 4px 14px rgba(0, 0, 0, 0.75)';
const children=idleWrap.children||[];
const labelEl=children[1];
if(labelEl?.style){labelEl.style.color=isUrgent?'#ffdede':'#ffffff';
labelEl.style.fontWeight='900';
labelEl.style.fontSize='0.78rem';
labelEl.style.letterSpacing='0.05em';
labelEl.style.textShadow='0 1px 4px #000000';
}
}
}
}
startLoop(){if(this._rafId!==null||typeof globalThis.requestAnimationFrame!=='function')return;
const tick=(nowMs)=>{if(this._rafId===null)return;
if(this._lastFrameMs===null)this._lastFrameMs=nowMs;
const dt=Math.min(0.05,Math.max(0.001,(nowMs-this._lastFrameMs)*0.001));
this._lastFrameMs=nowMs;
try{this.stepFrame(dt);
}catch(err){console.error('[Loop Error]',err);
this.playtestBot?._recordAnomaly?.('LOOP_EXCEPTION',String(err?.message||err));
}finally{if(this._rafId!==null){this._rafId=globalThis.requestAnimationFrame(tick);
}
}
};
this._rafId=globalThis.requestAnimationFrame(tick);
}
stopLoop(){if(this._rafId!==null&&typeof globalThis.cancelAnimationFrame==='function'){globalThis.cancelAnimationFrame(this._rafId);
this._rafId=null;
}
this._lastFrameMs=null;
}
destroy(){this.stopLoop();
this.playtestBot?.destroy?.();
this.zetaHarness?.destroy?.();
if(this._orientationResizeTimer){clearTimeout(this._orientationResizeTimer);
this._orientationResizeTimer=null;
}
if(this._unbindOrientationListeners){this._unbindOrientationListeners();
this._unbindOrientationListeners=null;
}
if(this._unbindContextRestored){this._unbindContextRestored();
this._unbindContextRestored=null;
}
if(this._unbindCanvasInput)this._unbindCanvasInput();
this._syncWeaponTrailElement(null);
this.gamepad?.destroy?.();
this.ui?.destroy?.();
this.audio?.stopMusic(0.05);
}
}
export async function bootGameBrowser(doc=globalThis.document){if(!doc||!doc.body)return null;
let canvas=
doc.querySelector('#gl-canvas, #eb-canvas, #game-canvas, canvas');
if(!canvas){canvas=doc.createElement('canvas');
canvas.id='gl-canvas';
canvas.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;display:block;touch-action:none;';
doc.body.appendChild(canvas);
}
let uiRoot=
doc.querySelector('#ui-root, #eb-ui-root, #app');
if(!uiRoot){uiRoot=doc.createElement('div');
uiRoot.id='ui-root';
doc.body.appendChild(uiRoot);
}
const game=new EbbGame({canvas,uiRoot});
await game.boot();
return game;
}
if(typeof globalThis.window!=='undefined'&&typeof globalThis.document!=='undefined'){if(globalThis.document.readyState==='loading'){globalThis.document.addEventListener('DOMContentLoaded',()=>{bootGameBrowser();
});
}else{bootGameBrowser();
}
}
export {resolveGameMusicTrack,ACHIEVEMENTS_DB,classifyShieldMaterial,clampSwipeSensitivity,};
