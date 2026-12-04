#!/usr/bin/env python3
"""Screenshot every cast body in a real duel in headless WebKit: idle, a wind-up telegraph, its strike landing, a hit
on it and its death. For looking at installed bodies (weapon placement, clips, clipping), not a playtest.

    <python with playwright> tools/qa/shoot_cast_duels.py --url http://127.0.0.1:8790/ [--foes foe_03,foe_04] [--query cast=0]

Boots ?autostart=combat (NODE_01 duel), then for each foe swaps the duel's foe in place (spawnFoeActor + the encounter's
foeId, engageCurrentEncounter skipIntro) and drives the fight through the screen: it waits without defending for a
wind-up (telegraph shot at ~60% of the wind-up) and the swing landing, swipes on the canvas until the foe takes a hit,
then sets the foe's HP to 1 (QA only) and fights on until it dies; the collapse is shot at 0.5 / 1.5 / 3.3 s with the
DOM UI and the hero hidden (the victory panel and the hero's walk-off cover it).
Writes <out>/<stamp>/<foe>_<cast>_<phase>.png and report.json. Uses an existing 127.0.0.1 server (--url).
"""
import argparse
import json
import math
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ARROWS = {"→": (1, 0), "↗": (1, -1), "↑": (0, -1), "↖": (-1, -1), "←": (-1, 0), "↙": (-1, 1), "↓": (0, 1), "↘": (1, 1)}
OPEN = ("NEUTRAL_STANDOFF", "BREAK_STUN_WINDOW", "FOE_STEPBACK", "FOE_GUARD_DEFLECT")
UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
      "Version/18.0 Mobile/15E148 Safari/604.1")
DEFAULT_FOES = ("foe_01,foe_02,foe_03,foe_04,foe_05,foe_06,foe_07,foe_08,foe_10,foe_14,foe_15,foe_17,foe_19,foe_21,foe_22,foe_25,foe_26,"
               "foe_28")

STATE_JS = """() => { const g = window.__EB_GAME__; const f = g && g.combatFSM;
  return { phase: g ? g.phase : null, st: f ? f.state : null, foeHp: f && f.foe ? f.foe.hp : null, foeId: g && g.sceneActors.foe ? g.sceneActors.foe.foeId : null,
    clip: g && g.sceneActors.foe && g.sceneActors.foe.getActiveAnimationState ? g.sceneActors.foe.getActiveAnimationState().clipName : null,
    heroClip: g && g.sceneActors.hero && g.sceneActors.hero.getActiveAnimationState ? g.sceneActors.hero.getActiveAnimationState().clipName : null,
    cast: g && g.sceneActors.foe ? Boolean(g.sceneActors.foe._castBody) : null, url: g && g.sceneActors.foe ? g.sceneActors.foe.url || null : null,
    prompt: (() => { for (const e of document.querySelectorAll('div, span, text')) { const t = (e.textContent || '').trim();
      if (t.length > 14 || e.children.length > 0) continue;
      if ((/^(SWIPE|DRAG) [→↗↑↖←↙↓↘]$/.test(t) || t === 'DODGE! ◀ ▶' || t === 'BLOCK / DODGE') && e.getBoundingClientRect().width > 0) return t; } return null; })(),
    swing: f && f.currentSwing ? { w: f.currentSwing.scaledWindupSec || 0.55, e: f.swingElapsedSec || 0, move: f.currentSwing.moveName || null } : null }; }"""

HERO_VIS_JS = """(v) => { const h = window.__EB_GAME__.sceneActors.hero; if (h) { h.visible = v; if (h._threeRoot) h._threeRoot.visible = v;
    // her shield / sword are separate instances riding her bones: hide them too (else the shield floats in front of the foe)
    for (const att of (h.attachments ? h.attachments.values() : [])) { const i = att && att.instance; if (i) { i.visible = v; if (i._threeRoot) i._threeRoot.visible = v; } } }
  return true; }"""

