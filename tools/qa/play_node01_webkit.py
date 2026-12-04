#!/usr/bin/env python3
"""Play Ebbsworn from the title screen through the prologue and the early climb in headless WebKit, like a person on a phone.

    <python with playwright> tools/qa/play_node01_webkit.py [--port N] [--out DIR] [--max-min 12] [--until node01|node02|node04]
                                                           [--goal-fights NODE_01,NODE_02,NODE_03B,NODE_04] [--max-losses 3]
                                                           [--store-after NODE_02] [--query fresh=1]

Serves public/ on 127.0.0.1 only (ephemeral port unless --port), opens an iPhone 14 Pro Max landscape viewport
(932 x 430 CSS px at 3x, touch, iOS Safari UA) and drives the game only through the screen: taps on visible buttons
and pointer swipes on the canvas. In a fight it reads the on-screen telegraph label ("SWIPE <arrow>", "DODGE!",
"BLOCK / DODGE") for *what* to do, and the foe's wind-up progress (what a player sees of the swing coming) for *when*:
the parry swipe is released inside the late-wind-up parry window instead of the moment the label appears.
It holds the shield / a dodge chevron for the other prompts, swipes to attack while the foe is open, and taps through
blade locks. The first cutscene is watched for a while (beats must advance), later ones are skipped with Skip.
Combat state is only read, never written.

Climb (--until node04, or --goal-fights): the fights in --goal-fights are fought in order, honestly (the bot only reacts
to what is on screen; it can lose). After a node's fight is won it takes the route whose target is the next goal node
(data-nav-target on the route marker), else any route. A lost fight (DEFEAT / the flood scene) is retried by playing on
from wherever the game puts the player, up to --max-losses losses per node, then the run stops. After the fight in
--store-after is won it opens the inventory / store once, buys the dearest item it can afford, equips it, returns.

Each run writes to its own folder <out>/<YYYYmmdd-HHMMSS>/: report.json (timeline, combat event counts and outcome
per fight, every cutscene with how it was presented / skipped / what followed, the store visit, frame-time stats per
phase, console errors, page errors, failed requests, the reason it stopped) and a screenshot at every state change
(phase, UI screen, cutscene, fight start / end, store actions). Exit 0 when the goal was reached and no page error was
thrown: node01 = the NODE_01 fight was won; node02 = NODE_02 was entered after winning NODE_01; node04 = every
--goal-fights fight was won.
"""
import argparse
import functools
import http.server
import json
import math
import random
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"
UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
      "Version/18.0 Mobile/15E148 Safari/604.1")
ARROWS = {"→": (1, 0), "↗": (1, -1), "↑": (0, -1), "↖": (-1, -1), "←": (-1, 0), "↙": (-1, 1), "↓": (0, 1), "↘": (1, 1)}
# buttons a player presses to move the story on, in order of preference
ADVANCE = ["CONTINUE", "SAVE & NEXT EBB", "NEXT EBB", "BEGIN", "RISE", "ENTER", "OK", "CLOSE", "DONE", "TAP TO CONTINUE", "RESTART BATTLE", "< RETURN", "RETURN"]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.send_response(204)
        self.end_headers()


