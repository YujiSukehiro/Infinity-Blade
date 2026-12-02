import {CASTLE_NODES,computeExplorationPanDeltaFromSwipe} from "../data/castle_graph.js";
export const EXPLORATION_PAN_DRAG_THRESHOLD_PX=9;
export const EXPLORATION_ROUTE_THEMES=Object.freeze({BOSS:Object.freeze({category:"BOSS",icon:"⚔️",kicker:"BOSS",cls:"is-route-boss"}),OBELISK:Object.freeze({category:"OBELISK",icon:"⛩️",kicker:"OBELISK",cls:"is-route-obelisk"}),ELEVATOR:Object.freeze({category:"ELEVATOR",icon:"🛗",kicker:"ELEVATOR",cls:"is-route-elevator"}),PATH:Object.freeze({category:"PATH",icon:"◈",kicker:"ROUTE",cls:"is-route-path"}),});
const BOSS_DESTINATION_NODES=new Set(["NODE_00","NODE_11","NODE_15","NODE_16","NODE_17","NODE_18"]);
export function resolveExplorationRouteMeta(pathItem={}){const targetId=String(pathItem.targetNodeId||pathItem.id||"").toUpperCase();
const explicitCat=String(pathItem.category||pathItem.iconCategory||"").toUpperCase();
let catKey="PATH";
if(explicitCat&&EXPLORATION_ROUTE_THEMES[explicitCat]){catKey=explicitCat;
}else if(BOSS_DESTINATION_NODES.has(targetId)){catKey="BOSS";
}else if(targetId==="NODE_14A"){catKey="OBELISK";
}else if(targetId==="NODE_09"){catKey="ELEVATOR";
}
const theme=EXPLORATION_ROUTE_THEMES[catKey];
const nodeDef=CASTLE_NODES?.[targetId]||null;
const destinationTitle=pathItem.destinationTitle||pathItem.roomTitle||nodeDef?.name||"";
const lockHint=pathItem.lockHint||"";
return{...theme,targetId,destinationTitle,lockHint,};
}
export class ExplorationHUD{constructor({onAction=()=>{},audio=null}={}){this.onAction=onAction;
this.audio=audio;
this.el=null;
this.panLayer=null;
this.hotspotHost=null;
this.topCenterEl=null;
this.notchBtn=null;
this.hubBtn=null;
this.inspBtn=null;
this.guidedWalkPillEl=null;
this.inspectModalEl=null;
this.inspectOpen=false;
this._panState=null;
this._lastGestureWasDrag=false;
this._suppressClickUntilMs=0;
this._dragClearTimer=null;
this._hotspotMap=new Map();
this._lastHubSig="";
this._lastGuidedSig="";
this._lastInspectSig="";
this._skipNextSyncInRender=false;
this.state={nodeId:"NODE_01",nodeName:"The River & Cobblestone Bridge",gold:0,level:1,unspentStatPoints:0,potions:1,skeletonKeys:0,ownsInfinityBlade:false,isWalkingRail:false,activeVantageId:"entry",activeGuidedPoi:null,vantageTargets:[],pathTargets:[],lootTargets:[],titanPreview:null,};
}
mount(parent){this.el=parent.ownerDocument.createElement("section");
this.el.className="ib-screen ib-exploration-screen is-hidden";
this.el.dataset.screen="EXPLORATION";
this._buildStaticChrome();
parent.appendChild(this.el);
this._render();
return this;
}
_buildStaticChrome(){if(!this.el||this.panLayer)return;
const doc=this.el.ownerDocument;
this.panLayer=doc.createElement("div");
this.panLayer.className="ib-interactive ib-exp-pan-layer";
this.panLayer.setAttribute("data-exp-pan-layer","true");
this.panLayer.style.cssText="position:absolute;inset:0;z-index:1;touch-action:none;";
this._bindPanSurface(this.panLayer,true);
this.el.appendChild(this.panLayer);
this.hotspotHost=doc.createElement("div");
this.hotspotHost.className="ib-exp-hotspot-host";
this.hotspotHost.style.cssText="position:absolute;inset:0;z-index:4;pointer-events:none;";
this.el.appendChild(this.hotspotHost);
this.topCenterEl=doc.createElement("div");
this.topCenterEl.className="ib-exp-top-center";
this.notchBtn=doc.createElement("button");
this.notchBtn.className="ib-top-sword-notch";
this.notchBtn.title="Open Inventory & Character";
this.notchBtn.setAttribute("aria-label","Open Inventory & Character");
this.notchBtn.innerHTML=`<svg viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2f8ff" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="19" x2="22" y2="4"/><line x1="7" y1="14" x2="11" y2="18"/><line x1="22" y1="19" x2="6" y2="4"/><line x1="21" y1="14" x2="17" y2="18"/></svg>`;
this.notchBtn.addEventListener("click",()=>{this.audio?.unlockAudio?.();
this.audio?.playSFX?.("ui_modal_open");
this.onAction("OPEN_CHARACTER_HUB",{});
});
this.topCenterEl.appendChild(this.notchBtn);
this.el.appendChild(this.topCenterEl);
this.hubBtn=doc.createElement("button");
this.hubBtn.className="ib-exp-helmet-hub";
this.hubBtn.style.zIndex="5";
this.hubBtn.setAttribute("aria-label","Open Character Status and Store");
this.hubBtn.addEventListener("click",()=>{this.audio?.unlockAudio?.();
this.audio?.playSFX?.("ui_modal_open");
this.onAction("OPEN_CHARACTER_HUB",{});
});
this.el.appendChild(this.hubBtn);
this.inspBtn=doc.createElement("button");
this.inspBtn.className="ib-inspect-btn";
this.inspBtn.style.zIndex="6";
this.inspBtn.title="Tap to Toggle Info";
this.inspBtn.setAttribute("aria-label","Toggle Area Info");
this.inspBtn.setAttribute("aria-pressed","false");
this.inspBtn.textContent="!";
this.inspBtn.addEventListener("click",()=>{this.audio?.unlockAudio?.();
this.inspectOpen=!this.inspectOpen;
this.audio?.playSFX?.(this.inspectOpen?"ui_modal_open":"ui_modal_close");
this._render();
});
this.el.appendChild(this.inspBtn);
this.guidedWalkPillEl=doc.createElement("div");
this.guidedWalkPillEl.className="ib-guided-walk-pill is-hidden";
this.guidedWalkPillEl.setAttribute("data-guided-walk-pill","true");
this.guidedWalkPillEl.setAttribute("role","button");
this.guidedWalkPillEl.setAttribute("tabindex","0");
this.guidedWalkPillEl.setAttribute("aria-label","Arrive Immediately at Point of Interest");
this.guidedWalkPillEl.style.zIndex="6";
this._bindPanSurface(this.guidedWalkPillEl,false);
this.guidedWalkPillEl.addEventListener("click",(e)=>{if(this._shouldSuppressHotspotClick(e))return;
if(!this.state.activeGuidedPoi)return;
this.audio?.unlockAudio?.();
this.audio?.playSFX?.("ui_tab_switch");
this.onAction("COMPLETE_GUIDED_WALK",{targetId:this.state.activeGuidedPoi.id,category:this.state.activeGuidedPoi.category,});
});
this.el.appendChild(this.guidedWalkPillEl);
}
show(){if(!this.el)return;
this.el.classList.remove("is-hidden");
this._render();
}
hide(){this.inspectOpen=false;
this._panState=null;
this._lastGestureWasDrag=false;
this._suppressClickUntilMs=0;
if(this.inspectModalEl){this.inspectModalEl.remove();
this.inspectModalEl=null;
this._lastInspectSig="";
}
if(this.inspBtn){this.inspBtn.setAttribute("aria-pressed","false");
}
if(this.el)this.el.classList.add("is-hidden");
}
update(patch={}){Object.assign(this.state,patch);
if(this.el&&!this.el.classList.contains("is-hidden")){const structureChanged=this._syncDOM();
if(structureChanged&&this._render!==ExplorationHUD.prototype._render){this._skipNextSyncInRender=true;
this._render();
}
}
}
_render(){if(!this.el)return false;
if(!this.panLayer)this._buildStaticChrome();
if(this._skipNextSyncInRender){this._skipNextSyncInRender=false;
return true;
}
return this._syncDOM();
}
_syncDOM(){if(!this.el||!this.hotspotHost)return false;
const doc=this.el.ownerDocument;
let structureChanged=false;
const goldNum=Number(this.state.gold||0);
const lvlNum=Number(this.state.level||1);
const spNum=Number(this.state.unspentStatPoints||0);
const hubSig=`${goldNum}|${lvlNum}|${spNum}`;
if(this.hubBtn&&this._lastHubSig!==hubSig){this._lastHubSig=hubSig;
const spHtml=spNum>0?`<span class="ib-exp-sp-badge">+${spNum} SP</span>`:"";
this.hubBtn.innerHTML=`<span style="font-family:var(--ib-font-display);font-weight:900;font-size:0.86rem;color:#fff;"><span style="color:#eac15a;">$</span>${goldNum.toLocaleString()} <span style="color:var(--ib-text-silver);font-size:0.74rem;">• LVL ${lvlNum}</span></span>${spHtml}`;
}
const walking=Boolean(this.state.isWalkingRail);
const guidedPoi=this.state.activeGuidedPoi||null;
const win=doc?.defaultView||globalThis.window||null;
const vpW=Math.max(320,Number(win?.innerWidth||this.el?.clientWidth||932));
const vpH=Math.max(240,Number(win?.innerHeight||this.el?.clientHeight||430));
const isCompactVp=vpH<=395||vpW<=720;
const pxToPctW=(px)=>(px / vpW)*100;
const pxToPctH=(px)=>(px / vpH)*100;
const placedHotspotBoxes=[{x:50.0,y:pxToPctH(22),halfW:pxToPctW(40),halfH:pxToPctH(24),staticChrome:true},{x:100.0-pxToPctW(96),y:pxToPctH(26),halfW:pxToPctW(98),halfH:pxToPctH(26),staticChrome:true},{x:100.0-pxToPctW(42),y:100.0-pxToPctH(40),halfW:pxToPctW(44),halfH:pxToPctH(40),staticChrome:true},];
if(guidedPoi){placedHotspotBoxes.push({x:50.0,y:100.0-pxToPctH(26),halfW:pxToPctW(126),halfH:pxToPctH(22),staticChrome:true,});
}
const collidesWithPlaced=(cx,cy,halfW,halfH)=>{for(const b of placedHotspotBoxes){if(Math.abs(cx-b.x)<halfW+b.halfW&&Math.abs(cy-b.y)<halfH+b.halfH){return true;
}
}
return false;
};
const resolveNonOverlappingPct=(rawX,rawY,halfW,halfH)=>{const minX=Math.max(14,halfW+1.5);
const maxX=Math.min(86,98.5-halfW);
const minY=Math.max(16,halfH+2.0);
const maxY=Math.min(85,98.0-halfH);
const clampX=(v)=>(minX<=maxX?Math.max(minX,Math.min(maxX,v)):50);
const clampY=(v)=>(minY<=maxY?Math.max(minY,Math.min(maxY,v)):50);
let x=clampX(clampSafeX(rawX));
let y=clampY(clampSafeY(rawY));
const origX=x;
const origY=y;
for(let pass=0;pass<10;pass+=1){let moved=false;
for(const b of placedHotspotBoxes){const minDx=halfW+b.halfW;
const minDy=halfH+b.halfH;
const dx=x-b.x;
const dy=y-b.y;
if(Math.abs(dx)<minDx&&Math.abs(dy)<minDy){const overlapX=minDx-Math.abs(dx);
const overlapY=minDy-Math.abs(dy);
if(overlapY<=overlapX*0.78){const dirY=dy===0?(y<=50?1:-1):(dy>0?1:-1);
y=clampY(y+dirY*(overlapY+1.2));
}else{const dirX=dx===0?(placedHotspotBoxes.length%2===0?-1:1):(dx>0?1:-1);
x=clampX(x+dirX*(overlapX+1.6));
if(Math.abs(x-b.x)<minDx){y=clampY(y+(y>=52?-1:1)*(overlapY+1.6));
}
}
moved=true;
}
}
if(!moved)break;
}
if(collidesWithPlaced(x,y,halfW,halfH)){let bestCandidate=null;
let bestDist2=Infinity;
for(let gy=minY;gy<=maxY+0.01;gy+=4.5){for(let gx=minX;gx<=maxX+0.01;gx+=5.5){const cx=clampX(gx);
const cy=clampY(gy);
if(!collidesWithPlaced(cx,cy,halfW,halfH)){const d2=(cx-origX)*(cx-origX)+(cy-origY)*(cy-origY)*1.15;
if(d2<bestDist2){bestDist2=d2;
bestCandidate={x:cx,y:cy};
}
}
}
}
if(bestCandidate){x=bestCandidate.x;
y=bestCandidate.y;
}
}
placedHotspotBoxes.push({x,y,halfW,halfH});
return{x:+x.toFixed(2),y:+y.toFixed(2)};
};
const engageHalfW=pxToPctW(isCompactVp?82:92);
const engageHalfH=pxToPctH(isCompactVp?48:56);
const routeHalfW=pxToPctW(isCompactVp?92:104);
const routeHalfH=pxToPctH(isCompactVp?44:52);
const vantageHalfW=pxToPctW(isCompactVp?72:82);
const vantageHalfH=pxToPctH(isCompactVp?29:34);
const lootHalfW=pxToPctW(isCompactVp?80:92);
const lootHalfH=pxToPctH(isCompactVp?18:21);
const diegeticHalfW=pxToPctW(22);
const diegeticHalfH=pxToPctH(22);
const diegeticChestHalfW=pxToPctW(isCompactVp?66:74);
const diegeticChestHalfH=pxToPctH(isCompactVp?16:19);
const resolveDiegetic3DPct=(rawX,rawY,halfW,halfH,edgeMinX=4.0,edgeMaxX=96.0,edgeMinY=6.0,edgeMaxY=94.0)=>{const minX=Math.max(edgeMinX,halfW+1.0);
const maxX=Math.min(edgeMaxX,99.0-halfW);
const minY=Math.max(edgeMinY,halfH+1.5);
const maxY=Math.min(edgeMaxY,98.5-halfH);
const clampX=(v)=>(minX<=maxX?Math.max(minX,Math.min(maxX,v)):50);
const clampY=(v)=>(minY<=maxY?Math.max(minY,Math.min(maxY,v)):50);
let x=clampX(Number(rawX)*100);
let y=clampY(Number(rawY)*100);
for(let pass=0;pass<6;pass+=1){let moved=false;
for(const b of placedHotspotBoxes){const minDx=halfW+b.halfW;
const minDy=halfH+b.halfH;
const dx=x-b.x;
const dy=y-b.y;
if(Math.abs(dx)<minDx&&Math.abs(dy)<minDy){const overlapX=minDx-Math.abs(dx);
const overlapY=minDy-Math.abs(dy);
if(overlapY<=overlapX){const dirY=dy===0?(y<=50?1:-1):(dy>0?1:-1);
y=clampY(y+dirY*(overlapY+0.8));
}else{const dirX=dx===0?1:(dx>0?1:-1);
x=clampX(x+dirX*(overlapX+0.8));
}
moved=true;
}
}
if(!moved)break;
}
placedHotspotBoxes.push({x,y,halfW,halfH});
return{x:+x.toFixed(2),y:+y.toFixed(2)};
};
const tp=this.state.titanPreview;
const isEngageGuidedDest=Boolean(guidedPoi&&guidedPoi.category==="DUEL");
const engageVisible=Boolean(tp&&(!walking||isEngageGuidedDest)&&tp.inFront!==false);
const preplacedEngage=engageVisible
?(()=>{const{x:tx,y:ty}=resolveNonOverlappingPct(tp.screenX??0.52,tp.screenY??0.48,engageHalfW,engageHalfH
);
return{tx,ty};
})()
:null;
const activeKeys=new Set();
const paths=this.state.pathTargets||[];
for(let i=0;i<paths.length;i+=1){const path=paths[i];
if(!path||path.inFront===false)continue;
const targetId=path.targetNodeId||path.id||"";
const isRouteGuidedDest=Boolean(guidedPoi&&guidedPoi.category==="ROUTE"&&guidedPoi.id===targetId);
if(walking&&!isRouteGuidedDest)continue;
const routeMeta=resolveExplorationRouteMeta(path);
const baseKey=`path:${targetId || i}`;
const key=activeKeys.has(baseKey)?`${baseKey}#${i}`:baseKey;
activeKeys.add(key);
const{x:px,y:py}=resolveNonOverlappingPct(path.screenX??0.5,path.screenY??0.52,routeHalfW,routeHalfH
);
const displayLabel=path.label||routeMeta.destinationTitle||"ADVANCE";
const contentSig=`${routeMeta.cls}|${routeMeta.category}|${routeMeta.icon}|${routeMeta.kicker}|${displayLabel}|${routeMeta.lockHint || ""}|${targetId}|${isRouteGuidedDest ? 1 : 0}`;
let entry=this._hotspotMap.get(key);
if(!entry){const node=doc.createElement("div");
node.setAttribute("role","button");
node.setAttribute("tabindex","0");
node.style.zIndex="4";
node.style.pointerEvents="auto";
entry={el:node,contentSig:"",leftCss:"",topCss:"",data:null};
this._bindPanSurface(node,false);
node.addEventListener("click",(e)=>{if(this._shouldSuppressHotspotClick(e))return;
const cur=entry.data;
if(!cur)return;
this.audio?.unlockAudio?.();
if(cur.isRouteGuidedDest){this.audio?.playSFX?.("ui_tab_switch");
this.onAction("COMPLETE_GUIDED_WALK",{targetId:cur.targetId,category:"ROUTE"});
return;
}
this.audio?.playSFX?.("ui_card_select",{pan:((cur.path.screenX??0.5)-0.5)*1.4});
this.onAction("SELECT_PATH_NODE",{targetNodeId:cur.targetId,category:cur.routeMeta.category,poiGuided:true,});
});
this.hotspotHost.appendChild(node);
this._hotspotMap.set(key,entry);
structureChanged=true;
}
entry.data={path,routeMeta,targetId,isRouteGuidedDest};
if(entry.contentSig!==contentSig){entry.contentSig=contentSig;
entry.el.className=`ib-world-node ${routeMeta.cls}${isRouteGuidedDest ? " is-guided-destination" : ""}`;
entry.el.setAttribute("data-nav-target",targetId);
entry.el.setAttribute("data-route-category",routeMeta.category);
entry.el.setAttribute("data-hotspot-kind","path");
entry.el.setAttribute("data-world-poi","ROUTE");
entry.el.setAttribute("data-hotspot-id",targetId);
entry.el.setAttribute("aria-label",displayLabel);
const lockHintHtml=routeMeta.lockHint
?`<div class="ib-route-lock-hint">${escapeHtml(routeMeta.lockHint)}</div>`
:"";
entry.el.innerHTML=`<div class="ib-blue-path-ring ib-diamond-medallion ${routeMeta.cls}"><span class="ib-diamond-medallion-inner" aria-hidden="true">${routeMeta.icon}</span></div><div class="ib-path-plate ib-route-plate ${routeMeta.cls}"><div class="ib-route-kicker">${routeMeta.icon} ${escapeHtml(routeMeta.kicker)}</div><div class="ib-route-title">${escapeHtml(displayLabel)}</div>${lockHintHtml}</div>`;
}
const leftCss=`${px}%`;
const topCss=`${py}%`;
if(entry.leftCss!==leftCss){entry.leftCss=leftCss;
entry.el.style.left=leftCss;
}
if(entry.topCss!==topCss){entry.topCss=topCss;
entry.el.style.top=topCss;
}
}
const vantages=this.state.vantageTargets||[];
for(let i=0;i<vantages.length;i+=1){const vp=vantages[i];
if(!vp||vp.inFront===false)continue;
const vantageId=String(vp.id||`vp_${i}`);
const isVantageGuidedDest=Boolean(guidedPoi&&guidedPoi.category==="VANTAGE"&&guidedPoi.id===vantageId);
if(walking&&!isVantageGuidedDest)continue;
const baseKey=`vantage:${vantageId}`;
const key=activeKeys.has(baseKey)?`${baseKey}#${i}`:baseKey;
activeKeys.add(key);
const{x:vx,y:vy}=resolveNonOverlappingPct(vp.screenX??0.28,vp.screenY??0.62,vantageHalfW,vantageHalfH
);
const vantageLabel=vp.label||"Vantage Point";
const kickerLabel=vp.isEntryReturn?"RETURN":"VANTAGE";
const contentSig=`${vantageId}|${kickerLabel}|${vantageLabel}|${isVantageGuidedDest ? 1 : 0}`;
let entry=this._hotspotMap.get(key);
if(!entry){const vpNode=doc.createElement("div");
vpNode.setAttribute("role","button");
vpNode.setAttribute("tabindex","0");
vpNode.style.zIndex="4";
vpNode.style.pointerEvents="auto";
entry={el:vpNode,contentSig:"",leftCss:"",topCss:"",data:null};
this._bindPanSurface(vpNode,false);
vpNode.addEventListener("click",(e)=>{if(this._shouldSuppressHotspotClick(e))return;
const cur=entry.data;
if(!cur)return;
this.audio?.unlockAudio?.();
if(cur.isVantageGuidedDest){this.audio?.playSFX?.("ui_tab_switch");
this.onAction("COMPLETE_GUIDED_WALK",{targetId:cur.vantageId,category:"VANTAGE"});
return;
}
this.audio?.playSFX?.("ui_card_select",{pan:((cur.vp.screenX??0.5)-0.5)*1.3});
this.onAction("SELECT_VANTAGE_POI",{vantageId:cur.vantageId,label:cur.vantageLabel,});
});
this.hotspotHost.appendChild(vpNode);
this._hotspotMap.set(key,entry);
structureChanged=true;
}
entry.data={vp,vantageId,vantageLabel,isVantageGuidedDest};
if(entry.contentSig!==contentSig){entry.contentSig=contentSig;
entry.el.className=`ib-world-node is-vantage-poi${vp.isEntryReturn ? " is-entry-return" : ""}${isVantageGuidedDest ? " is-guided-destination" : ""}`;
entry.el.setAttribute("data-hotspot-kind","vantage");
entry.el.setAttribute("data-vantage-id",vantageId);
entry.el.setAttribute("data-world-poi","VANTAGE");
entry.el.setAttribute("data-hotspot-id",vantageId);
entry.el.setAttribute("aria-label",`Walk to ${vantageLabel}`);
entry.el.innerHTML=`<div class="ib-vantage-ring"><span class="ib-vantage-glyph" aria-hidden="true">❖</span></div><div class="ib-vantage-plate"><span class="ib-vantage-kicker">${escapeHtml(kickerLabel)}</span><span class="ib-vantage-title">${escapeHtml(vantageLabel)}</span></div>`;
}
const leftCss=`${vx}%`;
const topCss=`${vy}%`;
if(entry.leftCss!==leftCss){entry.leftCss=leftCss;
entry.el.style.left=leftCss;
}
if(entry.topCss!==topCss){entry.topCss=topCss;
entry.el.style.top=topCss;
}
}
const loots=this.state.lootTargets||[];
for(let i=0;i<loots.length;i+=1){const loot=loots[i];
if(!loot||loot.inFront===false)continue;
const lootId=String(loot.id||i);
const baseKey=`loot:${lootId}`;
const key=activeKeys.has(baseKey)?`${baseKey}#${i}`:baseKey;
activeKeys.add(key);
const isDiegeticPickup=Boolean(loot.diegetic3D);
const isDiegeticChest=Boolean(loot.diegetic3DChest);
const{x:lx,y:ly}=isDiegeticPickup
?resolveDiegetic3DPct(loot.screenX??0.5,loot.screenY??0.65,diegeticHalfW,diegeticHalfH,4.0,96.0,6.0,94.0)
:isDiegeticChest
?resolveDiegetic3DPct(loot.screenX??0.5,loot.screenY??0.68,diegeticChestHalfW,diegeticChestHalfH,8.0,92.0,10.0,90.0)
:resolveNonOverlappingPct(loot.screenX??0.3,loot.screenY??0.72,lootHalfW,lootHalfH
);
const isLootGuidedDest=Boolean(guidedPoi&&guidedPoi.category==="LOOT"&&guidedPoi.id===lootId);
const isOrnateChest=
loot.kind==="chest"&&
Boolean(loot.chestType==="ornate"||
loot.chestType==="guarded_ornate"||
loot.requiresKey||
/ORNATE|RELIQUARY|LOCKED/i.test(String(loot.label||""))
);
const isKeyLocked=Boolean(loot.locked||
(loot.requiresKey&&Number(this.state.skeletonKeys??0)<=0)
);
let badgeText="";
if(loot.kind==="chest"){if(isOrnateChest){badgeText=isKeyLocked
?`🗝️ ${loot.label || "LOCKED ORNATE CHEST"}`
:`🗝️ ${loot.label || "ORNATE CHEST"}`;
}else{badgeText=`✦ ${loot.label || "OPEN CHEST"}`;
}
}else if(loot.kind==="key"){badgeText=`🗝️ ${loot.label || "SKELETON KEY"}`;
}else if(loot.kind==="potion"){badgeText=`✦ ${loot.label || "HEALTH VIAL"}`;
}else if(loot.kind==="obelisk"){badgeText=this.state.ownsInfinityBlade
?"⛩️ INSERT THE INFINITY BLADE"
:"⛩️ ANCIENT OBELISK SLOT";
}else{badgeText=`✦ ${loot.label || "GOLD BAG"}`;
}
const contentSig=`${loot.kind || "loot"}|${loot.id || ""}|${isOrnateChest ? 1 : 0}|${isKeyLocked ? 1 : 0}|${isDiegeticPickup ? 1 : 0}|${isDiegeticChest ? 1 : 0}|${badgeText}|${isLootGuidedDest ? 1 : 0}`;
let entry=this._hotspotMap.get(key);
if(!entry){const itemEl=doc.createElement("div");
itemEl.className="ib-world-node";
itemEl.setAttribute("role","button");
itemEl.setAttribute("tabindex","0");
itemEl.style.zIndex="4";
itemEl.style.pointerEvents="auto";
const badge=doc.createElement("div");
itemEl.appendChild(badge);
entry={el:itemEl,badge,contentSig:"",leftCss:"",topCss:"",data:null};
this._bindPanSurface(itemEl,false);
itemEl.addEventListener("click",(e)=>{if(this._shouldSuppressHotspotClick(e))return;
const cur=entry.data;
if(!cur)return;
this.audio?.unlockAudio?.();
if(cur.isLootGuidedDest){this.audio?.playSFX?.("ui_tab_switch");
this.onAction("COMPLETE_GUIDED_WALK",{targetId:cur.loot.id,category:"LOOT"});
return;
}
const pan=((cur.loot.screenX??0.5)-0.5)*1.5;
if(cur.loot.kind==="chest"&&cur.isKeyLocked){this.audio?.playSFX?.("magic_fizzle",{pan});
this.onAction("LOCKED_CHEST_PROMPT",{lootId:cur.loot.id,message:cur.loot.lockMessage||"REQUIRES SKELETON KEY",});
this.onAction("COLLECT_WORLD_LOOT",{lootId:cur.loot.id,kind:cur.loot.kind,poiGuided:true,});
return;
}
const sfxMap={gold:"loot_gold",chest:"loot_chest",key:"ui_mastered",potion:"loot_potion",obelisk:"ui_equip_weapon"};
this.audio?.playSFX?.(sfxMap[cur.loot.kind]||"loot_gold",{pan});
this.onAction("COLLECT_WORLD_LOOT",{lootId:cur.loot.id,kind:cur.loot.kind,poiGuided:true,});
});
this.hotspotHost.appendChild(itemEl);
this._hotspotMap.set(key,entry);
structureChanged=true;
}
entry.data={loot,isKeyLocked,isLootGuidedDest};
if(entry.contentSig!==contentSig){entry.contentSig=contentSig;
entry.el.className=`ib-world-node${isDiegeticPickup ? " is-diegetic-loot-node" : ""}${isLootGuidedDest ? " is-guided-destination" : ""}`;
entry.el.setAttribute("data-hotspot-kind",String(loot.kind||"loot"));
entry.el.setAttribute("data-loot-id",String(loot.id||""));
entry.el.setAttribute("data-world-poi","LOOT");
entry.el.setAttribute("data-hotspot-id",String(loot.id||""));
entry.el.setAttribute("aria-label",badgeText);
const badge=entry.badge;
badge.className="ib-loot-target";
badge.style.borderColor="";
badge.style.color="";
if(isDiegeticPickup){const kindCls=loot.kind==="potion"?"is-kind-potion":loot.kind==="key"?"is-kind-key":"is-kind-gold";
badge.classList.add("is-diegetic-pickup",kindCls);
const sparkGlyph=loot.kind==="key"?"🗝️":"✦";
const whisperText=loot.label||(loot.kind==="potion"?"HEALTH VIAL":loot.kind==="key"?"SKELETON KEY":"GOLD");
badge.innerHTML=`<span class="ib-diegetic-spark" aria-hidden="true">${sparkGlyph}</span><span class="ib-diegetic-whisper">${escapeHtml(whisperText)}</span>`;
}else{if(isDiegeticChest)badge.classList.add("is-diegetic-chest");
if(loot.kind==="chest"&&isOrnateChest){badge.classList.add("is-ornate-chest");
if(isKeyLocked)badge.classList.add("is-locked-chest");
}else if(loot.kind==="key"){badge.classList.add("is-ornate-chest");
}else if(loot.kind==="potion"){badge.style.borderColor="#ff7a8a";
badge.style.color="#ffb8c2";
}else if(loot.kind==="obelisk"){badge.style.borderColor="var(--ib-shield-cyan)";
badge.style.color="var(--ib-shield-soft)";
}
badge.textContent=badgeText;
}
}
const leftCss=`${lx}%`;
const topCss=`${ly}%`;
if(entry.leftCss!==leftCss){entry.leftCss=leftCss;
entry.el.style.left=leftCss;
}
if(entry.topCss!==topCss){entry.topCss=topCss;
entry.el.style.top=topCss;
}
}
if(engageVisible){const key=`engage:${String(tp.id || "titan")}`;
activeKeys.add(key);
const tx=preplacedEngage?preplacedEngage.tx:clampSafeX(tp.screenX??0.52);
const ty=preplacedEngage?preplacedEngage.ty:clampSafeY(tp.screenY??0.48);
const contentSig=`${tp.id || ""}|${tp.name || ""}|${tp.level ?? ""}|${isEngageGuidedDest ? 1 : 0}`;
let entry=this._hotspotMap.get(key);
if(!entry){const engageNode=doc.createElement("div");
engageNode.className="ib-world-node";
engageNode.setAttribute("data-hotspot-kind","engage");
engageNode.setAttribute("role","button");
engageNode.setAttribute("tabindex","0");
engageNode.style.zIndex="5";
engageNode.style.pointerEvents="auto";
entry={el:engageNode,contentSig:"",leftCss:"",topCss:"",data:null};
this._bindPanSurface(engageNode,false);
engageNode.addEventListener("click",(e)=>{if(this._shouldSuppressHotspotClick(e))return;
const cur=entry.data;
if(!cur)return;
this.audio?.unlockAudio?.();
if(cur.isEngageGuidedDest){this.audio?.playSFX?.("ui_tab_switch");
this.onAction("COMPLETE_GUIDED_WALK",{targetId:cur.tp.id,category:"DUEL"});
return;
}
this.audio?.playSFX?.("ui_engage_duel",{pan:((cur.tp.screenX??0.5)-0.5)*1.2});
this.onAction("ENGAGE_TITAN",{titanId:cur.tp.id,poiGuided:true});
});
this.hotspotHost.appendChild(engageNode);
this._hotspotMap.set(key,entry);
structureChanged=true;
}
entry.data={tp,isEngageGuidedDest};
if(entry.contentSig!==contentSig){entry.contentSig=contentSig;
entry.el.className=`ib-world-node${isEngageGuidedDest ? " is-guided-destination" : ""}`;
entry.el.setAttribute("data-world-poi","DUEL");
entry.el.setAttribute("data-hotspot-id",String(tp.id||"titan"));
entry.el.setAttribute("aria-label",`Challenge ${tp.name} Level ${tp.level}`);
entry.el.innerHTML=`<div class="ib-engage-reticle" title="Engage Titan"><svg viewBox="0 0 40 40" width="38" height="38" fill="none" stroke-linecap="round"><circle cx="20" cy="20" r="16" stroke="rgba(255,214,132,0.55)" stroke-width="1.2" stroke-dasharray="5 4" /><line x1="10" y1="30" x2="30" y2="10" stroke="#fff6ec" stroke-width="2.8" /><line x1="11" y1="23" x2="17" y2="29" stroke="#ffd27d" stroke-width="2.4" /><line x1="30" y1="30" x2="10" y2="10" stroke="#fff6ec" stroke-width="2.8" /><line x1="29" y1="23" x2="23" y2="29" stroke="#ffd27d" stroke-width="2.4" /></svg></div><div class="ib-engage-plate">${escapeHtml(tp.name)} • LVL ${tp.level}</div>`;
}
const leftCss=`${tx}%`;
const topCss=`${ty}%`;
if(entry.leftCss!==leftCss){entry.leftCss=leftCss;
entry.el.style.left=leftCss;
}
if(entry.topCss!==topCss){entry.topCss=topCss;
entry.el.style.top=topCss;
}
}
if(this.guidedWalkPillEl){if(guidedPoi){const pct=Math.max(0,Math.min(100,Math.round((Number(guidedPoi.progress)||0)*100)));
const guidedSig=`${guidedPoi.category || ""}|${guidedPoi.id || ""}|${guidedPoi.label || ""}|${pct}`;
if(this.guidedWalkPillEl.classList.contains("is-hidden")){this.guidedWalkPillEl.classList.remove("is-hidden");
}
if(this._lastGuidedSig!==guidedSig){this._lastGuidedSig=guidedSig;
this.guidedWalkPillEl.innerHTML=`<span class="ib-guided-walk-copy">❖ ${escapeHtml(String(guidedPoi.label || "ADVANCING").toUpperCase())} <span class="ib-guided-walk-sub">• TAP TO ARRIVE</span></span><span class="ib-guided-walk-bar"><span class="ib-guided-walk-fill" style="width:${pct}%;"></span></span>`;
}
}else if(!this.guidedWalkPillEl.classList.contains("is-hidden")){this.guidedWalkPillEl.classList.add("is-hidden");
this._lastGuidedSig="";
}
}
for(const[oldKey,oldEntry]of this._hotspotMap.entries()){if(!activeKeys.has(oldKey)){oldEntry.el.remove();
this._hotspotMap.delete(oldKey);
structureChanged=true;
}
}
if(this.inspBtn){this.inspBtn.setAttribute("aria-pressed",this.inspectOpen?"true":"false");
}
if(this.inspectOpen){const inspectSig=tp
?`tp:${tp.id}|${tp.name}|${tp.level}|${tp.hp}|${tp.attackElement}|${(tp.resistances || []).join(",")}|${(tp.immunities || []).join(",")}`
:`room:${this.state.nodeName || this.state.nodeId}`;
if(!this.inspectModalEl){this.inspectModalEl=doc.createElement("div");
this.inspectModalEl.className="ib-panel ib-panel-gold ib-inspect-modal";
this.inspectModalEl.style.zIndex="7";
this.el.appendChild(this.inspectModalEl);
this._lastInspectSig="";
structureChanged=true;
}
if(this._lastInspectSig!==inspectSig){this._lastInspectSig=inspectSig;
if(tp){const resStr=(tp.resistances||[]).length?tp.resistances.join(", ").toUpperCase():"NONE";
const immStr=(tp.immunities||[]).length?tp.immunities.join(", ").toUpperCase():"NONE";
this.inspectModalEl.innerHTML=`<div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid rgba(238,196,98,0.4);padding-bottom:6px;margin-bottom:8px;"><strong style="font-family:var(--ib-font-display);color:var(--ib-gold-bright);font-size:0.98rem;">${escapeHtml(tp.name)}</strong><span style="color:var(--ib-shield-soft);font-weight:800;font-size:0.84rem;">LVL ${tp.level}</span></div><div style="display:grid;gap:5px;font-size:0.8rem;"><div style="display:flex;justify-content:space-between;"><span>HEALTH:</span><strong style="color:#ff6e6e;">${Number(tp.hp || 0).toLocaleString()} HP</strong></div><div style="display:flex;justify-content:space-between;"><span>ELEMENTAL ATK:</span><strong style="color:var(--ib-shield-soft);">${escapeHtml((tp.attackElement || "PHYSICAL").toUpperCase())}</strong></div><div style="display:flex;justify-content:space-between;"><span>RESIST (0.5x):</span><strong style="color:#ffb36b;">${escapeHtml(resStr)}</strong></div><div style="display:flex;justify-content:space-between;"><span>IMMUNE (0.0x):</span><strong style="color:#ff5c5c;">${escapeHtml(immStr)}</strong></div></div>`;
}else{this.inspectModalEl.innerHTML=`<div style="font-family:var(--ib-font-display);color:var(--ib-gold-bright);font-size:0.9rem;margin-bottom:4px;">${escapeHtml(this.state.nodeName || this.state.nodeId)}</div><div style="font-size:0.78rem;color:var(--ib-text-silver);">Drag across screen to look around for hidden Gold Bags, Health Vials, and Treasure Chests.</div>`;
}
}
}else if(this.inspectModalEl){this.inspectModalEl.remove();
this.inspectModalEl=null;
this._lastInspectSig="";
structureChanged=true;
}
return structureChanged;
}
_shouldSuppressHotspotClick(e){if(this._panState?.isDragging){e?.preventDefault?.();
e?.stopPropagation?.();
return true;
}
if(this._lastGestureWasDrag||Date.now()<(this._suppressClickUntilMs||0)){this._lastGestureWasDrag=false;
this._suppressClickUntilMs=0;
if(this._dragClearTimer){clearTimeout(this._dragClearTimer);
this._dragClearTimer=null;
}
e?.preventDefault?.();
e?.stopPropagation?.();
return true;
}
return false;
}
_bindPanSurface(surfaceEl,isBackgroundPanLayer=false){surfaceEl.addEventListener("pointerdown",(e)=>{if(e._ibExpPanHandled)return;
if(typeof e.button==="number"&&e.button!==0)return;
e._ibExpPanHandled=true;
const pid=e.pointerId??1;
const cx=Number(e.clientX??0);
const cy=Number(e.clientY??0);
this._panState={pointerId:pid,startX:cx,startY:cy,lastX:cx,lastY:cy,travelPx:0,isDragging:false,isBackgroundPanLayer,surfaceEl,};
this._lastGestureWasDrag=false;
this._suppressClickUntilMs=0;
try{surfaceEl.setPointerCapture?.(pid);
}catch{}
});
surfaceEl.addEventListener("pointermove",(e)=>{if(e._ibExpPanHandled||!this._panState)return;
if(e.pointerId!==undefined&&
this._panState.pointerId!==undefined&&
e.pointerId!==this._panState.pointerId
){return;
}
e._ibExpPanHandled=true;
const cx=Number(e.clientX??this._panState.lastX);
const cy=Number(e.clientY??this._panState.lastY);
const stepDx=cx-this._panState.lastX;
const stepDy=cy-this._panState.lastY;
this._panState.lastX=cx;
this._panState.lastY=cy;
this._panState.travelPx+=Math.hypot(stepDx,stepDy);
const distFromOrigin=Math.hypot(cx-this._panState.startX,cy-this._panState.startY);
let emitDx=stepDx;
let emitDy=stepDy;
if(!this._panState.isDragging&&
(this._panState.travelPx>=EXPLORATION_PAN_DRAG_THRESHOLD_PX||
distFromOrigin>=EXPLORATION_PAN_DRAG_THRESHOLD_PX)
){this._panState.isDragging=true;
this._lastGestureWasDrag=true;
this._suppressClickUntilMs=Date.now()+360;
if(!this._panState.isBackgroundPanLayer){emitDx=cx-this._panState.startX;
emitDy=cy-this._panState.startY;
}
}
if(this._panState.isDragging||this._panState.isBackgroundPanLayer){if(emitDx!==0||emitDy!==0){const{deltaYawDeg,deltaPitchDeg}=computeExplorationPanDeltaFromSwipe(emitDx,emitDy);
this.onAction("PAN_EXPLORATION_CAMERA",{deltaYawDeg,deltaPitchDeg,rawDxPx:emitDx,rawDyPx:emitDy,isDragging:this._panState.isDragging,});
}
}
});
const endGesture=(e)=>{if(e?._ibExpPanHandled||!this._panState)return;
if(e)e._ibExpPanHandled=true;
const wasDrag=Boolean(this._panState.isDragging);
const wasBgPan=Boolean(this._panState.isBackgroundPanLayer);
const startX=this._panState.startX;
const startY=this._panState.startY;
const pid=this._panState.pointerId;
const capEl=this._panState.surfaceEl;
this._panState=null;
try{capEl?.releasePointerCapture?.(pid);
}catch{}
if(wasDrag){this._lastGestureWasDrag=true;
this._suppressClickUntilMs=Date.now()+320;
e?.preventDefault?.();
e?.stopPropagation?.();
if(this._dragClearTimer)clearTimeout(this._dragClearTimer);
const timer=setTimeout(()=>{this._lastGestureWasDrag=false;
},320);
timer?.unref?.();
this._dragClearTimer=timer;
}else if(wasBgPan&&e?.type==="pointerup"){this.audio?.unlockAudio?.();
this.onAction("TAP_EXPLORATION_VIEWPORT",{clientX:Number(e.clientX??startX),clientY:Number(e.clientY??startY),});
}
};
surfaceEl.addEventListener("pointerup",endGesture);
surfaceEl.addEventListener("pointercancel",endGesture);
}
destroy(){if(this._dragClearTimer){clearTimeout(this._dragClearTimer);
this._dragClearTimer=null;
}
this._panState=null;
this._hotspotMap.clear();
this.el?.remove();
this.el=null;
this.panLayer=null;
this.hotspotHost=null;
this.topCenterEl=null;
this.notchBtn=null;
this.hubBtn=null;
this.inspBtn=null;
this.guidedWalkPillEl=null;
this.inspectModalEl=null;
}
}
function clampSafeX(norm){return Math.max(16,Math.min(82,Number(norm)*100));
}
function clampSafeY(norm){return Math.max(18,Math.min(80,Number(norm)*100));
}
function escapeHtml(str){return String(str??"")
.replace(/&/g,"&amp;")
.replace(/</g,"&lt;")
.replace(/>/g,"&gt;");
}