SWAP_JS = """async (foeId) => { const g = window.__EB_GAME__;
  const hero = g.sceneActors.hero, old = g.sceneActors.foe;
  const pos = old ? [old.position?.[0] ?? 0, old.position?.[1] ?? 0, old.position?.[2] ?? -2.2] : [0, 0, -2.2];
  const hp = hero ? [hero.position?.[0] ?? 0, hero.position?.[1] ?? 0, hero.position?.[2] ?? 1.8] : [0, 0, 1.8];
  await g.spawnFoeActor(foeId, pos, 0, hp);
  g.currentEncounterSpec = { ...g.currentEncounterSpec, foeId, maxHP: 4000 };
  if (g.combatFSM && g.combatFSM.player) g.combatFSM.player.hp = g.combatFSM.player.maxHP;
  await g.engageCurrentEncounter({ skipIntro: true });
  if (g.combatFSM && g.combatFSM.player) { g.combatFSM.player.maxHP = 99999; g.combatFSM.player.hp = 99999; }
  return { foeId, cast: Boolean(g.sceneActors.foe && g.sceneActors.foe._castBody) }; }"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--url", default="http://127.0.0.1:8790/")
    ap.add_argument("--foes", default=DEFAULT_FOES)
    ap.add_argument("--query", default="")
    ap.add_argument("--foe-only", action="store_true", help="also shoot each phase with the hero hidden")
    ap.add_argument("--out", type=Path, default=ROOT / "build" / "previews" / "cast_duels")
    a = ap.parse_args()
    if not a.url.startswith(("http://127.0.0.1", "http://localhost")):
        raise SystemExit("local server only")
    out = a.out / time.strftime("%Y%m%d-%H%M%S")
    out.mkdir(parents=True, exist_ok=True)
    rep = {"url": a.url, "query": a.query, "foes": {}, "pageErrors": [], "console": []}
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.webkit.launch()
        try:
            ctx = b.new_context(viewport={"width": 932, "height": 430}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=UA)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: rep["pageErrors"].append(str(e)[:400]))
            pg.on("console", lambda m: rep["console"].append(f"[{m.type}] {m.text}"[:300]) if m.type == "error" else None)
            q = "autostart=combat&fresh=1&skip_install=1" + (("&" + a.query) if a.query else "")
            pg.goto(a.url.rstrip("/") + "/?" + q, wait_until="load", timeout=120000)
            t0 = time.time()
            while time.time() - t0 < 120:
                s = pg.evaluate(STATE_JS)
                if s["st"] and s["st"] not in ("PRE_COMBAT_INSPECT", "ENGAGE_INTRO"):
                    break
                pg.wait_for_timeout(500)

            def shot(tag, foe, cast):
                fn = out / f"{foe}_{cast}_{tag}.png"
                pg.screenshot(path=str(fn))
                if a.foe_only and not tag.startswith(("5_", "6_", "7_")):
                    # the same frame with the hero hidden (the over-the-shoulder camera puts her in front of big foes)
                    pg.evaluate(HERO_VIS_JS, False)
                    pg.wait_for_timeout(40)
                    pg.screenshot(path=str(out / f"{foe}_{cast}_{tag}_foeonly.png"))
                    pg.evaluate(HERO_VIS_JS, True)
                return fn.name

            def swipe(dx, dy, length=200, steps=6):
                n = math.hypot(dx, dy) or 1
                x0, y0 = 466 - dx / n * length / 2, 200 - dy / n * length / 2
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

            def wait_for(pred, sec):
                t = time.time()
                while time.time() - t < sec:
                    s = pg.evaluate(STATE_JS)
                    if pred(s):
                        return s
                    pg.wait_for_timeout(40)
                return None

            for foe in [f.strip() for f in a.foes.split(",") if f.strip()]:
                r = {"shots": [], "notes": []}
                rep["foes"][foe] = r
                try:
                    sw = pg.evaluate(SWAP_JS, foe)
                except Exception as e:  # noqa: BLE001
                    r["notes"].append(f"swap failed: {e}"[:300])
                    continue
                cast = "cast" if sw["cast"] else "old"
                r["cast"] = sw["cast"]
                pg.wait_for_timeout(1500)
                s = pg.evaluate(STATE_JS)
                r["url"] = s["url"]
                r["shots"].append([shot("1_idle", foe, cast), s["clip"], s["st"]])
                s = wait_for(lambda s: s["st"] == "FOE_WINDUP" and s["swing"] and s["swing"]["e"] >= 0.6 * s["swing"]["w"], 14)
                if s:
                    r["shots"].append([shot("2_telegraph", foe, cast), s["clip"], s["swing"]["move"]])
                    s = wait_for(lambda s: s["st"] in ("FOE_ACTIVE_SWING", "PLAYER_HIT_STAGGER"), 4)
                    if s:
                        pg.wait_for_timeout(90)
                        s2 = pg.evaluate(STATE_JS)
                        r["shots"].append([shot("3_strike", foe, cast), s2["clip"], s2["st"]])
                else:
                    r["notes"].append("no wind-up seen in 14 s")
                # a hit on the foe: parry its swing along the on-screen prompt, then swipe in the opening until its HP drops
                def step(i):
                    s = pg.evaluate(STATE_JS)
                    if s["st"] in ("FOE_WINDUP", "FOE_ACTIVE_SWING") and s["prompt"] and s["swing"] and s["swing"]["e"] >= s["swing"]["w"] - 0.3:
                        if s["prompt"][-1] in ARROWS:
                            swipe(*ARROWS[s["prompt"][-1]])
                        elif s["prompt"] == "BLOCK / DODGE":
                            hold(466, 388, 750)
                        else:
                            hold(49 if i % 2 else 883, 382, 420)
                    elif s["st"] == "STAB_OPPORTUNITY":
                        # the gamepad confirm's stab (what the stab reticle tap does); giants open this way, not by parries
                        pg.evaluate("() => window.__EB_GAME__.combatFSM.handleIntent({ type: 'STAB_KEY_TAP' })")
                    elif s["st"] in OPEN:
                        swipe(*[(1, 0), (-1, 0), (0, 1), (1, 1)][i % 4])
                    elif s["st"] == "SWORD_CLASH_QTE":
                        pg.mouse.click(466, 215)
                    pg.wait_for_timeout(110)
                    return pg.evaluate(STATE_JS)

                hp0 = pg.evaluate(STATE_JS)["foeHp"]
                hit = False
                seen = {}
                for i in range(160):
                    s = step(i)
                    seen[s["st"]] = seen.get(s["st"], 0) + 1
                    if s["prompt"]:
                        seen["prompt " + s["prompt"]] = seen.get("prompt " + s["prompt"], 0) + 1
                    if s["foeHp"] is not None and hp0 is not None and s["foeHp"] < hp0:
                        r["shots"].append([shot("4_hit", foe, cast), s["clip"], s["st"]])
                        hit = True
                        break
                if not hit:
                    r["notes"].append("no hit landed; states seen " + json.dumps(seen))
                # death
                pg.evaluate("() => { const f = window.__EB_GAME__.combatFSM; if (f && f.foe) f.foe.hp = 1; }")
                dead = None
                for i in range(200):
                    if i == 80:
                        # the bot's parries do not open every rig (giants): deal the last point of damage directly (QA only)
                        pg.evaluate("() => { const f = window.__EB_GAME__.combatFSM; if (f && f.foe && f.foe.hp > 0) f._applyDamageToFoe(f.foe.hp + 1, { source: 'SLASH' }); }")
                        r["notes"].append("death forced after 80 steps")
                    s = step(i)
                    if (s["foeHp"] is not None and s["foeHp"] <= 0) or s["st"] in ("FINISHING_BONUS_PHASE", "VICTORY_SUMMARY"):
                        dead = s
                        break
                if dead:
                    # the death plays under the victory panel: hide the DOM UI (screenshot only) and shoot the collapse
                    wait_for(lambda s: s["clip"] == "Death_Collapse", 8)
                    pg.evaluate("""() => { const st = document.createElement('style'); st.id = '__qa_hide_ui';
                      st.textContent = '* { visibility: hidden !important; } canvas { visibility: visible !important; }'; document.head.appendChild(st);
                      } """)
                    pg.evaluate(HERO_VIS_JS, False)
                    for tag, ms in (("5_death_a", 500), ("6_death_b", 1000), ("7_death_c", 1800)):
                        pg.wait_for_timeout(ms)
                        s = pg.evaluate(STATE_JS)
                        r["shots"].append([shot(tag, foe, cast), s["clip"], s["st"]])
                    pg.evaluate("() => document.getElementById('__qa_hide_ui')?.remove()")
                else:
                    r["notes"].append("foe did not die")
                print(foe, cast, [x[0].split("_", 3)[-1] for x in r["shots"]], r["notes"], flush=True)
                # back to a fresh duel for the next foe
                pg.goto(a.url.rstrip("/") + "/?" + q, wait_until="load", timeout=120000)
                wait_for(lambda s: s["st"] and s["st"] not in ("PRE_COMBAT_INSPECT", "ENGAGE_INTRO"), 120)
        finally:
            b.close()
    (out / "report.json").write_text(json.dumps(rep, indent=1))
    print("out:", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