SNAP_JS = r"""() => {
  const g = window.__EB_GAME__ || window.ebGame;
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && r.bottom > 0 && r.top < innerHeight; };
  const buttons = [...document.querySelectorAll('button, .eb-btn, [role=button]')].filter(vis).map((e) => {
    const r = e.getBoundingClientRect(); return { t: (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 48), x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  let prompt = null;
  for (const e of document.querySelectorAll('div, span, text')) {
    const t = (e.textContent || '').trim();
    if (t.length > 14 || e.children.length > 0) continue;
    if (/^(SWIPE|DRAG) [→↗↑↖←↙↓↘]$/.test(t) || t === 'DODGE! ◀ ▶' || t === 'BLOCK / DODGE') { if (e.getBoundingClientRect().width > 0) { prompt = t; break; } }
  }
  const f = g && g.combatFSM;
  const routes = [...document.querySelectorAll('[data-world-poi=ROUTE]')].filter(vis).map((e) => { const r = e.getBoundingClientRect();
    return { target: e.getAttribute('data-nav-target'), x: r.x + r.width / 2, y: r.y + r.height / 2, label: (e.getAttribute('aria-label') || '').slice(0, 60) }; });
  return { phase: g ? g.phase : null, node: g && g.slot ? g.slot.currentNodeId : null, buttons, prompt, routes,
    screen: g && g.ui ? (g.ui.activeScreen || null) : null, gold: g && g.slot ? g.slot.gold : null, ebb: g && g.slot ? (g.slot.ebbNumber ?? g.slot.ebb ?? null) : null,
    cutId: g ? ((g.ui && g.ui.cutscenePlayer && g.ui.cutscenePlayer.activeScene && g.ui.cutscenePlayer.activeScene.id) || (g.activeCutsceneCompiled && g.activeCutsceneCompiled.id) || null) : null,
    foeUrl: g && g.sceneActors && g.sceneActors.foe ? (g.sceneActors.foe.url || null) : null, heroUrl: g && g.sceneActors && g.sceneActors.hero ? (g.sceneActors.hero.url || (g.sceneActors.hero._castBody ? 'cast-hero-body' : 'armour-body')) : null,
    fsmState: f ? f.state : null, hp: f && f.player ? [Math.round(f.player.hp), Math.round(f.player.maxHP)] : null,
    foeHp: f && f.foe ? [Math.round(f.foe.hp), Math.round(f.foe.maxHP)] : null,
    events: f && f.eventLog ? f.eventLog.map((e) => [e.type, +(e.battleTimeSec || 0).toFixed(3)]) : [],
    // wind-up timing a player reads off the foe's body; only used to choose *when* to answer the on-screen prompt
    swing: f && f.currentSwing ? { id: f.chainIndex + ':' + (f.currentSwing.moveName || ''), windup: +(f.currentSwing.scaledWindupSec || 0.55).toFixed(3),
      elapsed: +(f.swingElapsedSec || 0).toFixed(3), lead: +(f.currentSwing.lateWindupParryLeadSec || 0.38).toFixed(3) } : null,
    cutBeat: (document.body.innerText.match(/BEAT (\d+) \/ (\d+)/) || []).slice(1).map(Number),
    cine: (() => { const cp = g && g.ui && g.ui.cutscenePlayer; if (!cp || !cp.activeScene) return null; const v = cp._videoEl; const au = cp.audio;
      return { id: cp.activeScene.id || null, video: v ? (v.currentSrc || v.src || '').split('/').slice(-1)[0] : null,
        videoT: v ? +v.currentTime.toFixed(2) : null, videoDur: v && isFinite(v.duration) ? +v.duration.toFixed(2) : null, videoPaused: v ? v.paused : null,
        videoErr: Boolean(cp._videoErrored), nativeAudio: Boolean(cp._nativeAudioActive),
        masterPlaying: au && au.isSceneMasterPlaying ? Boolean(au.isSceneMasterPlaying()) : null,
        masterPos: au && au.getSceneMasterPositionSec ? +(+au.getSceneMasterPositionSec() || 0).toFixed(2) : null,
        ctx: au && au.ctx ? au.ctx.state : null }; })() };
}"""

# non-blocking frame recorder for fights: the bot must keep answering prompts while frames are sampled
FRAMES_START_JS = """(ms) => { const rec = { t: [], done: false }; window.__ebFrameRec = rec; let last = performance.now(); const end = last + ms;
  const step = (now) => { rec.t.push(now - last); last = now; if (now < end) requestAnimationFrame(step); else rec.done = true; };
  requestAnimationFrame(step); return true; }"""
FRAMES_READ_JS = """() => { const r = window.__ebFrameRec; return r ? r.t.slice(1) : []; }"""

