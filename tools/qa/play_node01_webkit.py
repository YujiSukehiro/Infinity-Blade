#!/usr/bin/env python3
"""Play Ebbsworn from the title screen through the prologue and the NODE_01 fight in headless WebKit, like a person on a phone.

    <python with playwright> tools/qa/play_node01_webkit.py [--port N] [--out DIR] [--max-min 12] [--until node01|node02]

Serves public/ on 127.0.0.1 only (ephemeral port unless --port), opens an iPhone 14 Pro Max landscape viewport
(932 x 430 CSS px at 3x, touch, iOS Safari UA) and drives the game only through the screen: taps on visible buttons
and pointer swipes on the canvas. In a fight it reads the on-screen telegraph label ("SWIPE <arrow>", "DODGE!",
"BLOCK / DODGE") for *what* to do, and the foe's wind-up progress (what a player sees of the swing coming) for *when*:
the parry swipe is released inside the late-wind-up parry window instead of the moment the label appears.
It holds the shield / a dodge chevron for the other prompts, swipes to attack while the foe is open, and taps through
blade locks. The first cutscene is watched for a while (beats must advance), later ones are skipped with Skip.
Combat state is only read, never written.

Each run writes to its own folder <out>/<YYYYmmdd-HHMMSS>/: report.json (timeline, combat event counts and outcome
per fight, frame-time stats per phase, console errors, page errors, failed requests, the reason it stopped) and
screenshots at each phase change. Exit 0 when the goal (--until) was reached and no page error was thrown:
node01 = the NODE_01 fight was won; node02 = NODE_02 was entered after winning NODE_01.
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
  return { phase: g ? g.phase : null, node: g && g.slot ? g.slot.currentNodeId : null, buttons, prompt,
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
    ap.add_argument("--until", choices=("node01", "node02"), default="node02")
    ap.add_argument("--seed", type=int, default=7)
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

            last_phase, fight, cut_seen, cut_started = None, None, 0, None
            last_attack, acted_prompt, prompt_since = 0.0, None, 0.0
            node01_won, goal, won_nodes = False, None, set()
            deadline = t0 + a.max_min * 60
            idle_since = time.time()
            while time.time() < deadline:
                snap = pg.evaluate(SNAP_JS)
                ph, node = snap["phase"], snap["node"]
                if ph != last_phase:
                    log(f"phase {last_phase} -> {ph}", node=node, buttons=[x["t"] for x in snap["buttons"]][:10], shot=shot(f"{ph}_{node}"))
                    if last_phase == "COMBAT" and fight:
                        ev = fight["events"]
                        fight["won"] = bool(ev.get("BATTLE_VICTORY") or ev.get("FOE_DEFEATED") or ph in ("VICTORY_SHEATHE", "VICTORY"))
                        fight["end"] = {"phase": ph, "hp": snap["hp"], "foeHp": snap["foeHp"], "screen": [x["t"] for x in snap["buttons"]][:6]}
                        parries = ev.get("PLAYER_PARRY_SUCCESS", 0)
                        fight["parryRate"] = round(parries / max(1, fight["parrySwipes"]), 2)
                        rep["fights"].append(fight)
                        log(f"fight over at {fight['node']}", won=fight["won"], parries=parries, parrySwipes=fight["parrySwipes"], hits=ev.get("PLAYER_HIT", 0))
                        if fight["won"]:
                            won_nodes.add(fight["node"])
                        if fight["node"] == "NODE_01" and fight["won"]:
                            node01_won = True
                            if a.until == "node01":
                                goal = "NODE_01 fight won"
                    if ph == "COMBAT":
                        fight = {"node": node, "startHp": snap["hp"], "startFoeHp": snap["foeHp"], "parrySwipes": 0, "dodges": 0, "blocks": 0, "attackSwipes": 0, "events": {}}
                        rep["frameStats"][f"combat_{node}"] = stats(pg.evaluate(FRAMES_JS, 2500))
                    if ph == "CUTSCENE":
                        cut_started = time.time()
                        cut_seen += 1
                    if ph == "EXPLORATION":
                        rep["frameStats"][f"exploration_{node}"] = stats(pg.evaluate(FRAMES_JS, 2500))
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
                    watch = a.watch_first_cutscene_sec if cut_seen == 1 else a.watch_cutscene_sec
                    if time.time() - cut_started < watch:
                        last = rep["cutscenes"][-1] if rep["cutscenes"] else {}
                        if (beat and last.get("beat") != beat) or (snap["cine"] and last.get("n") == cut_seen and (snap["cine"] or {}).get("id") != (last.get("cine") or {}).get("id")) or last.get("n") != cut_seen:
                            rep["cutscenes"].append({"n": cut_seen, "node": node, "beat": beat, "cine": snap["cine"], "t": round(time.time() - t0, 1)})
                        else:
                            last["cine"] = snap["cine"]
                        pg.wait_for_timeout(250)
                        continue
                    rep["cutscenes"].append({"n": cut_seen, "node": node, "beat": beat, "cine": snap["cine"], "skipped": True, "t": round(time.time() - t0, 1)})
                    log("skip cutscene", scene=(snap["cine"] or {}).get("id"), media=snap["cine"])
                    if not click_text(snap, "SKIP"):
                        tap(466, 215)
                    pg.wait_for_timeout(900)
                    continue
                if ph == "COMBAT":
                    fight["events"] = {}
                    for ev, _ in snap["events"]:
                        fight["events"][ev] = fight["events"].get(ev, 0) + 1
                    pr, st, sw = snap["prompt"], snap["fsmState"], snap["swing"]
                    now = time.time()
                    swing_id = sw["id"] + f"@{sw['windup']}" if sw else None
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
                    if not pr and st in ("BREAK_STUN_WINDOW", "FINISHING_BONUS_PHASE", "STAB_OPPORTUNITY", "NEUTRAL_STANDOFF") and now - last_attack > gap:
                        swipe(*rng.choice(list(ARROWS.values())))
                        fight["attackSwipes"] += 1
                        last_attack = now
                    pg.wait_for_timeout(25)
                    continue
                if ph == "EXPLORATION":
                    # engage the node's fight: tap the foe marker (its label carries the level), else any route forward
                    lvl = [bt for bt in snap["buttons"] if "LVL" in bt["t"].upper() and not bt["t"].lstrip().startswith("$")]
                    marker = pg.evaluate("() => { const e = [...document.querySelectorAll('div, span, button')].find((x) => /\\u2022 LVL \\d+/.test(x.textContent || '') && !/^\\s*\\$/.test(x.textContent || '') && !/^\\s*\\$/.test((x.closest('button, .eb-btn, [role=button]') || {}).textContent || '') && !/^\\s*\\u2022/.test(x.textContent || '') && x.children.length < 3 && x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().width < 400); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.textContent.trim().slice(0, 60)]; }")
                    if time.time() - idle_since > 4:
                        route = [bt for bt in snap["buttons"] if "ROUTE" in bt["t"].upper()]
                        if route and node in won_nodes:
                            log("tap route", label=route[0]["t"])
                            tap(route[0]["x"], route[0]["y"])
                        elif marker:
                            log("tap foe marker", label=marker[2])
                            tap(marker[0], marker[1])
                        elif lvl:
                            tap(lvl[0]["x"], lvl[0]["y"])
                        elif route:
                            log("tap route", label=route[0]["t"])
                            tap(route[0]["x"], route[0]["y"])
                        idle_since = time.time()
                    pg.wait_for_timeout(300)
                    continue
                # modal / cards / other screens: press the button that moves on
                if time.time() - idle_since > 2.5:
                    pressed = click_text(snap, *ADVANCE)
                    if pressed:
                        log("pressed", button=pressed)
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
    ok = bool(rep["stopReason"]) and rep["stopReason"].startswith("NODE_01") and not rep["pageErrors"]
    print(f"{'OK' if ok else 'NOT OK'}: {rep['stopReason']}; {len(rep['pageErrors'])} page errors, "
          f"{sum(1 for c in rep['console'] if c.startswith('[error]'))} console errors")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
