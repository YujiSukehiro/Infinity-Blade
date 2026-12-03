import {
CUTSCENES,VOICE_LINES}
from "../data/dialogue_pangean.js";
import {
deviceAssetStore,resolveRelativeAssetUrl}
from "../engine/device_asset_store.js";
export const CANONICAL_CHAPTER_PLATES=Object.freeze({
SCENE_01_PROLOGUE_INTRO:{
chapterTitle:"PROLOGUE • THE SACRIFICE",chapterSubtitle:"THE DARK CITADEL — 20 YEARS EARLIER"},SCENE_01_EXECUTION:{
chapterTitle:"THE PRICE OF DEFIANCE",chapterSubtitle:"THRONE OF RAIDRIAR"},SCENE_02_BLOODLINE_VOW:{
chapterTitle:"THE BLOODLINE AWAKENS",chapterSubtitle:"OUTER APPROACH OF LANTIMOR"},SCENE_03_PLAYER_DEATH_MIDCASTLE:{
chapterTitle:"A FALLEN SCION",chapterSubtitle:"CITADEL RAMPARTS"},SCENE_04A_THRONE_CONFRONTATION_FIRST:{
chapterTitle:"THE THRONE OF THE GOD KING",chapterSubtitle:"HIGH SANCTUARY OF RAIDRIAR"},SCENE_04B_THRONE_CONFRONTATION_REBORN:{
chapterTitle:"THE THRONE OF THE GOD KING",chapterSubtitle:"THE DEATHLESS REBORN"},SCENE_04C_THRONE_PLAYER_DEFEAT:{
chapterTitle:"THE CYCLE CLAIMS ANOTHER",chapterSubtitle:"SANCTUARY OF RAIDRIAR"},SCENE_05_JOIN_ME_DISARM_PROMPT:{
chapterTitle:"THE SOVEREIGN'S GAMBIT",chapterSubtitle:"THE CHOICE OF THE SACRIFICE"},SCENE_05A_ENDING_A_COMPLIANCE:{
chapterTitle:"ENDING A • THE NEW CHAMPION",chapterSubtitle:"DOMINION OF THE GOD KING"},SCENE_05B_REFUSE_JOIN_PHASE_2:{
chapterTitle:"DEFIANCE OF THE BLOODLINE",chapterSubtitle:"FINAL DUEL ON THE DAIS"},SCENE_06_ENDING_B_USURPER:{
chapterTitle:"THE USURPER ASCENDS",chapterSubtitle:"CITADEL BEACONS AWAKENED"},SCENE_07A_OBELISK_ACTIVATE:{
chapterTitle:"THE DUNGEON OF SOULS",chapterSubtitle:"SEAL OF THE ANCIENT DEATHLESS"},SCENE_07B_KUERO_INTRO:{
chapterTitle:"FIRST SEAL • KUERO",chapterSubtitle:"SILENT BLADE OF LANTIMOR"},SCENE_07C_GORTOEL_INTRO:{
chapterTitle:"SECOND SEAL • GORTOEL",chapterSubtitle:"THE FERAL COLOSSUS"},SCENE_07D_EALOSEUM:{
chapterTitle:"THIRD SEAL • EALOSEUM",chapterSubtitle:"THE IMPRISONED DEATHLESS KING"},SCENE_08A_ZEROMECH_INTRO:{
chapterTitle:"THE REBIRTH CHAMBER",chapterSubtitle:"ZERO MECH TACTICAL GUARDIAN"},SCENE_08B_ARCHARIN_REVEAL:{
chapterTitle:"THE REBIRTH CHAMBER",chapterSubtitle:"SECRETS OF THE CLONING VAULT"},SCENE_08C_EARTH_MOON_HOLOGRAM:{
chapterTitle:"TRUE AWAKENING",chapterSubtitle:"SHATTERED ORBIT • BEYOND THE CYCLE"},});
export const NATIVE_AUDIO_VIDEO_SCENES=Object.freeze(new Set(["SCENE_01_PROLOGUE_INTRO","SCENE_01_EXECUTION","SCENE_02_BLOODLINE_VOW"]));
export const CUTSCENE_VO_TAIL_MARGIN_SEC=0.38;
export const VEO_CINEMA_BEAT_DURATIONS={SCENE_01_PROLOGUE_INTRO:[10.2917,9.7917,5.0,6.0417,3.75],SCENE_01_EXECUTION:[3.0,4.125,3.5,4.75],SCENE_02_BLOODLINE_VOW:[2.25,2.25,4.5]};
export const VEO_CINEMA_VIDEO_DURATIONS={SCENE_01_PROLOGUE_INTRO:34.875,SCENE_01_EXECUTION:15.375,SCENE_02_BLOODLINE_VOW:9.0};
export const VEO_CINEMA_SUBTITLES={SCENE_01_PROLOGUE_INTRO:[{e:"For ages untold, the immortal Deathless have ruled mankind from the Dark Citadel."},{e:"Above them all sits the God King — until one lone mortal dares to break the cycle."},{s:"Ausar",e:"God King! Your tyranny ends today!"},{s:"Raidriar",e:"Pathetic mortal. Dark Knight — break him!"},{e:""}],SCENE_01_EXECUTION:[{e:""},{s:"Raidriar",e:"Enough! Leave him to me!"},{s:"Raidriar",e:"Brave... yet foolish."},{s:"Ausar",e:"My son... avenge us!"}],SCENE_02_BLOODLINE_VOW:[null,null,{s:"Siris",e:"Father... I will avenge you."}]};
export function configureVeoCinemaScene(sceneId,{beatDurations=null,subtitles=null,videoDurationSec=null}={}){
const cid=resolveCinemaVideoSceneId(sceneId)||String(sceneId||"").trim();
if(!cid)return null;
if(Array.isArray(beatDurations)&&beatDurations.length>0){VEO_CINEMA_BEAT_DURATIONS[cid]=beatDurations.map((d)=>Math.max(0.1,Number(d)||1.0));}
if(Array.isArray(subtitles)){VEO_CINEMA_SUBTITLES[cid]=subtitles.slice();}
if(Number.isFinite(videoDurationSec)&&videoDurationSec>0){VEO_CINEMA_VIDEO_DURATIONS[cid]=Number(videoDurationSec);}
return{sceneId:cid,beatDurations:VEO_CINEMA_BEAT_DURATIONS[cid]||null,subtitles:VEO_CINEMA_SUBTITLES[cid]||null,videoDurationSec:VEO_CINEMA_VIDEO_DURATIONS[cid]??null};
}
export function buildVeoAlignedLines(rawLines,canonicalId,preserveLineDurations=false){
const src=Array.isArray(rawLines)?rawLines:[];
const veoDurs=!preserveLineDurations&&canonicalId?VEO_CINEMA_BEAT_DURATIONS[canonicalId]:null;
if(!Array.isArray(veoDurs)||veoDurs.length===0||src.length===0)return src;
if(veoDurs.length===src.length)return src.map((l,i)=>({...l,durationSec:veoDurs[i]}));
if(src.length<2)return src;
const voicedIdx=src.findIndex((l)=>Boolean(l?.voiceId));
const targetVoIdx=voicedIdx>=0?(voicedIdx===src.length-1?veoDurs.length-1:Math.min(voicedIdx,veoDurs.length-1)):-1;
return veoDurs.map((dur,i)=>{
const base=src[Math.min(i,src.length-1)]||src[0];
const useVo=i===targetVoIdx&&voicedIdx>=0?src[voicedIdx]:null;
return{...base,...(useVo?{voiceId:useVo.voiceId,speaker:useVo.speaker,pangean:useVo.pangean,english:useVo.english}:{voiceId:null}),durationSec:dur};
});
}
const VIDEO_SCENE_ALIASES=Object.freeze({
SCENE_01:"SCENE_01_PROLOGUE_INTRO",SCENE_02:"SCENE_02_BLOODLINE_VOW",SCENE_VOW:"SCENE_02_BLOODLINE_VOW",SCENE_03:"SCENE_03_PLAYER_DEATH_MIDCASTLE",SCENE_04:"SCENE_04A_THRONE_CONFRONTATION_FIRST",SCENE_04_THRONE_CONFRONTATION:"SCENE_04A_THRONE_CONFRONTATION_FIRST",SCENE_05:"SCENE_05_JOIN_ME_DISARM_PROMPT",SCENE_05_JOIN_ME_CHOICE:"SCENE_05_JOIN_ME_DISARM_PROMPT",SCENE_05B_REFUSE_JOIN:"SCENE_05B_REFUSE_JOIN_PHASE_2",SCENE_06:"SCENE_06_ENDING_B_USURPER",SCENE_07A:"SCENE_07A_OBELISK_ACTIVATE",SCENE_07B:"SCENE_07B_KUERO_INTRO",SCENE_07C:"SCENE_07C_GORTOEL_INTRO",SCENE_07D:"SCENE_07D_EALOSEUM",SCENE_08A:"SCENE_08A_ZEROMECH_INTRO",SCENE_08B:"SCENE_08B_ARCHARIN_REVEAL",SCENE_08C:"SCENE_08C_EARTH_MOON_HOLOGRAM",});
export function resolveCinemaVideoSceneId(rawId){
const s=String(rawId||"").trim();
if(!s)return null;
if(Object.hasOwn(CANONICAL_CHAPTER_PLATES,s))return s;
return Object.hasOwn(VIDEO_SCENE_ALIASES,s)?VIDEO_SCENE_ALIASES[s]:null;
}
export function hasNativeCinemaAudio(sceneOrId){
if(sceneOrId&&typeof sceneOrId==="object"){
if(typeof sceneOrId.hasNativeVideoAudio==="boolean")return sceneOrId.hasNativeVideoAudio;const cid=resolveCinemaVideoSceneId(sceneOrId.id);
return Boolean(cid&&NATIVE_AUDIO_VIDEO_SCENES.has(cid));
}
const cid=resolveCinemaVideoSceneId(sceneOrId);
return Boolean(cid&&NATIVE_AUDIO_VIDEO_SCENES.has(cid));
}
const clamp01=(v,fb=1)=>{
const n=Number(v);
return Number.isFinite(n)?Math.max(0,Math.min(1,n)):fb;
};
function normalizeSceneInput(scene){
if(!scene){
return{
id:"SCENE_VOW",lines:[{
voiceId:"vow_01",pangean:"Padre, vego vonzé!",english:"Father, I will avenge you!",durationSec:2.8}
],};
}
if(Array.isArray(scene.lines))return scene;
if(!Array.isArray(scene.beats))return{
...scene,lines:[]};const lines=[];
for(const beat of scene.beats){
if(beat.kind==="dialogue"&&beat.voiceLineId&&VOICE_LINES?.[beat.voiceLineId]){
const vl=VOICE_LINES[beat.voiceLineId];
lines.push({
voiceId:vl.id,speaker:vl.speakerName,pangean:vl.pangeanText,english:vl.englishSubtitle,durationSec:Math.max(2.0,vl.durationSec??3.0),});
}
else if(beat.kind==="diegetic_3d_choice"&&Array.isArray(beat.choices)){
const prev=lines[lines.length-1];
lines.push({
voiceId:null,speaker:prev?.speaker||"",pangean:prev?.pangean||"",english:prev?.english||"Choose your destiny",durationSec:0,choices:beat.choices,});
}
else if(beat.kind==="camera_crane"||beat.kind==="camera_orbit"||beat.kind==="gesture"||beat.kind==="action"){
const rawDur=Number(beat.durationSec)||2.0;const dur=beat.kind==="action"?Math.min(2.8,Math.max(1.1,rawDur)):Math.max(1.2,rawDur);
lines.push({
voiceId:null,speaker:"",pangean:"",english:scene.titleCard||"",durationSec:dur});
}
}
return{
...scene,lines};
}
export class CutscenePlayer{
constructor({
onAction=()=>{
},audio=null,assetStore=null}
={
}){
this.onAction=onAction;this.audio=audio;this.assetStore=assetStore||deviceAssetStore;this.el=null;this._videoEl=null;this._scrimEl=null;this._overlayHost=null;this._ffBtn=null;this._hudBar=null;this._keyCleanup=null;this._holdTimer=null;this._activeBlobUrl=null;this._videoToken=0;this._videoErrored=false;this._nativeAudioActive=false;this._pendingSeekSec=null;this._videoClockActive=false;this._videoBuffering=false;this._pausedBeatRemainMs=null;this._beatDeadlineMs=0;this._videoSafetyTimer=null;this._voTailTimer=null;this.activeScene=null;this.beatStartOffsets=[0];this.totalPlannedDurationSec=0;this.lineIndex=0;this.playbackSpeed=1;this.skipVisible=false;this._lineTimer=null;this._skipHideTimer=null;this.mode="CUTSCENE";
}
_isVideoClockSyncSupported(vid=this._videoEl){
if(!vid||this._videoErrored)return false;
if(vid._enableVideoClockSync===true)return true;
return typeof HTMLVideoElement!=="undefined"&&vid instanceof HTMLVideoElement;
}
mount(parent){
this.el=parent.ownerDocument.createElement("section");this.el.className="ib-screen ib-cutscene-screen is-hidden";this.el.dataset.screen="CUTSCENE";this.el.style.backgroundColor="#05080f";
parent.appendChild(this.el);
return this;
}
isVideoCoveringViewport(){
const v=this._videoEl;
return Boolean(this.mode==="CUTSCENE"&&this.el&&!this.el.classList.contains("is-hidden")&&v&&!this._videoErrored&&!v.error&&v.style?.opacity!=="0"&&Number(v.readyState)>=2);
}
isNativeVideoAudioActive(){
return Boolean(this.mode==="CUTSCENE"&&this._nativeAudioActive&&this._videoEl&&!this._videoEl.muted&&!this._videoErrored);
}
_resolveNativeVideoVolume(){
const a=this.audio;
if(!a||a.isMuted||a.muted||a.ctx?.state==="closed")return 0;const master=clamp01(a.masterVolume??a.masterGain?.gain?.value,1);const vo=clamp01(a.voVolume??a.voiceVolume??a.voGain?.gain?.value,1);
return Number((master*vo).toFixed(4));
}
_fallbackToWebAudioVO(vid=this._videoEl){
const wasNative=this._nativeAudioActive;this._nativeAudioActive=false;
if(vid){vid.muted=true;vid.defaultMuted=true;vid.setAttribute?.("muted","");}
if(!wasNative)return;const line=this.mode==="CUTSCENE"?(this.activeScene?.lines||[])[this.lineIndex]:null;
if(line?.voiceId){
const voFloor=(VOICE_LINES?.[line.voiceId]?.durationSec??0)+CUTSCENE_VO_TAIL_MARGIN_SEC;
this.audio?.playVoiceLine?.(line.voiceId,{
durationHintSec:Math.max(Number(line.durationSec)||2.4,voFloor)});
}
else if(!this.audio?.activeVoiceLineId){this.audio?.setVoiceDuckingActive?.(false);}
if(this.mode==="CUTSCENE"&&this.el&&!this.el.classList.contains("is-hidden")&&this._overlayHost)this._renderCutsceneLine();
}
syncAudioState(){
const vid=this._videoEl;
if(!vid||this._videoErrored||!hasNativeCinemaAudio(this.activeScene)){
this._nativeAudioActive=false;
if(vid)vid.muted=true;
return false;
}
const vol=this._resolveNativeVideoVolume();
if(vol<=0.001){
this._fallbackToWebAudioVO(vid);
return false;
}
if(this._nativeAudioActive){
vid.muted=false;vid.defaultMuted=false;vid.removeAttribute?.("muted");
try{vid.volume=vol;}
catch{
}
this.audio?.setVoiceDuckingActive?.(true);
return true;
}
return false;
}
playScene(rawScene){
this._clearTimers();this._unbindKeyListener();this._releaseVideo();this.audio?.stopVoiceLine?.();this.mode="CUTSCENE";this.playbackSpeed=1;const norm=normalizeSceneInput(rawScene);const cid=resolveCinemaVideoSceneId(norm?.id);const rawLines=norm?.lines||[];const lines=buildVeoAlignedLines(rawLines,cid,Boolean(norm?.preserveLineDurations));this.activeScene={...norm,lines};const offsets=[];let acc=0;
for(let i=0;i<lines.length;i+=1){
offsets.push(Number(acc.toFixed(3)));
acc+=Math.max(0,Number(lines[i]?.durationSec)||2.8);
}
this.totalPlannedDurationSec=Number(acc.toFixed(3));this.beatStartOffsets=offsets.length?offsets:[0];this.lineIndex=0;this.skipVisible=false;
if(this.el){
this.el.classList.remove("is-hidden");this._mountCinemaStage();this._bindKeyListener();this._renderCutsceneLine();this._advanceLineSchedule();
}
}
_resolveVideoUrl(relPath){
const store=this.assetStore||deviceAssetStore;
if(typeof store?.resolveUrl==="function")return store.resolveUrl(relPath);
if(typeof store?.resolveAssetUrlSync==="function")return store.resolveAssetUrlSync(relPath);
return resolveRelativeAssetUrl(relPath);
}
_mountCinemaStage(){
if(!this.el)return;const doc=this.el.ownerDocument;this.el.innerHTML="";const token=++this._videoToken;this._videoErrored=false;this._nativeAudioActive=false;this._pendingSeekSec=null;this._videoClockActive=false;this._videoBuffering=false;this._pausedBeatRemainMs=null;const canonicalId=resolveCinemaVideoSceneId(this.activeScene?.id);const relVideoPath=this.activeScene?.videoUrl||(canonicalId?`assets/video/cutscenes/${canonicalId}.mp4`:"");this.el.style.backgroundColor=relVideoPath?"#05080f":"transparent";
if(relVideoPath){
const nativeVol=hasNativeCinemaAudio(this.activeScene)?this._resolveNativeVideoVolume():0;const unmuteNative=nativeVol>0.001;const vid=doc.createElement("video");vid.className="ib-cutscene-cinema-video";vid.setAttribute("data-cutscene-video",canonicalId||"CUSTOM");vid.setAttribute("data-video-path",relVideoPath);vid.setAttribute("playsinline","");vid.setAttribute("webkit-playsinline","");vid.setAttribute("preload","auto");vid.setAttribute("aria-hidden","true");
if(unmuteNative){
vid.muted=false;vid.defaultMuted=false;
try{vid.volume=nativeVol;}
catch{
}
this._nativeAudioActive=true;this.audio?.setVoiceDuckingActive?.(true);
}
else{this._nativeAudioActive=false;vid.setAttribute("muted","");vid.muted=true;vid.defaultMuted=true;}
vid.playsInline=true;vid.preload="auto";vid.style.cssText="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#05080f;pointer-events:none;z-index:1;opacity:1;transition:opacity 0.14s ease;";vid.addEventListener?.("loadedmetadata",()=>{
if(this._videoEl!==vid)return;
if(this._nativeAudioActive&&vid.audioTracks&&typeof vid.audioTracks.length==="number"&&vid.audioTracks.length===0){this._fallbackToWebAudioVO(vid);}
if(this._pendingSeekSec!==null){
const s=this._pendingSeekSec;this._pendingSeekSec=null;
try{vid.currentTime=s;}
catch{
}
}
});vid.addEventListener?.("playing",()=>{
if(this._videoEl!==vid||this.mode!=="CUTSCENE")return;
this._videoClockActive=true;this._videoBuffering=false;
if(this._videoSafetyTimer){clearTimeout(this._videoSafetyTimer);this._videoSafetyTimer=null;}
this._scheduleBeatTimerOnly();
});const onStallOrPause=()=>{
if(this._videoEl!==vid||this.mode!=="CUTSCENE"||vid.ended)return;
if(!this._isVideoClockSyncSupported(vid))return;
this._videoBuffering=true;
if(this._lineTimer){
const rem=Math.max(80,this._beatDeadlineMs-Date.now());
this._pausedBeatRemainMs=rem;clearTimeout(this._lineTimer);this._lineTimer=null;
}
this._armVideoSafetyFallback();
};vid.addEventListener?.("waiting",onStallOrPause);vid.addEventListener?.("stalled",onStallOrPause);vid.addEventListener?.("pause",onStallOrPause);vid.addEventListener?.("timeupdate",()=>{
if(this._videoEl!==vid||this.mode!=="CUTSCENE"||!this.activeScene)return;
if(!this._isVideoClockSyncSupported(vid))return;
this._videoClockActive=true;
if(Number(vid.readyState)>=3&&!vid.paused){
this._videoBuffering=false;
if(this._videoSafetyTimer){clearTimeout(this._videoSafetyTimer);this._videoSafetyTimer=null;}
}
this._onVideoTimeUpdate(vid);
});vid.addEventListener?.("ended",()=>{
if(this._videoEl!==vid||this.mode!=="CUTSCENE"||!this.activeScene)return;
if(!this._isVideoClockSyncSupported(vid))return;
this._videoBuffering=false;
if(this._videoSafetyTimer){clearTimeout(this._videoSafetyTimer);this._videoSafetyTimer=null;}
const lines=this.activeScene.lines||[];const cur=lines[this.lineIndex];
if(cur&&Array.isArray(cur.choices)&&cur.choices.length>0)return;
this._completeAfterActiveWebAudioVO();
});vid.addEventListener?.("error",()=>{
if(this._videoEl===vid){
this._videoErrored=true;this._videoBuffering=false;vid.style.opacity="0";
if(this.el)this.el.style.backgroundColor="transparent";
if(this._nativeAudioActive)this._fallbackToWebAudioVO(vid);
if(this.mode==="CUTSCENE"&&!this._lineTimer)this._scheduleBeatTimerOnly();
}
});const store=this.assetStore||deviceAssetStore;const canUseIdbBlob=!store?.isServiceWorkerControlled&&Boolean(store?.db)&&typeof store?.isAssetInstalled==="function"&&store.isAssetInstalled(relVideoPath)&&typeof store?.fetchArrayBuffer==="function"&&typeof Blob==="function"&&typeof URL?.createObjectURL==="function";
if(canUseIdbBlob){
store.fetchArrayBuffer(relVideoPath).then((ab)=>{
if(token!==this._videoToken||this._videoEl!==vid||!ab)return;const blobUrl=URL.createObjectURL(new Blob([ab],{
type:"video/mp4"}));this._activeBlobUrl=blobUrl;vid.src=blobUrl;this._seekAndPlayVideo(this.beatStartOffsets[this.lineIndex]||0);
}).catch(()=>{
if(token!==this._videoToken||this._videoEl!==vid)return;vid.src=this._resolveVideoUrl(relVideoPath);this._seekAndPlayVideo(this.beatStartOffsets[this.lineIndex]||0);
});
}
else{vid.src=this._resolveVideoUrl(relVideoPath);}
const scrim=doc.createElement("div");scrim.className="ib-cutscene-cinema-scrim";scrim.setAttribute("aria-hidden","true");scrim.style.cssText="position:absolute;inset:0;pointer-events:none;z-index:2;background:linear-gradient(180deg,rgba(3,6,12,0.44) 0%,rgba(3,6,12,0.03) 22%,rgba(3,6,12,0.05) 72%,rgba(3,6,12,0.74) 100%);";this._videoEl=vid;this._scrimEl=scrim;this.el.append(vid,scrim);
if(!canUseIdbBlob)this._seekAndPlayVideo(0);
}
const host=doc.createElement("div");host.className="ib-cutscene-overlay-host";host.style.cssText="position:absolute;inset:0;z-index:10;pointer-events:none;";this._overlayHost=host;this.el.appendChild(host);
}
_seekAndPlayVideo(targetSec){
const vid=this._videoEl;
if(!vid)return;
if(this._nativeAudioActive)this.syncAudioState();const clampedSec=Math.max(0,Number(targetSec)||0);
try{vid.playbackRate=this.playbackSpeed||1;}
catch{
}
if(clampedSec>0||Number(vid.currentTime)>0.05){
if(typeof vid.readyState==="number"&&vid.readyState<1&&clampedSec>0){this._pendingSeekSec=clampedSec;}
try{
if(typeof vid.currentTime==="number"||vid.currentTime===undefined)vid.currentTime=clampedSec;
}
catch{
}
}
else{this._pendingSeekSec=null;}
try{
const p=vid.play?.();
if(p&&typeof p.catch==="function"){
p.catch(()=>{
if(this._videoEl!==vid)return;
if(this._nativeAudioActive||!vid.muted){
this._fallbackToWebAudioVO(vid);
try{
const retry=vid.play?.();
if(retry&&typeof retry.catch==="function")retry.catch(()=>{
});
}
catch{
}
}
});
}
}
catch{if(this._nativeAudioActive||!vid.muted)this._fallbackToWebAudioVO(vid);}
}
_releaseVideo(){
this._videoToken+=1;this._videoErrored=false;this._pendingSeekSec=null;
if(this._nativeAudioActive){
this._nativeAudioActive=false;
if(!this.audio?.activeVoiceLineId)this.audio?.setVoiceDuckingActive?.(false);
}
if(this._videoEl){
try{this._videoEl.pause?.();this._videoEl.removeAttribute?.("src");this._videoEl.load?.();}
catch{
}
this._videoEl=null;
}
this._scrimEl=null;this._overlayHost=null;
if(this._activeBlobUrl){
try{URL.revokeObjectURL?.(this._activeBlobUrl);}
catch{
}
this._activeBlobUrl=null;
}
}
setPlaybackSpeed(speed=1){
this.playbackSpeed=speed===2?2:1;
if(this._videoEl){
try{this._videoEl.playbackRate=this.playbackSpeed;}
catch{
}
}
const spdBtn=this._hudBar?.querySelector?.("[data-cutscene-speed]");
if(spdBtn){
spdBtn.setAttribute("aria-pressed",this.playbackSpeed===2?"true":"false");
spdBtn.textContent=this.playbackSpeed===2?"2x ON":"2x";
}
if(this.mode==="CUTSCENE"&&this.activeScene&&this._lineTimer){clearTimeout(this._lineTimer);this._lineTimer=null;this._scheduleBeatTimerOnly();}
this.onAction("CUTSCENE_PLAYBACK_SPEED",{
speed:this.playbackSpeed,sceneId:this.activeScene?.id||"SCENE"});
return this.playbackSpeed;
}
advanceBeat(){
if(this.mode!=="CUTSCENE"||!this.activeScene)return;
if(this._lineTimer){clearTimeout(this._lineTimer);this._lineTimer=null;}
this.audio?.stopVoiceLine?.();const lines=this.activeScene?.lines||[];this.lineIndex+=1;
if(this.lineIndex<lines.length){
const seekSec=this.beatStartOffsets[this.lineIndex]??0;this._seekAndPlayVideo(seekSec);this._renderCutsceneLine();this._advanceLineSchedule();this.onAction("CUTSCENE_BEAT_ADVANCE",{
sceneId:this.activeScene?.id||"SCENE",beatIndex:this.lineIndex,totalBeats:lines.length,videoSeekSec:seekSec,});
}
else{this._finishScene(false);}
}
_bindKeyListener(){
this._unbindKeyListener();const win=this.el?.ownerDocument?.defaultView||(typeof window!=="undefined"?window:null);
if(!win?.addEventListener)return;const onKeyDown=(e)=>{
if(this.mode!=="CUTSCENE"||!this.el||this.el.classList.contains("is-hidden"))return;
if(e.code==="Space"||e.key===" "){e.preventDefault?.();this.audio?.playSFX?.("ui_card_select");this.advanceBeat();}
};
win.addEventListener("keydown",onKeyDown);this._keyCleanup=()=>win.removeEventListener("keydown",onKeyDown);
}
_unbindKeyListener(){
if(this._keyCleanup){this._keyCleanup();this._keyCleanup=null;}
}
playCredits({
endingId="ENDING_B",subtitle="THE CYCLE CONTINUES"}
={
}){
this._clearTimers();this._unbindKeyListener();this._releaseVideo();this.mode="CREDITS";this.creditsSpeed=1;this.activeScene={
endingId,subtitle};
if(!this.el)return;this.el.classList.remove("is-hidden");this.audio?.playMusic?.("track_11",{
fadeSec:0.9});const doc=this.el.ownerDocument;this.el.innerHTML="";const wrap=doc.createElement("div");wrap.className="ib-bloodline-blackout ib-credits-screen";wrap.setAttribute("data-credits-screen",endingId);const filigreeHtml=`<div class="ib-filigree-rule" data-filigree-divider style="width:min(480px,74vw);" aria-hidden="true"><span class="ib-filigree-line"></span><span class="ib-pangean-filigree-glyph" aria-hidden="true">──❖──</span><svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none"><path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/></svg><span class="ib-filigree-line is-right"></span></div>`;wrap.innerHTML=`${filigreeHtml}<div class="ib-credits-header"><div class="ib-credits-logo-title">INFINITY BLADE</div><div class="ib-credits-subtitle">${escapeHtml(subtitle)}</div></div><div class="ib-credits-roll-viewport" data-credits-viewport><div class="ib-credits-roll-track" data-credits-track style="animation-duration:18s;"><div><strong>CREATED BY</strong> — ChAIR Entertainment &amp; Epic Games (2010)</div><div><strong>DIRECTOR &amp; CREATIVE DESIGN</strong> — Donald Mustard</div><div><strong>LEAD PROGRAMMING</strong> — Geremy Mustard, Scott K. Bowen</div><div><strong>ART DIRECTION</strong> — Adam Ford</div><div><strong>ORIGINAL MUSIC &amp; AUDIO</strong> — Josh Aker</div><div><strong>LORE &amp; THE AWAKENING</strong> — Brandon Sanderson</div><div><strong>PANGEAN DIALOGUE &amp; WORLD</strong> — Temple of Lantimor Archive</div></div></div>${filigreeHtml}`;const actionsBar=doc.createElement("div");
actionsBar.className="ib-credits-actions";
actionsBar.setAttribute("data-credits-actions","true");const ffBtn=doc.createElement("button");ffBtn.type="button";ffBtn.className="ib-btn ib-btn-cyan";ffBtn.setAttribute("data-credits-ff","true");ffBtn.textContent="2x FAST-FORWARD";ffBtn.addEventListener("click",()=>{
this.audio?.playSFX?.("ui_tab_switch");this.creditsSpeed=this.creditsSpeed===2?1:2;const track=wrap.querySelector("[data-credits-track]");
if(track){
track.classList.toggle("is-fast-forward",this.creditsSpeed===2);
track.style.animationDuration=this.creditsSpeed===2?"9s":"18s";
}
ffBtn.classList.toggle("ib-btn-gold",this.creditsSpeed===2);ffBtn.textContent=this.creditsSpeed===2?"2x FAST-FORWARD: ON":"2x FAST-FORWARD";this.onAction("CREDITS_FAST_FORWARD",{
speed:this.creditsSpeed,endingId});
});const contBtn=doc.createElement("button");contBtn.type="button";contBtn.className="ib-btn ib-btn-gold";contBtn.setAttribute("data-credits-continue","true");contBtn.textContent=endingId==="ENDING_C"?"PROCEED TO POST-GAME / NEWGAME+ >":"CONTINUE BLOODLINE >";contBtn.addEventListener("click",()=>{
this.audio?.playSFX?.("ui_engage_duel");this.hide();this.onAction("CREDITS_COMPLETE",{
endingId});
});const titleBtn=doc.createElement("button");titleBtn.type="button";titleBtn.className="ib-btn";titleBtn.setAttribute("data-credits-title","true");titleBtn.textContent="RETURN TO TITLE";titleBtn.addEventListener("click",()=>{
this.audio?.playSFX?.("ui_back");this.hide();this.onAction("CREDITS_RETURN_TO_TITLE",{
endingId});this.onAction("RETURN_TO_TITLE",{
from:"CREDITS",endingId});
});
actionsBar.append(ffBtn,contBtn,titleBtn);wrap.appendChild(actionsBar);this.el.appendChild(wrap);
}
_armVideoSafetyFallback(extraWaitMs=6000){
if(this._videoSafetyTimer)clearTimeout(this._videoSafetyTimer);
const spd=Math.max(1,this.playbackSpeed||1);
const vid=this._videoEl;
const curSec=Number(vid?.currentTime)||this.beatStartOffsets[this.lineIndex]||0;
const totalSec=Math.max(this.totalPlannedDurationSec||3.0,Number.isFinite(vid?.duration)&&vid.duration>0?vid.duration:0);
const remMs=Math.max(500,Math.round(((totalSec-curSec)*1000)/spd))+Math.max(1000,extraWaitMs);
this._videoSafetyTimer=setTimeout(()=>{
this._videoSafetyTimer=null;
if(this.mode!=="CUTSCENE"||!this.activeScene)return;
const lines=this.activeScene.lines||[];const cur=lines[this.lineIndex];
if(cur&&Array.isArray(cur.choices)&&cur.choices.length>0)return;
this._completeAfterActiveWebAudioVO();
},remMs);
}
_isWebAudioVoStillSpeaking(expectedVoiceId=null){
const a=this.audio;
if(!a||this._nativeAudioActive)return false;
if(expectedVoiceId&&a.activeVoiceLineId&&a.activeVoiceLineId!==expectedVoiceId)return false;
return Boolean(a.activeVoiceLineId&&a._activeVoiceSrc);
}
_completeAfterActiveWebAudioVO(maxWaitMs=2600){
if(this._voTailTimer){clearTimeout(this._voTailTimer);this._voTailTimer=null;}
if(!this._isWebAudioVoStillSpeaking()){this._finishScene(false);return;}
const deadline=Date.now()+maxWaitMs;
const poll=()=>{
this._voTailTimer=null;
if(this.mode!=="CUTSCENE"||!this.activeScene)return;
if(!this._isWebAudioVoStillSpeaking()||Date.now()>=deadline){this._finishScene(false);return;}
this._voTailTimer=setTimeout(poll,55);
};
this._voTailTimer=setTimeout(poll,55);
}
_advanceToNextBeatAuto(expectedIdx){
if(this.mode!=="CUTSCENE"||!this.activeScene||this.lineIndex!==expectedIdx)return;
const lines=this.activeScene.lines||[];const line=lines[expectedIdx];
if(line?.voiceId&&this._isWebAudioVoStillSpeaking(line.voiceId)){
const deadline=Date.now()+2400;
const waitVo=()=>{
this._voTailTimer=null;
if(this.mode!=="CUTSCENE"||!this.activeScene||this.lineIndex!==expectedIdx)return;
if(!this._isWebAudioVoStillSpeaking(line.voiceId)||Date.now()>=deadline){
this.lineIndex+=1;
if(this.lineIndex<lines.length){this._renderCutsceneLine();this._advanceLineSchedule();}
else{this._tryFinishSceneRespectingVideo();}
return;
}
this._voTailTimer=setTimeout(waitVo,55);
};
if(this._voTailTimer)clearTimeout(this._voTailTimer);
this._voTailTimer=setTimeout(waitVo,55);
return;
}
this.lineIndex+=1;
if(this.lineIndex<lines.length){this._renderCutsceneLine();this._advanceLineSchedule();}
else{this._tryFinishSceneRespectingVideo();}
}
_tryFinishSceneRespectingVideo(){
if(this.mode!=="CUTSCENE"||!this.activeScene)return;
const vid=this._videoEl;
if(this._isVideoClockSyncSupported(vid)){
const hasDur=Number.isFinite(vid.duration)&&vid.duration>0;
const nearEnd=Boolean(vid.ended||(hasDur&&Number(vid.currentTime)>=vid.duration-0.08));
if(!nearEnd){
this._armVideoSafetyFallback(6000);
return;
}
}
this._completeAfterActiveWebAudioVO();
}
_onVideoTimeUpdate(vid){
const lines=this.activeScene?.lines||[];const curLine=lines[this.lineIndex];
if(!curLine||(Array.isArray(curLine.choices)&&curLine.choices.length>0))return;
const curSec=Number(vid.currentTime)||0;
if(this.lineIndex+1<lines.length){
const nextOff=this.beatStartOffsets[this.lineIndex+1]??Infinity;
if(curSec>=nextOff-0.02){
if(!this._nativeAudioActive&&curLine.voiceId){
const minVoEnd=(this.beatStartOffsets[this.lineIndex]||0)+(VOICE_LINES?.[curLine.voiceId]?.durationSec??curLine.durationSec??2.0)+CUTSCENE_VO_TAIL_MARGIN_SEC;
if(curSec<minVoEnd||this._isWebAudioVoStillSpeaking(curLine.voiceId))return;
}
if(this._lineTimer){clearTimeout(this._lineTimer);this._lineTimer=null;}
this._pausedBeatRemainMs=null;
this._advanceToNextBeatAuto(this.lineIndex);
}
else if(!this._lineTimer&&Number(vid.readyState)>=3&&!vid.paused){
this._scheduleBeatTimerOnly();
}
}
else if(vid.ended||(Number.isFinite(vid.duration)&&vid.duration>0&&curSec>=vid.duration-0.08)){
if(this._lineTimer){clearTimeout(this._lineTimer);this._lineTimer=null;}
this._completeAfterActiveWebAudioVO();
}
}
_computeEffectiveBeatDurationSec(line){
const rawSec=Number(line?.durationSec)||2.8;
if(this._nativeAudioActive||!line?.voiceId)return rawSec;
const voDur=Number(VOICE_LINES?.[line.voiceId]?.durationSec)||0;
return voDur>0?Math.max(rawSec,voDur+CUTSCENE_VO_TAIL_MARGIN_SEC):rawSec;
}
_scheduleBeatTimerOnly(){
const lines=this.activeScene?.lines||[];const line=lines[this.lineIndex];
if(!line||Array.isArray(line.choices))return;
if(this._lineTimer){clearTimeout(this._lineTimer);this._lineTimer=null;}
const spd=Math.max(1,this.playbackSpeed||1);
const effBeatSec=this._computeEffectiveBeatDurationSec(line);
let durMs=Math.max(300,Math.round((effBeatSec*1000)/spd));
const vid=this._videoEl;
if(this._isVideoClockSyncSupported(vid)){
if(Number(vid.readyState)<3||vid.paused===true){
this._videoBuffering=true;
if(this._pausedBeatRemainMs===null)this._pausedBeatRemainMs=durMs;
this._armVideoSafetyFallback(6000);
return;
}
if(this._pausedBeatRemainMs!==null){
durMs=Math.max(80,Math.round(this._pausedBeatRemainMs));
this._pausedBeatRemainMs=null;
}
else if(this._nativeAudioActive&&Number(vid.currentTime)>0){
const targetEndSec=this.lineIndex+1<lines.length?(this.beatStartOffsets[this.lineIndex+1]??(this.beatStartOffsets[this.lineIndex]+effBeatSec)):Math.max(this.totalPlannedDurationSec,Number.isFinite(vid.duration)&&vid.duration>0?vid.duration:0);
durMs=Math.max(80,Math.round(((targetEndSec-Number(vid.currentTime))*1000)/spd));
}
}
const scheduledIdx=this.lineIndex;
this._beatDeadlineMs=Date.now()+durMs;
this._lineTimer=setTimeout(()=>{
this._lineTimer=null;this._pausedBeatRemainMs=null;
if(this._isVideoClockSyncSupported(this._videoEl)){
const v=this._videoEl;
if(Number(v.readyState)<3||v.paused===true){
this._videoBuffering=true;this._pausedBeatRemainMs=120;this._armVideoSafetyFallback(6000);
return;
}
if(this._nativeAudioActive&&scheduledIdx+1<lines.length){
const nextOff=this.beatStartOffsets[scheduledIdx+1]??0;
if(Number(v.currentTime)+0.05<nextOff){
const catchupMs=Math.max(60,Math.round(((nextOff-Number(v.currentTime))*1000)/Math.max(1,this.playbackSpeed||1)));
this._beatDeadlineMs=Date.now()+catchupMs;
this._lineTimer=setTimeout(()=>this._advanceToNextBeatAuto(scheduledIdx),catchupMs);
return;
}
}
}
this._advanceToNextBeatAuto(scheduledIdx);
},durMs);
}
_advanceLineSchedule(){
const lines=this.activeScene?.lines||[];
if(this.lineIndex>=lines.length){
this._tryFinishSceneRespectingVideo();
return;
}
this._pausedBeatRemainMs=null;
const line=lines[this.lineIndex];
if(this._nativeAudioActive&&this.syncAudioState()){
}
else if(line.voiceId){
const effSec=this._computeEffectiveBeatDurationSec(line);
this.audio?.playVoiceLine?.(line.voiceId,{
durationHintSec:effSec});
}
this._scheduleBeatTimerOnly();
}
_resolveChapterPlate(){
const sc=this.activeScene;
if(!sc||sc.chapterTitle===null)return null;const canonicalId=resolveCinemaVideoSceneId(sc.id)||sc.id;const catScene=canonicalId&&CUTSCENES?CUTSCENES[canonicalId]:null;const fallback=canonicalId?CANONICAL_CHAPTER_PLATES[canonicalId]:null;const chapterTitle=sc.chapterTitle!==undefined?sc.chapterTitle:(catScene?.chapterTitle??fallback?.chapterTitle??"");const chapterSubtitle=sc.chapterSubtitle!==undefined?sc.chapterSubtitle:(catScene?.chapterSubtitle??fallback?.chapterSubtitle??"");
return chapterTitle||chapterSubtitle?{
chapterTitle,chapterSubtitle}
:null;
}
_renderCutsceneLine(){
if(!this.el)return;
if(!this._overlayHost)this._mountCinemaStage();const host=this._overlayHost||this.el;const doc=this.el.ownerDocument;const baseLine=(this.activeScene?.lines||[])[this.lineIndex]||{
pangean:"",english:""};const vSubs=this._nativeAudioActive?VEO_CINEMA_SUBTITLES[resolveCinemaVideoSceneId(this.activeScene?.id)]:null;const vSub=vSubs?vSubs[this.lineIndex]:null;const line=vSub?{...baseLine,speaker:"",pangean:"",english:vSub.e?(vSub.s?`${vSub.s}: ${vSub.e}`:vSub.e):""}:baseLine;host.innerHTML="";const catcher=doc.createElement("div");
catcher.className="ib-interactive";
catcher.style.cssText="position:absolute;inset:0;z-index:20;pointer-events:auto;";
catcher.addEventListener("pointerdown",()=>this._revealSkipPill());const topNotchWrap=doc.createElement("div");
topNotchWrap.className="ib-exp-top-center";
topNotchWrap.style.zIndex="26";
topNotchWrap.innerHTML=`<div class="ib-top-sword-notch" aria-hidden="true"><svg viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2f8ff" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="19" x2="22" y2="4"/><line x1="7" y1="14" x2="11" y2="18"/><line x1="22" y1="19" x2="6" y2="4"/><line x1="21" y1="14" x2="17" y2="18"/></svg></div>`;let chapterPlate=null;
if(this.lineIndex===0){
const plateMeta=this._resolveChapterPlate();
if(plateMeta){
chapterPlate=doc.createElement("div");
chapterPlate.className="ib-chapter-plate";
chapterPlate.setAttribute("aria-hidden","true");
if(plateMeta.chapterTitle){
const titleEl=doc.createElement("div");
titleEl.className="ib-chapter-title";
titleEl.textContent=plateMeta.chapterTitle;
chapterPlate.appendChild(titleEl);
}
const ruleEl=doc.createElement("div");
ruleEl.className="ib-chapter-rule";
ruleEl.innerHTML=`<svg class="ib-chapter-rule-diamond" viewBox="0 0 16 10" fill="none"><path d="M1 5 L8 1 L15 5 L8 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.34)"/></svg><span class="ib-chapter-rule-line"></span>`;
chapterPlate.appendChild(ruleEl);
if(plateMeta.chapterSubtitle){
const subEl=doc.createElement("div");
subEl.className="ib-chapter-subtitle";
subEl.textContent=plateMeta.chapterSubtitle;
chapterPlate.appendChild(subEl);
}
}
}
const makeFiligreeRule=()=>{
const rule=doc.createElement("div");
rule.className="ib-filigree-rule";
rule.setAttribute("aria-hidden","true");
rule.innerHTML=`<span class="ib-filigree-line"></span><svg class="ib-filigree-diamond" viewBox="0 0 20 10" fill="none"><path d="M2 5 L10 1 L18 5 L10 9 Z" stroke="#eec462" stroke-width="1.2" fill="rgba(107,228,255,0.32)"/></svg><span class="ib-filigree-line is-right"></span>`;
return rule;
};const botBar=doc.createElement("div");
botBar.className="ib-letterbox-bottom ib-subtitle-ribbon";
botBar.setAttribute("data-subtitle-ribbon","true");
botBar.style.zIndex="24";
if(line.pangean||line.english){
botBar.appendChild(makeFiligreeRule());
if(line.pangean){
const pEl=doc.createElement("div");
pEl.className="ib-subtitle-pangean";
pEl.textContent=line.speaker?`${line.speaker}: "${line.pangean}"`:`"${line.pangean}"`;
botBar.appendChild(pEl);
}
const eEl=doc.createElement("div");
eEl.className="ib-subtitle-text";
eEl.textContent=line.english||line.pangean||"";
botBar.appendChild(eEl);
botBar.appendChild(makeFiligreeRule());
}
else{
botBar.style.background="transparent";const eEl=doc.createElement("div");
eEl.className="ib-subtitle-text";
eEl.textContent="";
botBar.appendChild(eEl);
}
const totalBeats=Math.max(1,(this.activeScene?.lines||[]).length);const beatNum=Math.min(totalBeats,this.lineIndex+1);const hudBar=doc.createElement("div");
hudBar.className=`ib-cutscene-hud-bar${this.skipVisible ? " is-revealed" : ""}`;
hudBar.setAttribute("data-cutscene-hud-bar","true");const beatBadge=doc.createElement("span");
beatBadge.className="ib-cutscene-beat-pill";
beatBadge.setAttribute("data-cutscene-beat",`${beatNum}/${totalBeats}`);
beatBadge.textContent=`Beat ${beatNum} / ${totalBeats}`;const makeSep=()=>{
const s=doc.createElement("span");
s.className="ib-cutscene-hud-sep";
s.setAttribute("aria-hidden","true");
s.textContent="•";
return s;
};const nextBtn=doc.createElement("button");nextBtn.type="button";nextBtn.className="ib-cutscene-next-btn";nextBtn.setAttribute("data-cutscene-next","true");nextBtn.title="Advance Beat (Tap / Space)";nextBtn.textContent="Tap/Space Next";nextBtn.addEventListener("click",(e)=>{e.stopPropagation();this.audio?.playSFX?.("ui_card_select");this.advanceBeat();});const speedBtn=doc.createElement("button");speedBtn.type="button";speedBtn.className="ib-cutscene-next-btn";speedBtn.setAttribute("data-cutscene-speed","true");speedBtn.setAttribute("aria-pressed",this.playbackSpeed===2?"true":"false");speedBtn.title="Toggle 2x Cutscene Speed";speedBtn.textContent=this.playbackSpeed===2?"2x ON":"2x";speedBtn.addEventListener("click",(e)=>{
e.stopPropagation();this.audio?.playSFX?.("ui_tab_switch");this.setPlaybackSpeed(this.playbackSpeed===2?1:2);
});const ffBtn=doc.createElement("button");ffBtn.type="button";ffBtn.className=`ib-cutscene-ff-btn${this.skipVisible ? " is-revealed" : ""}`;ffBtn.setAttribute("data-cutscene-skip","true");ffBtn.title="Skip Cutscene";ffBtn.innerHTML=`<span class="ib-skip-hold-fill" data-skip-hold-fill style="width:0%"></span><span class="ib-skip-label">Skip &gt;&gt;</span>`;const holdFill=ffBtn.querySelector("[data-skip-hold-fill]");const clearHold=()=>{
if(this._holdTimer){clearTimeout(this._holdTimer);this._holdTimer=null;}
if(holdFill)holdFill.style.width="0%";
};ffBtn.addEventListener("pointerdown",(e)=>{
e.stopPropagation();
if(holdFill)holdFill.style.width="100%";
if(this._holdTimer)clearTimeout(this._holdTimer);this._holdTimer=setTimeout(()=>{this._holdTimer=null;this.audio?.playSFX?.("ui_modal_close");this._finishScene(true);},420);
});ffBtn.addEventListener("pointerup",clearHold);ffBtn.addEventListener("pointercancel",clearHold);ffBtn.addEventListener("click",(e)=>{
e.stopPropagation();
clearHold();this.audio?.playSFX?.("ui_modal_close");this._finishScene(true);
});this._ffBtn=ffBtn;this._hudBar=hudBar;
hudBar.append(beatBadge,makeSep(),nextBtn,makeSep(),speedBtn,makeSep(),ffBtn);
if(chapterPlate)host.append(catcher,topNotchWrap,chapterPlate,botBar,hudBar);
else host.append(catcher,topNotchWrap,botBar,hudBar);
if(Array.isArray(line.choices)&&line.choices.length>0){
const choiceWrap=doc.createElement("div");
choiceWrap.className="ib-cutscene-choice-overlay ib-interactive";
choiceWrap.setAttribute("data-cutscene-choice-bar","true");
choiceWrap.style.cssText="position:absolute;inset:0;z-index:27;display:flex;align-items:center;justify-content:center;gap:24px;pointer-events:auto;";
for(const ch of line.choices){
const isJoin=ch.id==="CHOICE_JOIN_RAIDRIAR"||ch.outcome==="ENDING_A";const btn=doc.createElement("button");btn.type="button";btn.className=isJoin?"ib-btn ib-btn-cyan":"ib-btn ib-btn-gold";btn.setAttribute("data-cutscene-choice",ch.id);btn.textContent=isJoin?"JOIN THE GOD KING":"RECLAIM SWORD";btn.addEventListener("click",(e)=>{
e.stopPropagation();this.audio?.playSFX?.("ui_engage_duel");this.hide();this.onAction("CUTSCENE_CHOICE",{
choiceId:ch.id,outcome:ch.outcome});this.onAction(isJoin?"THRONE_CHOICE_JOIN":"THRONE_CHOICE_FIGHT",{
choiceId:ch.id});
});
choiceWrap.appendChild(btn);
}
host.appendChild(choiceWrap);
}
}
_revealSkipPill(){
this.skipVisible=true;this._hudBar?.classList?.add("is-revealed");
if(this._ffBtn)this._ffBtn.classList.add("is-revealed");
else this._renderCutsceneLine();
if(this._skipHideTimer)clearTimeout(this._skipHideTimer);this._skipHideTimer=setTimeout(()=>{
this.skipVisible=false;
if(this.mode==="CUTSCENE"&&this.el&&!this.el.classList.contains("is-hidden")){
this._hudBar?.classList?.remove("is-revealed");this._ffBtn?.classList?.remove("is-revealed");
}
},2500);
}
_finishScene(skipped){
const sceneId=this.activeScene?.id||"SCENE";this.hide();this.onAction("CUTSCENE_COMPLETE",{
sceneId,skipped});
}
hide(){
this._clearTimers();this._unbindKeyListener();this._releaseVideo();this.audio?.stopVoiceLine?.();
if(this.el)this.el.classList.add("is-hidden");
}
_clearTimers(){
if(this._lineTimer)clearTimeout(this._lineTimer);
if(this._skipHideTimer)clearTimeout(this._skipHideTimer);
if(this._holdTimer)clearTimeout(this._holdTimer);
if(this._videoSafetyTimer)clearTimeout(this._videoSafetyTimer);
if(this._voTailTimer)clearTimeout(this._voTailTimer);
this._lineTimer=null;this._skipHideTimer=null;this._holdTimer=null;this._videoSafetyTimer=null;this._voTailTimer=null;this._pausedBeatRemainMs=null;
}
destroy(){
this._clearTimers();this._unbindKeyListener();this._releaseVideo();this.el?.remove();this.el=null;
}
}
function escapeHtml(str){return String(str??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