FRAMES_JS = """(ms) => new Promise((res) => { const t = []; let last = performance.now(); const end = last + ms;
  const step = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(step); else res(t.slice(1)); };
  requestAnimationFrame(step); })"""


def stats(ts):
    if not ts:
        return None
    s = sorted(ts)
    mean = sum(s) / len(s)
    return {"frames": len(s), "meanMs": round(mean, 2), "p50Ms": round(s[len(s) // 2], 2), "p95Ms": round(s[int(len(s) * 0.95)], 2),
            "maxMs": round(s[-1], 2), "over33Ms": sum(1 for x in s if x > 33.4), "fps": round(1000 / mean, 1)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--out", type=Path, default=ROOT / "build" / "previews" / "playable")
    ap.add_argument("--max-min", type=float, default=12.0)
    ap.add_argument("--watch-first-cutscene-sec", type=float, default=12.0)
    ap.add_argument("--watch-cutscene-sec", type=float, default=4.0, help="watch later cutscenes this long (media check) before Skip")
    ap.add_argument("--query", default="fresh=1")
    ap.add_argument("--until", choices=("node00", "node01", "node02", "node04"), default="node02")
    ap.add_argument("--goal-fights", default=None, help="comma list of nodes whose fights must be won (default for node04: NODE_01,NODE_02,NODE_03B,NODE_04)")
    ap.add_argument("--max-losses", type=int, default=3, help="give up after this many lost fights at one node")
    ap.add_argument("--store-after", default="NODE_02", help="visit the store once after winning this node's fight ('' = never)")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--throw-fight", default="", help="comma list of nodes whose first fight the bot deliberately loses (checks the defeat cutscene and the retry)")
    ap.add_argument("--prologue-parry-goal", type=int, default=10,
                    help="in the prologue, only defend (no counter-attacks) until this many parries landed: two counter hits start the scripted enrage")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    a.out = a.out / time.strftime("%Y%m%d-%H%M%S")
    a.out.mkdir(parents=True, exist_ok=True)
    print(f"run folder: {a.out}", flush=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), functools.partial(Quiet, directory=str(PUBLIC)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    rng = random.Random(a.seed)
    rep = {"url": f"http://127.0.0.1:{port}/?{a.query}", "viewport": "932x430@3x touch, iOS Safari UA", "timeline": [], "fights": [],
           "console": [], "pageErrors": [], "failedRequests": [], "frameStats": {}, "cutscenes": [], "stopReason": None}
    t0 = time.time()

    def log(msg, **kw):
        rep["timeline"].append(dict(t=round(time.time() - t0, 1), msg=msg, **kw))
        print(f"[{time.time() - t0:6.1f}s] {msg} {json.dumps(kw) if kw else ''}", flush=True)

    try:
        with sync_playwright() as p:
            b = p.webkit.launch()
            ctx = b.new_context(viewport={"width": 932, "height": 430}, device_scale_factor=3, is_mobile=True, has_touch=True, user_agent=UA)
            pg = ctx.new_page()
            pg.on("console", lambda m: rep["console"].append(f"[{m.type}] {m.text}"[:400]) if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e: rep["pageErrors"].append(str(e)[:600]))
            pg.on("requestfailed", lambda r: rep["failedRequests"].append(f"{r.url} {r.failure}"[:300]))
            pg.on("response", lambda r: rep["failedRequests"].append(f"{r.status} {r.url}"[:300]) if r.status >= 400 else None)
            pg.goto(rep["url"], wait_until="domcontentloaded")
            shot_n = [0]

            def shot(tag):
                shot_n[0] += 1
                path = a.out / f"{shot_n[0]:02d}_{tag}.png"
                pg.screenshot(path=str(path), scale="css")
                return path.name

            def tap(x, y):
                pg.touchscreen.tap(x, y)

            def swipe(dx, dy, length=170, steps=6):
                n = math.hypot(dx, dy) or 1
                cx, cy = 466 + rng.uniform(-40, 40), 215 + rng.uniform(-30, 30)
                x0, y0 = cx - dx / n * length / 2, cy - dy / n * length / 2
                pg.mouse.move(x0, y0)
                pg.mouse.down()
                for k in range(1, steps + 1):
                    pg.mouse.move(x0 + dx / n * length * k / steps, y0 + dy / n * length * k / steps)
                    pg.wait_for_timeout(14)
                pg.mouse.up()

            def hold(x, y, ms):
                pg.mouse.move(x, y)
                pg.mouse.down()
                pg.wait_for_timeout(ms)
                pg.mouse.up()

            def click_text(snap, *names):
                for nm in names:
                    for bt in snap["buttons"]:
                        if bt["t"].upper().startswith(nm):
                            tap(bt["x"], bt["y"])
                            return bt["t"]
                return None

            # ---- title
            pg.wait_for_function("() => [...document.querySelectorAll('span')].some((s) => s.textContent.includes('TAP SCREEN TO START'))", timeout=120000)
            log("title shown")
            shot("title")
            r = pg.evaluate("() => { const s = [...document.querySelectorAll('span')].find((x) => x.textContent.includes('TAP SCREEN TO START')); const b = s.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }")
            tap(466, 200)                                      # a person taps the middle of the screen first
            pg.wait_for_timeout(800)
            if "SOLO CAMPAIGN" not in json.dumps(pg.evaluate(SNAP_JS)["buttons"]):
                log("tapping the middle of the title screen did nothing; tapping the TAP SCREEN TO START text itself")
                tap(*r)
                pg.wait_for_timeout(800)
            snap = pg.evaluate(SNAP_JS)
            if not click_text(snap, "SOLO CAMPAIGN", "CONTINUE EBB"):
                rep["stopReason"] = "no campaign button on the title screen"
                return 1
            log("campaign started")

            goals = [x.strip() for x in (a.goal_fights or ("NODE_01,NODE_02,NODE_03B,NODE_04" if a.until == "node04" else "")).split(",") if x.strip()]
            rep["goalFights"] = goals
            rep["losses"], rep["store"] = {}, None
            last_phase, last_state, fight, cut_seen, cut_started = None, None, None, 0, None
            last_attack, acted_prompt, prompt_since = 0.0, None, 0.0
            node01_won, goal, won_nodes, goals_won = False, None, set(), []
            store_done = not a.store_after
            deadline = t0 + a.max_min * 60
            idle_since = time.time()
            cur_cut = None
            snap = {}

            def store_visit():
                """Open the inventory / store, buy the dearest affordable item, equip it, return. Screens shot at each step."""
                visit = {"node": snap.get("node"), "goldBefore": snap.get("gold"), "steps": []}
                opener = pg.evaluate("() => { const e = document.querySelector('[aria-label=\"Open Inventory & Character\"], [aria-label=\"Open Inventory and Character\"]'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }")
                if not opener:
                    visit["error"] = "no inventory button"
                    return visit
                tap(*opener)
                pg.wait_for_timeout(1800)
                visit["steps"].append({"opened": pg.evaluate(SNAP_JS)["screen"], "shot": shot("store_open")})
                # show every category (the store opens on the equipped weapon's category)
                allchip = pg.evaluate("""() => { const b = [...document.querySelectorAll('button')].filter((e) => (e.innerText || '').trim() === 'ALL' && e.getBoundingClientRect().width > 0)
                  .sort((x, y) => y.getBoundingClientRect().y - x.getBoundingClientRect().y)[0]; if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""")
                if allchip:
                    tap(*allchip)
                    pg.wait_for_timeout(700)
                # the BUY orb lives in the detail panel of the selected item: pick the dearest affordable unowned
                # card in the carousel (its sub-line reads "$price"), select it, then press its BUY orb
                pick = pg.evaluate("""(gold) => { const cards = [...document.querySelectorAll('.eb-carousel-card')].filter((c) => c.getBoundingClientRect().width > 0);
                  const priced = cards.map((c) => { const m = (c.textContent || '').match(/\\$([\\d,]+)/); return { c, p: m ? +m[1].replace(/,/g, '') : 0 }; })
                    .filter((x) => x.p > 0 && x.p <= gold).sort((a, b) => b.p - a.p);
                  const it = priced[0]; if (!it) return null; it.c.scrollIntoView({ block: 'center' }); const r = it.c.getBoundingClientRect();
                  return { x: r.x + r.width / 2, y: r.y + r.height / 2, price: it.p, name: (it.c.textContent || '').trim().split(/\\s{2,}|\\$/)[0].trim().slice(0, 40) }; }""", snap.get("gold") or 0)
                visit["picked"] = pick
                if pick:
                    tap(pick["x"], pick["y"])
                    pg.wait_for_timeout(900)
                    visit["steps"].append({"selected": pick["name"], "shot": shot("store_selected")})
                    buy = pg.evaluate("""() => { const b = [...document.querySelectorAll('button.is-buy')].find((e) => !e.disabled && e.getBoundingClientRect().width > 0);
                      if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: b.getAttribute('aria-label') }; }""")
                    if buy:
                        tap(buy["x"], buy["y"])
                        pg.wait_for_timeout(1200)
                        visit["bought"] = buy
                        visit["steps"].append({"bought": buy["label"], "shot": shot("store_bought")})
                        nm = (buy["label"] or "").replace("Buy ", "", 1)
                        eq = pg.evaluate("""(nm) => { const e = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '') === 'Equip ' + nm && b.getBoundingClientRect().width > 0);
                          if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""", nm)
                        if eq:
                            tap(*eq)
                            pg.wait_for_timeout(1500)
                            visit["equipped"] = nm
                            visit["steps"].append({"equipped": nm, "shot": shot("store_equipped")})
                if not visit.get("bought"):                # nothing affordable: buy a potion instead, if the flask has room
                    pot = pg.evaluate("""() => { const b = document.querySelector('[data-buy-potion]'); if (!b || b.disabled || !b.getBoundingClientRect().width) return null;
                      b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }""")
                    if pot:
                        tap(*pot)
                        pg.wait_for_timeout(1000)
                        visit["bought"] = {"label": "potion"}
                        visit["steps"].append({"bought": "potion", "shot": shot("store_bought_potion")})
                visit["goldAfter"] = pg.evaluate(SNAP_JS)["gold"]
                visit["steps"].append({"shot": shot("store_before_return")})
                sn = pg.evaluate(SNAP_JS)
                if not click_text(sn, "< RETURN", "RETURN", "CLOSE", "DONE"):
                    pg.keyboard.press("Escape")
                pg.wait_for_timeout(1500)
                visit["returnedTo"] = pg.evaluate(SNAP_JS)["phase"]
                return visit

            while time.time() < deadline:
                snap = pg.evaluate(SNAP_JS)
                ph, node = snap["phase"], snap["node"]
                state = (ph, snap["screen"], snap["cutId"])
                if state != last_state and ph == last_phase and last_state is not None:
                    log(f"screen {last_state[1]} -> {snap['screen']}" + (f" (cutscene {snap['cutId']})" if snap["cutId"] else ""), node=node,
                        buttons=[x["t"] for x in snap["buttons"]][:8], shot=shot(f"{ph}_{snap['screen'] or 'none'}_{node}"))
                last_state = state
                if ph != last_phase:
                    log(f"phase {last_phase} -> {ph}", node=node, screen=snap["screen"], cut=snap["cutId"], buttons=[x["t"] for x in snap["buttons"]][:10], shot=shot(f"{ph}_{node}"))
                    if cur_cut is not None and ph != "CUTSCENE":
                        cur_cut["after"] = {"phase": ph, "node": node, "screen": snap["screen"]}
                        cur_cut = None
                    if last_phase == "COMBAT" and fight:
                        ev = fight["events"]
                        fight["won"] = bool(ev.get("BATTLE_VICTORY") or ev.get("FOE_DEFEATED") or ph in ("VICTORY_SHEATHE", "VICTORY"))
                        fight["end"] = {"phase": ph, "hp": snap["hp"], "foeHp": snap["foeHp"], "screen": [x["t"] for x in snap["buttons"]][:6]}
                        parries = ev.get("PLAYER_PARRY_SUCCESS", 0)
                        fight["parryRate"] = round(parries / max(1, fight["parrySwipes"]), 2)
                        rep["fights"].append(fight)
                        rep["frameStats"][f"combat_{fight['node']}_{fight['attempt']}"] = stats(pg.evaluate(FRAMES_READ_JS))
                        log(f"fight over at {fight['node']}", won=fight["won"], parries=parries, parrySwipes=fight["parrySwipes"], hits=ev.get("PLAYER_HIT", 0),
                            foe=fight.get("foeUrl"), shot=shot(f"fight_end_{fight['node']}_{'won' if fight['won'] else 'lost'}"))
                        if fight["won"]:
                            won_nodes.add(fight["node"])
                            if fight["node"] in goals and fight["node"] not in goals_won:
                                goals_won.append(fight["node"])
                            if not store_done and fight["node"] == a.store_after:
                                store_done = "pending"
                        elif fight["node"] != "NODE_00":
                            rep["losses"][fight["node"]] = rep["losses"].get(fight["node"], 0) + 1
                            won_nodes = set()                  # a lost fight ends the ebb: the climb starts over
                            if rep["losses"][fight["node"]] >= a.max_losses:
                                rep["stopReason"] = f"gave up: lost {fight['node']} {a.max_losses} times"
                                shot("gave_up")
                                break
                        if fight["node"] == "NODE_00" and a.until == "node00":
                            goal = "prologue fight over"
                        if fight["node"] == "NODE_01" and fight["won"]:
                            node01_won = True
                            if a.until == "node01":
                                goal = "NODE_01 fight won"
                        if goals and all(gn in goals_won for gn in goals):
                            goal = "won every goal fight: " + ", ".join(goals)
                    if ph == "COMBAT":
                        fight = {"node": node, "attempt": rep["losses"].get(node, 0) + 1, "foeUrl": snap["foeUrl"], "heroUrl": snap["heroUrl"],
                                 "startHp": snap["hp"], "startFoeHp": snap["foeHp"], "parrySwipes": 0, "dodges": 0, "blocks": 0, "attackSwipes": 0, "events": {}}
                        if node in [x.strip() for x in a.throw_fight.split(",") if x.strip()] and rep["losses"].get(node, 0) == 0:
                            fight["thrown"] = True
                            log(f"throwing the {node} fight on purpose (defeat-path check)")
                        pg.evaluate(FRAMES_START_JS, 2500)
                    if ph == "CUTSCENE":
                        cut_started = time.time()
                        cut_seen += 1
                    if ph == "EXPLORATION":
                        rep["frameStats"].setdefault(f"exploration_{node}", stats(pg.evaluate(FRAMES_JS, 2500)))
                    last_phase = ph
                    idle_since = time.time()
                if node01_won and a.until == "node02" and node == "NODE_02" and ph in ("EXPLORATION", "COMBAT"):
                    goal = f"NODE_01 won, NODE_02 entered ({ph})"
                if goal:
                    pg.wait_for_timeout(2500)
                    shot("goal")
                    rep["stopReason"] = goal
                    break
                if ph == "CUTSCENE":
                    beat = snap["cutBeat"]
                    if cur_cut is None or cur_cut.get("id") != snap["cutId"]:
                        if cur_cut is not None:
                            cur_cut["after"] = {"phase": ph, "node": node, "nextCutscene": snap["cutId"]}
                        cine = snap["cine"] or {}
                        cur_cut = {"n": cut_seen, "id": snap["cutId"], "node": node, "presentation": "video" if cine.get("video") else "in-engine",
                                   "beats": [], "t": round(time.time() - t0, 1), "cine": cine}
                        rep["cutscenes"].append(cur_cut)
                        cut_started = time.time()
                        shot(f"cutscene_{snap['cutId']}")
                    if beat and (not cur_cut["beats"] or cur_cut["beats"][-1] != beat):
                        cur_cut["beats"].append(beat)
                    if snap["cine"]:
                        cur_cut["cine"] = snap["cine"]
                    watch = a.watch_first_cutscene_sec if cut_seen == 1 else a.watch_cutscene_sec
                    if time.time() - cut_started < watch:
                        pg.wait_for_timeout(250)
                        continue
                    cur_cut["skipped"] = True
                    cur_cut["watchedSec"] = round(time.time() - cut_started, 1)
                    log("skip cutscene", scene=snap["cutId"], media=snap["cine"])
                    if not click_text(snap, "SKIP"):
                        tap(466, 215)
                    pg.wait_for_timeout(900)
                    continue
                if ph == "COMBAT":
                    fight["events"] = {}
                    if fight.get("thrown"):
                        for ev, _ in snap["events"]:
                            fight["events"][ev] = fight["events"].get(ev, 0) + 1
                        pg.wait_for_timeout(60)
                        continue
                    for ev, _ in snap["events"]:
                        fight["events"][ev] = fight["events"].get(ev, 0) + 1
                    pr, st, sw = snap["prompt"], snap["fsmState"], snap["swing"]
                    now = time.time()
                    swing_id = sw["id"] + f"@{sw['windup']}" if sw else None
                    if pr:
                        fight["prompts"] = fight.get("prompts", 0) + (1 if swing_id != fight.get("_lastPromptSwing") else 0)
                        fight["_lastPromptSwing"] = swing_id
                    if pr and swing_id and swing_id != fight.get("_lastLoggedSwing"):
                        fight["_lastLoggedSwing"] = swing_id
                        fight.setdefault("promptLog", []).append({"t": round(now - t0, 2), "prompt": pr, "move": sw["id"], "windup": sw["windup"], "lead": sw["lead"], "state": st, "hp": (snap["hp"] or [None])[0], "parries": sum(1 for e, _ in snap["events"] if e == "PLAYER_PARRY_SUCCESS")})
                    if pr and swing_id and swing_id != acted_prompt and st in ("FOE_WINDUP", "FOE_ACTIVE_SWING"):
                        remaining = sw["windup"] - sw["elapsed"] if st == "FOE_WINDUP" else 0.0
                        if pr.startswith(("SWIPE", "DRAG")):
                            # release inside the late wind-up window: remaining <= lead; aim for ~60% into it,
                            # minus the ~0.12 s the swipe gesture itself takes, plus human jitter
                            target = sw["lead"] * 0.55 + 0.12 + rng.uniform(-0.04, 0.04)
                            if remaining > target:
                                pg.wait_for_timeout(min(25, int((remaining - target) * 1000)))
                                continue
                            dx, dy = ARROWS[pr[-1]]
                            swipe(dx, dy, steps=4)
                            fight["parrySwipes"] += 1
                        elif pr == "BLOCK / DODGE":
                            if remaining > 0.45:
                                pg.wait_for_timeout(25)
                                continue
                            hold(466, 388, 750)                           # hold the shield through the blow
                            fight["blocks"] = fight.get("blocks", 0) + 1
                        else:
                            if remaining > 0.32:
                                pg.wait_for_timeout(25)
                                continue
                            hold(49 if rng.random() < 0.5 else 883, 382, 420)
                            fight["dodges"] += 1
                        acted_prompt = swing_id
                        continue
                    if st == "SWORD_CLASH_QTE":
                        tap(466 + rng.uniform(-60, 60), 215 + rng.uniform(-40, 40))
                        pg.wait_for_timeout(60)
                        continue
                    # attack when the foe is open (stunned after a parry) or squaring up; not into a wind-up
                    gap = 0.16 if st in ("BREAK_STUN_WINDOW", "FINISHING_BONUS_PHASE", "STAB_OPPORTUNITY") else 0.5
                    holding_back = node == "NODE_00" and fight["events"].get("PLAYER_PARRY_SUCCESS", 0) < a.prologue_parry_goal
                    if not pr and not holding_back and st in ("BREAK_STUN_WINDOW", "FINISHING_BONUS_PHASE", "STAB_OPPORTUNITY", "NEUTRAL_STANDOFF") and now - last_attack > gap:
                        swipe(*rng.choice(list(ARROWS.values())))
                        fight["attackSwipes"] += 1
                        last_attack = now
                    pg.wait_for_timeout(25)
                    continue
                if ph == "EXPLORATION":
                    if store_done == "pending":
                        rep["store"] = store_visit()
                        log("store visit", **{k: v for k, v in rep["store"].items() if k != "steps"})
                        store_done = True
                        idle_since = time.time()
                        continue
                    # engage the node's fight: tap the foe marker (its label carries the level), else a route forward
                    lvl = [bt for bt in snap["buttons"] if "LVL" in bt["t"].upper() and not bt["t"].lstrip().startswith("$")]
                    marker = pg.evaluate("() => { const e = [...document.querySelectorAll('div, span, button')].find((x) => /\\u2022 LVL \\d+/.test(x.textContent || '') && !/^\\s*\\$/.test(x.textContent || '') && !/^\\s*\\$/.test((x.closest('button, .eb-btn, [role=button]') || {}).textContent || '') && !/^\\s*\\u2022/.test(x.textContent || '') && x.children.length < 3 && x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().width < 400); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.textContent.trim().slice(0, 60)]; }")
                    if time.time() - idle_since > 4:
                        routes = snap["routes"]
                        nxt = next((gn for gn in goals if gn not in goals_won), None)
                        pick = (next((r for r in routes if r["target"] == nxt), None) or next((r for r in routes if r["target"] in goals and r["target"] not in won_nodes), None)
                                or (routes[0] if routes else None))
                        if pick and node in won_nodes:
                            log("tap route", target=pick["target"], label=pick["label"], wanted=nxt)
                            tap(pick["x"], pick["y"])
                        elif marker:
                            log("tap foe marker", label=marker[2])
                            tap(marker[0], marker[1])
                        elif lvl:
                            tap(lvl[0]["x"], lvl[0]["y"])
                        elif pick:
                            log("tap route", target=pick["target"], label=pick["label"], wanted=nxt)
                            tap(pick["x"], pick["y"])
                        idle_since = time.time()
                    pg.wait_for_timeout(300)
                    continue
                # modal / cards / other screens: press the button that moves on
                if time.time() - idle_since > 2.5:
                    pressed = click_text(snap, *ADVANCE)
                    if pressed:
                        log("pressed", button=pressed, screen=snap["screen"])
                    else:
                        tap(466, 215)
                    idle_since = time.time()
                pg.wait_for_timeout(300)
            else:
                rep["stopReason"] = f"time limit ({a.max_min} min) reached in phase {last_phase} at {snap.get('node')}"
                shot("timeout")
            b.close()
    finally:
        srv.shutdown()
        rep["elapsedSec"] = round(time.time() - t0, 1)
        (a.out / "report.json").write_text(json.dumps(rep, indent=1, ensure_ascii=False))
    for f in rep["fights"]:
        f.pop("_lastPromptSwing", None)
    pro = [f for f in rep["fights"] if f["node"] == "NODE_00"]
    rep["prologueParries"] = sum(f["events"].get("PLAYER_PARRY_SUCCESS", 0) for f in pro)
    (a.out / "report.json").write_text(json.dumps(rep, indent=1, ensure_ascii=False))
    ok = bool(rep["stopReason"]) and rep["stopReason"].startswith(("NODE_01", "won every goal fight", "prologue fight over")) and not rep["pageErrors"]
    print(f"{'OK' if ok else 'NOT OK'}: {rep['stopReason']}; {len(rep['pageErrors'])} page errors, "
          f"{sum(1 for c in rep['console'] if c.startswith('[error]'))} console errors")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
