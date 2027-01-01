import { about, lastSeen, privacy, reports, tell, told, watchOver } from './tell'; // first, so it hears what goes wrong in the rest
import './ui/style.css';
import { keepLocal, lang, learnWords, misses, speak, tr, type Lang } from './lang';
import { canFull, fullOnTouch, fullScreen, playFull, touch, viaHomeScreen, upright } from './mobile';
import { inner, playing, PORTAL, sdk, store } from './portal';
import { sound } from './audio';
import { BaseScene } from './gfx/basescene';
import { Departure } from './gfx/departure';
import { Convoy } from './raid/convoy';
import { Pipeline } from './gfx/pipeline';
import { Stage } from './gfx/stage';
import { Atlas } from './gfx/atlas';
import { Locker } from './gfx/locker';
import { Input } from './input';
import { Raid } from './raid/raid';
import { BUILDING_INFO, clock, NPC_BASES, RES, short, T, type BuildingType, type GuardRole, type SkillId } from './rules/data';
import { applyRaid, buyOffer, claimQuest, clockIn, defence, nightLeft, questOf, collect, construct, deserialize, equip, move, newGame, playerLevel, plunder, lookOf, produce, questDone, research, researchMutant, researchSkill, scrap, scrapPart, serialize, setGuards, speedUp, stow, startUpgrade, stored, tick, upgradeGun, upgradePart, wear, type Building, type JobKind, type RaidOutcome, type RaidResult, type View } from './rules/economy';
import type { PartSlot } from './rules/armor';
import { cameBack, jobFacts, progress, purse, setOut } from './rules/facts';
import { matchSpec } from './rules/match';
import { dayName, dayOf, nightSpec, ruleOf, tonight } from './rules/night';
import { approach, type Approach, baseSpec, atHome, playerSpec, revengeSpec, type RaidSpec } from './rules/raidspec';
import { BUILDINGS } from './rules/data';
import { Pad } from './pad';
import { cap, either } from './ui/caps';
import { el, patch } from './ui/dom';
import { Hud } from './ui/hud';
import { icon } from './ui/icons';
import { touchControls } from './ui/touch';
import { firstGuard, guide, learn, type Errand } from './ui/guide';
import { ads } from './ads';
import { adGold, adTime, checkIn, claimMission, missionsOf, track } from './rules/daily';
import { buildingPanel, dailyCard, dock, matchCard, nightCard, panel, pickOf, questCard, report, rivals, settingsBody, signs, spots, topbar } from './ui/panels';
import { Steer, type Place } from './ui/steer';
import { inTurn, picturesLate, usePictures } from './ui/pictures';

/** The test site shares its origin with the real one, so it keeps its own save. */
const STAGING = location.pathname.includes('-staging'), SAVE = `hordemaster-save${STAGING ? '-staging' : ''}`, canvas = document.getElementById('view') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const LETTERS = lang === 'tr' ? 'aığşİĞŞ' : undefined; await Promise.all([document.fonts.load('20px "Jockey One"', LETTERS), document.fonts.load('600 18px "Barlow Condensed"', LETTERS), learnWords()]); keepLocal(ui);
const pipe = new Pipeline(canvas), input = new Input(canvas), pad = new Pad(input); usePictures(pipe);
/** They changed the language at the base, so the page comes back there. */ const BACK = 'hordemaster-back';
const read = () => { try { return store().getItem(SAVE); } catch { return null; } };
const saved = deserialize(read()); let s = saved ?? newGame(Date.now()), started = !!saved;
const save = () => { if (started) try { store().setItem(SAVE, serialize(s)); } catch { /* private window: play on without saving */ } };
/** Their site has a sound switch of its own, and it wins. */ const muted = () => !!sdk?.game.settings.muteAudio;
const applySettings = () => { if (muted()) sound.volumes(0, 0); else sound.volumes(s.settings.music, s.settings.sfx); pipe.setQuality(s.settings.quality); pad.rumbles = s.settings.rumble ?? true; };

/* ---------- layers ---------- */
const layer = (cls: string) => { const e = el('div', cls); ui.append(e); return e; };
const plates = layer('signs'), hud = new Hud(ui), top = layer('topbar'), quest = layer('quest'), nav = layer('dock'), side = layer('side'), modal = layer('modal'), shift = layer('shiftbox'), note = layer('note'), hintbar = layer('hintbar'), lead = layer('lead'), cine = layer('cine'); cine.hidden = true;
layer('rotate').innerHTML = `<img src="${import.meta.env.BASE_URL}emblem.svg" alt=""><h2>Turn your phone sideways</h2><p>If nothing happens, switch off rotation lock.</p>`;
const put = (e: HTMLElement, html: string) => { if (e.dataset.html === html) return; e.dataset.html = html; patch(e, html); e.hidden = !html; };
let screen: 'title' | 'base' | 'leave' | 'drive' | 'raid' | 'report' = 'title', stage: Stage | null = null, base: BaseScene | null = null, leaving: Departure | null = null, convoy: Convoy | null = null, raid: Raid | null = null, open = '', chosen: number | null = null, paused = false, overlay = ''; const view = { slot: 0, pick: '', part: 'chest' as PartSlot | '', /** The thing in the racks that is being looked at. */ look: 0, /** The chosen thing and shelf of a menu. */ item: '', tab: '' }; let locker: Locker | null = null, atlas: Atlas | null = null; /** Menus with a scene of their own instead of the base behind them. */ const staged = () => open === 'loadout' || open === 'map';
let noteT = 0; const say = (text: string, bad = false, ms = 2600) => { note.textContent = text; note.className = `note on${bad ? ' bad' : ''}`; clearTimeout(noteT); noteT = window.setTimeout(() => note.className = 'note', ms); };

function draw() { inTurn(markup); }
function markup() {
  const now = Date.now(), home = screen === 'base', bar = home && !staged(); for (const e of [top, quest, nav]) e.hidden = !bar; if (bar) { put(top, topbar(s)); put(quest, questCard(s)); put(nav, dock(s)); if (touch && base!.placing) nav.hidden = true; }
  put(shift, home && !open && !base!.placing && chosen === null ? nightCard(s, now) + matchCard(s) + dailyCard(s, now) : '');
  put(plates, home && !open ? signs(s) : '');
  const b = home && chosen !== null ? s.buildings.find(x => x.id === chosen) : null; put(side, b && !open && !base!.placing ? buildingPanel(s, b, now) : ''); hud.el.hidden = screen !== 'drive' && (screen !== 'raid' || !!raid?.ride);
  put(modal, overlay || (home && open ? panel(open, s, now, view) : '')); put(hintbar, home && base!.placing ? either(touch ? '<button class="btn gold" data-act="drop">Place here</button><button class="btn" data-act="rotate">Rotate</button><button class="btn ghost" data-act="unplace">Cancel</button>' : '<span><kbd>Click</kbd>Place</span><span><kbd>R</kbd>Rotate</span><span><kbd>Esc</kbd>Cancel</span>', `<span>${cap('ls')}Move</span><span>${cap('cross')}Place</span><span>${cap('l1')}${cap('r1')}Rotate</span><span>${cap('circle')}Cancel</span>`) : ''); if (base) base.focusX = side.hidden ? 0 : 2.6 * innerWidth / innerHeight * (0.5 - (quest.offsetLeft + quest.offsetWidth + side.offsetLeft) / 2 / innerWidth); /* the building stands in the middle of what the panels leave free */ live(); show();
}
/** The finger of the base lessons: what it points at is chosen with every redraw, and followed with every frame. */
let aim: HTMLElement | null = null, shown = '', /** What they asked the way to: the finger stays on the last press until it is done or they turn to something else. */ errand: Errand | null = null; const seen = (sel: string) => [...ui.querySelectorAll<HTMLElement>(sel)].find(e => e.getClientRects().length) ?? null;
/** Goes there for them: opens one thing after another until only the press that does it is left. */
function bring(to: Errand) {
  errand = to; if (!guide(s, errand).length) { say('That is already on its way'); return; }
  for (let i = 0; i < 6; i++) { draw(); const l = guide(s, errand), n = l.findIndex(x => seen(x.at)), t = n > 0 ? seen(l[n].at)! : null; if (!t || t.dataset.act === 'drop') return; ACT[t.dataset.act ?? 'visit'](t.dataset.arg ?? t.dataset.sign!); }
}
 lead.innerHTML = '<div class="thumb tap on"><i></i></div><b></b>'; lead.hidden = true;
function show() {
  aim = null; if (screen !== 'base' || overlay) { lead.hidden = true; shown = ''; return; }
  if (errand && !guide(s, errand).length) errand = null; let step = guide(s, errand).find(x => seen(x.at)); if (step) aim = seen(step.at);
  if (aim?.classList.contains('off') || (base!.placing && !hintbar.contains(aim)) || (open && !modal.contains(aim))) aim = null; // not enough to pay for it, and the button itself says so; or it lies behind what is open
  if (aim && !aim.dataset.sign && !open && !side.hidden && !side.contains(aim)) { const r = aim.getBoundingClientRect(), o = side.getBoundingClientRect(); if (r.right > o.left && r.top < o.bottom) { aim = seen('.side .x'); step = { at: '.side .x', text: 'Close this' }; } }
  lead.hidden = !aim; const key = aim ? step!.at : ''; if (key === shown) return; shown = key; if (!aim) return;
  lead.querySelector('b')!.textContent = step!.text; aim.scrollIntoView({ block: 'nearest' }); if (aim.dataset.sign) base!.look(at(aim.dataset.sign)); follow();
}
function follow() {
  if (!aim) return; const r = aim.getBoundingClientRect(), t = lead.firstElementChild as HTMLElement, b = lead.lastElementChild as HTMLElement, x = r.left + r.width / 2, y = aim.dataset.sign ? r.top - 34 : r.top + r.height / 2, up = Math.max(r.height / 2, 46) + 16, w = b.offsetWidth / 2, h = b.offsetHeight;
  t.style.left = `${x}px`; t.style.top = `${y}px`; b.style.left = `${Math.min(innerWidth - w - 12, Math.max(w + 12, x))}px`; b.style.top = `${y - up - h > 8 && !quest.contains(aim) ? y - up - h : y + up}px`;
}
/** Timers and meters move without rebuilding the markup under the mouse. */
function live() {
  const now = Date.now();
  ui.querySelectorAll<HTMLElement>('[data-end]').forEach(e => { e.textContent = clock((+e.dataset.end! - now) / 1000); }); ui.querySelectorAll<HTMLElement>('[data-from]').forEach(e => { e.style.transform = `scaleX(${Math.min(1, (now - +e.dataset.from!) / (+e.dataset.to! - +e.dataset.from!))})`; });
  ui.querySelectorAll<HTMLElement>('[data-stored]').forEach(e => { const b = s.buildings.find(x => x.id === +e.dataset.stored!)!; e.style.transform = `scaleX(${stored(b, now) / BUILDINGS[b.type as 'forge'][b.level - 1].capacity})`; }); ui.querySelectorAll<HTMLElement>('[data-have]').forEach(e => { e.textContent = short(stored(s.buildings.find(x => x.id === +e.dataset.have!)!, now)); });
}

/* ---------- screens ---------- */
function title() { screen = 'title'; stage ??= new Stage(pipe, lookOf(s)); overlay = `<section class="title"><div class="logo"><img class="emblem" src="${import.meta.env.BASE_URL}emblem.svg" alt=""><h1><img src="${import.meta.env.BASE_URL}title.svg" alt="Hordemaster"></h1><small>Raid. Build. Raise a horde.</small></div><div class="col"><button class="btn big gold" data-act="${started ? 'continue' : 'new'}">${started ? 'Continue' : 'Start raid'}</button>${started ? '<button class="btn ghost" data-act="new">New game</button>' : ''}${canFull || viaHomeScreen ? `<button class="btn ghost" data-act="full">${icon('full')}Full screen</button>` : ''}<button class="btn ghost" data-act="lang" data-arg="${lang === 'tr' ? 'en' : 'tr'}">${lang === 'tr' ? 'English' : 'Türkçe'}</button></div>${started || !reports.on ? '' : `<p class="fine">We count how the game is played, without names. You can turn it off in Settings. <a href="${privacy()}" target="_blank" rel="noopener">Privacy</a></p>`}</section>`; sound.playMusic('base'); draw(); }
function home() { raid?.dispose(); raid = null; convoy?.dispose(); convoy = null; input.active = false; input.unlock(); overlay = ''; screen = 'base'; lastRaid = null; stage?.dispose(); stage = null; base ??= new BaseScene(s, pipe); open = ''; paused = false; sound.playMusic('base'); save(); draw(); }
/** The last raid, while its report is up: its loot can be doubled once. */
let lastRaid: { r: RaidResult; o: RaidOutcome } | null = null, /** Raids since the page was opened. */ raids = 0, watching = false;
const day = () => dayOf(Date.now());
/** Runs an advertisement with the game quiet behind it. True when it was watched to the end. */
async function watch(what: string): Promise<boolean> { if (watching) return false; watching = true; sound.volumes(0, 0); let seen = false; try { return seen = await ads.show(); } catch { return false; } finally { watching = false; applySettings(); tell('ad', { for: what, watched: seen }); } }
/** Something for an advertisement the player chose to watch. */
async function reward(what: string, give: () => string) { if (await watch(what)) { const text = give(); if (text) { say(text); sound.play('collect'); save(); } } else say('No ad right now. Try again later', true); draw(); }
/** Between two raids, never in the first few and never soon after another one. */
const pause4ad = () => ads.on && screen === 'report' && raids > T.economy.daily.quietRaids && performance.now() - ads.last > T.economy.daily.restSeconds * 1000;
/** Out of the gate and into the ship. A drill and a defence stay at home, so they start at once. */
/** Every raid finds its base laid out anew. */
const newMap = () => 1 + Math.floor(Math.random() * 1e9);
function attack(spec: RaidSpec) {
  const how = approach(spec); out = setOut(s, spec); quit = false; tell('raid_start', { ...out, ...purse(s), ride: how ?? 'none' });
  void input.lock(); if (atHome(spec)) { land(spec); return; } if (how === 'buggy' || how === 'boat') { drive(spec, how); return; }
  screen = 'leave'; overlay = ''; open = ''; stage?.dispose(); stage = null; started = true; save(); sound.playMusic('raid'); const w = s.weapons.find(x => s.equipped.includes(x.uid))!, d = leaving = new Departure(pipe, lookOf(s), w.alias, w.rarity);
  bars('Leaving base', `Next stop: ${spec.name}`); draw();
  d.onEnd = skipped => { d.onEnd = () => undefined; cine.className = 'cine out'; setTimeout(() => { d.dispose(); leaving = null; cine.hidden = true; if (how) { drive(spec, how); return; } land(spec); if (skipped) raid!.skip(); }, 460); };
}
/** Behind the gun, on the way to them. The buggy and the boat go right up to the gate, the ship still has to land. */
function drive(spec: RaidSpec, how: Approach, anew = false) {
  screen = 'drive'; overlay = ''; open = ''; paused = false; stage?.dispose(); stage = null; started = true; save(); input.release(); input.active = true; const c = convoy = new Convoy(pipe, input, hud, s, spec, how); smooth.reset(); draw(); if (!input.captured) void input.lock();
  c.onEnd = a => { rideOver('arrived', c); cine.className = 'cine out'; cine.innerHTML = '<i></i>'; cine.hidden = false; setTimeout(() => { if (convoy !== c) return; c.dispose(); convoy = null; cine.hidden = true; land(spec); if (how !== 'gunship') raid!.skip(); raid!.arrive(a); }, 460); };
  c.onLost = () => { rideOver('lost', c); cine.className = 'cine out'; cine.innerHTML = '<i></i>'; cine.hidden = false; setTimeout(() => { if (convoy !== c) return; c.dispose(); convoy = null; cine.hidden = true; drive(spec, how, true); }, 460); }; if (anew) c.say('All three lost. The way starts over');
}
/** Letterbox for the scenes without controls. */
function bars(name: string, sub: string) { cine.className = 'cine'; cine.innerHTML = `<i></i><h2>${name}</h2><p>${sub}</p><span>${either(touch ? 'Tap to skip' : 'Any key to skip', `${cap('cross')} Skip`)}</span>`; cine.hidden = false; }
function land(spec: RaidSpec) {
  screen = 'raid'; overlay = ''; open = ''; paused = false; stage?.dispose(); stage = null; started = true; save(); raid = new Raid(spec, s, pipe, input, hud); smooth.reset(); const r0 = raid;
  r0.onFall = () => { if (!r0.match) tell('died', { ...out, room: r0.roomNo, room_type: r0.room.room.spec.type, boss: r0.enemies.some(e => e.role === 'Boss' && !e.dead && !e.away), seconds: r0.fought, lives_left: Math.max(0, r0.lives) }); }; r0.onBoost = (taken, cards) => { tell('boost_pick', { ...out, item: taken, offered: cards.join(', '), already: r0.boosts.length - 1 }); };
  raid.onRide = () => { const r = raid!.ride; overlay = ''; paused = false; input.release(); input.active = !r; if (!r) cine.hidden = true; else if (r.kind === 'arrive') bars(spec.name, spec.faction); else bars('Heading home', spec.name); draw(); if (!r && !input.captured) void input.lock(); };
  if (raid.night) { const n = raid.night; n.onWave = () => { clockIn(s, n.night.day); save(); }; }
  if (ads.on) raid.onLast = () => { const cost = T.economy.daily.reviveGold; paused = true; input.unlock(); overlay = `<section class="pause"><h1>One more life?</h1><p>You get up where you fell. Once in every raid.</p><div class="ways"><button class="btn big gold" data-act="adlife">${icon('play')}Watch an ad</button><button class="btn big gold${s.res.gold < cost ? ' off' : ''}" data-act="goldlife"${s.res.gold < cost ? ' data-why="Not enough gold"' : ''}>${icon('gold')}${cost}</button><button class="btn big gold" data-act="retreat">Go home</button></div></section>`; draw(); };
  raid.onRide();
  raid.onEnd = r => { cine.hidden = true; const got = applyRaid(s, r); raids++; lastRaid = { r, o: got }; tell('raid_end', { ...out, ...cameBack(s, r, got, quit), ...smooth.facts(), boosts: r0.boosts.join(', ') }); if (!r.drill) { if (r.win && !r.match) track(s, day(), 'raids'); track(s, day(), 'kills', r.kills); track(s, day(), 'heads', r.headshots); } save(); input.active = false; input.unlock(); screen = 'report'; overlay = report(r, got, s); sound.play(got.levelAfter > got.levelBefore ? 'level' : r.win ? 'clear' : 'fail'); draw(); };
}
/** What the reports say of the attack going on, and whether they walked out of it. */ let out: ReturnType<typeof setOut> = { mode: '', base: '' }, quit = false, /** When a new game began, until the first mutant is down. */ newbie = 0;
/** How smoothly the last ride or fight ran. */
const smooth = { n: 0, t: 0, reset() { this.n = this.t = 0; }, add(dt: number) { if (dt < 1) { this.n++; this.t += dt; } }, facts() { return { fps: this.t ? Math.round(this.n / this.t) : 0, picture_step: pipe.step, quality: s.settings.quality }; } };
function rideOver(result: string, c: Convoy) { tell('ride_end', { ...out, ride: c.how, result, hull: Math.round(c.arrival.hull * 100), kills: c.arrival.kills, vehicles_left: c.lives, seconds: Math.round(c.t), ...smooth.facts() }); }
/** Where a base stands on the road, as 07. Nothing for a rival. */ const baseNo = (name = '') => { const i = NPC_BASES.findIndex(b => b.name === name); return i < 0 ? '' : String(i + 1).padStart(2, '0'); };
/** What they are doing, for the reports. */ const doing = () => `${screen === 'base' && open ? open : screen} ${baseNo((raid ?? convoy)?.spec.name)}`.trim();
/** Somebody is fighting: the game can stop, and stops by itself when they look away. */
const busy = () => (screen === 'raid' && !!raid && !raid.ride) || (screen === 'drive' && !!convoy);
function pause(on: boolean) { if (!busy()) return; paused = on; if (on) { input.unlock(); sound.siren(0); } overlay = on ? `<section class="pause"><h1>Paused</h1>${settingsBody(s)}<div class="ways"><button class="btn ghost" data-act="retreat">${convoy ? 'Give up, back to base' : raid!.stock ? 'Give up the base' : raid!.night ? 'End the shift here' : raid!.match ? 'Leave the match' : 'Retreat, keep half the loot'}</button><button class="btn big gold" data-act="resume">Resume</button></div></section>` : ''; draw(); }
if (touch) { touchControls(hud.el, input, () => pause(true)); const away = () => { if ((document.hidden || upright()) && busy() && !paused) pause(true); }; document.addEventListener('visibilitychange', away); addEventListener('resize', away); }
input.onUnlock = () => { if (busy()) pause(true); };

/** Up again after the last life. */
function again() { if (!raid) return; raid.secondWind(); paused = false; overlay = ''; draw(); void input.lock(); }
/** Asks before something that cannot be taken back. A window of the browser itself would leave a controller with nothing to press. */
const ask = el('dialog', 'steps', '<h2>Start over?</h2><p>Your current base will be lost.</p><form method="dialog" class="ways"><button class="btn gold">Keep my base</button><button class="btn ghost" value="yes">Start over</button></form>'); ui.append(ask); ask.addEventListener('close', () => { if (ask.returnValue === 'yes') fresh(); ask.returnValue = ''; });
const fresh = () => { s = newGame(Date.now()); tell('new_game'); newbie = performance.now(); base = null; applySettings(); attack(baseSpec(NPC_BASES[0], false, newMap())); };
const steps = el('dialog', 'steps', '<h2>Full screen on iPhone</h2><p>Safari and Chrome cannot hide their bars on an iPhone. Opened from the home screen, the game has none.</p><ol><li>Tap <b>Share</b>. On newer iPhones it is inside the <b>•••</b> menu.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>Hordemaster</b> from the home screen.</li></ol><p>Progress there may be separate from this browser.</p><form method="dialog"><button class="btn gold">Got it</button></form>'); ui.append(steps);

/* ---------- actions ---------- */
const at = (id: string) => s.buildings.find(b => b.id === +id)!;
const done = (error: string | null | undefined, ok = '', sfx: 'ok' | 'build' = 'ok') => { if (error) { say(error, true); sound.play('no'); } else { if (ok) say(ok); sound.play(sfx); save(); } };
function take(b: Building) { const n = collect(s, b, Date.now()); if (n) { track(s, day(), 'collects'); sound.play('collect'); say(`+${short(n)} ${BUILDING_INFO[b.type].makes}`); base!.celebrate(b); save(); } else done(stored(b, Date.now()) < 1 ? 'Nothing to collect yet' : 'Storage is full'); }
const spent = (what: string, item: string, gold: number) => { tell('gold_spent', { for: what, item, amount: gold }); };
function begin(kind: JobKind, start: (now: number) => string | null, label: string) {
  const had = purse(s), error = start(Date.now()), j = s.jobs[kind]; if (!error && j) { const now = purse(s); tell('upgrade_start', { ...jobFacts(s, j), cost: RES.reduce((a, k) => a + had[k] - now[k], 0), minutes: Math.round((j.end - j.start) / 6000) / 10 }); }
  if (!error) track(s, day(), 'jobs'); done(error, error ? '' : `${label} started`); }
/** Without a mouse to hover with, a building starts in the middle of the view. */

function drop() { const g = base!.ghostSpot; if (!g) return; const error = g.id >= 0 ? move(s, g.id, g.q, g.r, g.rot) : construct(s, g.type, g.q, g.r, g.rot, Date.now()); if (!error && g.id < 0) tell('built', { item: g.type }); done(error, g.id >= 0 ? 'Moved' : `${BUILDING_INFO[g.type].name} built`, 'build'); if (!error) { base!.stopPlacing(); const n = s.buildings.find(x => x.q === g.q && x.r === g.r); if (n) { chosen = n.id; base!.celebrate(n); } } }
/** The night as one line to send to friends, through the phone's own sheet where there is one. */
async function share() {
  const n = s.night; if (!n) return; const text = tr(`Hordemaster Night Shift, ${dayName(n.day)}. ${ruleOf(n.day).name}: I got to wave ${n.wave} with ${n.kills} kills. Beat that.`), url = sdk ? sdk.game.inviteLink({}) : location.origin + location.pathname;
  try { if (touch && navigator.share) await navigator.share({ text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); say('Copied. Paste it anywhere'); } } catch (e) { if ((e as Error).name !== 'AbortError') say('Could not share from here', true); }
}
const ACT: Record<string, (arg: string) => void> = {
  new: () => { if (started) ask.showModal(); else fresh(); }, continue: home, home: () => { if (pause4ad()) void watch('between_raids').then(home); else home(); },
  checkin: () => { const got = checkIn(s, day()); if (got) { tell('daily', { what: 'login', days_in_a_row: s.daily!.row }); say(got.part ? `+${got.gold} gold and a rare piece of armor` : `+${got.gold} gold`); sound.play('level'); save(); } }, mission: a => { const n = claimMission(s, day(), +a); if (n) { tell('daily', { what: 'mission', item: missionsOf(day())[+a].deed }); say(`+${n} gold`); sound.play('collect'); save(); } },
  adgold: () => void reward('gold', () => { const n = adGold(s, day()); return n ? `+${n} gold` : ''; }), adtime: a => void reward('time', () => { const j = s.jobs[a as JobKind], ok = adTime(s, day(), a as JobKind); if (ok && j) j.hurried = 'ad'; finishJobs(); return ok ? `${T.economy.daily.adMinutes} minutes saved` : ''; }),
  double: () => void reward('double_loot', () => { if (!lastRaid || screen !== 'report') return ''; const more = { ...lastRaid.r.loot, gold: 0 }, left = stow(s, more), loot = { ...lastRaid.r.loot }, was = { ...lastRaid.o.left }; for (const k of RES) if (loot[k]) { loot[k]! *= 2; was[k] = (was[k] ?? 0) + (left[k] ?? 0); } overlay = report({ ...lastRaid.r, loot }, { ...lastRaid.o, left: was }, s, true); lastRaid = null; return 'Loot doubled'; }),
  adlife: () => void watch('life').then(ok => { if (ok) again(); else say('No ad right now. Try again later', true); }), goldlife: () => { if (s.res.gold < T.economy.daily.reviveGold) return; s.res.gold -= T.economy.daily.reviveGold; spent('life', out.base, T.economy.daily.reviveGold); save(); again(); },
  open: a => { base?.stopPlacing(); chosen = null; open = a; atlas?.open(); view.pick = view.item = view.tab = ''; view.look = 0; }, wide: () => { atlas?.swap(); }, item: a => { view.item = a; }, tab: a => { view.tab = a; view.item = ''; }, visit: a => { const b = at(a); open = ''; chosen = b.id; base!.look(b); }, close: () => { open = ''; }, deselect: () => { chosen = null; },
  collect: a => take(at(a)), upgrade: a => begin('build', t => startUpgrade(s, at(a), t), 'Upgrade'), move: a => { const b = at(a); chosen = null; base!.place(b.type, b.level, b.id, b.rot); base!.settle(); }, place: a => { open = ''; chosen = null; base!.place(a as BuildingType, 1); base!.settle(); }, drop, rotate: () => base!.rotateGhost(1), unplace: () => base!.stopPlacing(),
  'guard+': a => { const [i, r] = a.split(':'), b = at(i), had = defence(s); done(setGuards(s, b, r as GuardRole, (b.guards[r as GuardRole] ?? 0) + 1)); if (!had && defence(s)) say('Guard posted. Add more, or start a drill from here'); }, 'guard-': a => { const [i, r] = a.split(':'), b = at(i); done(setGuards(s, b, r as GuardRole, (b.guards[r as GuardRole] ?? 0) - 1)); },
  speed: a => { const had = s.res.gold, j = s.jobs[a as JobKind], no = speedUp(s, a as JobKind, Date.now()); if (!no && j) { j.hurried = 'gold'; spent('speed_up', jobFacts(s, j).item, had - s.res.gold); } done(no, no ? '' : `${had - s.res.gold} gold spent`); finishJobs(); }, produce: a => begin('workshop', t => produce(s, a, t), 'Production'), research: a => begin('research', t => research(s, a, t), 'Research'), skill: a => begin('research', t => researchSkill(s, a as SkillId, t), 'Research'), grow: a => begin('mutant', t => researchMutant(s, a as GuardRole, t), 'Growth'),
  slot: a => { view.slot = +a; view.part = ''; view.look = 0; }, part: a => { view.part = a as PartSlot; view.look = 0; }, look: a => { view.look = +a; }, equip: a => { view.look = 0; const no = equip(s, view.slot, +a); if (!no) tell('equipped', { type: 'gun', item: s.weapons.find(w => w.uid === +a)?.alias ?? '', slot: view.slot + 1 }); done(no, 'Equipped'); }, wear: a => { view.look = 0; const no = wear(s, +a), p = s.parts.find(x => x.uid === +a); if (!no && p) tell('equipped', { type: 'armor', item: `${p.suit} ${p.slot}` }); done(no, 'Armor on'); }, uppart: a => begin('workshop', t => upgradePart(s, +a, t), 'Upgrade'), upgun: a => begin('workshop', t => upgradeGun(s, +a, t), 'Upgrade'), scrappart: a => done(scrapPart(s, +a), 'Scrapped'), scrap: a => done(scrap(s, +a), 'Scrapped'),
  pick: a => { view.pick = a; }, attack: a => { const rival = a[0] === 'r', b = rival ? rivals(s)[+a.slice(1)] : NPC_BASES[+a.slice(1)]; attack(baseSpec(b, rival, newMap(), rival ? 0 : s.cleared[b.name])); }, buy: a => { const had = s.res.gold, no = buyOffer(s, dayOf(Date.now()), +a), got = s.weapons.at(-1)?.uid === s.nextId - 1 ? s.weapons.at(-1)!.alias : s.parts.at(-1)?.suit; if (!no) spent('market', got ?? '', had - s.res.gold); done(no, 'Yours. It is in the Loadout'); }, drill: () => attack(playerSpec(s)), post: () => { open = ''; bring(firstGuard(s)); }, yard: () => { open = ''; bring({ type: 'upgrade', target: 'hq' }); }, go: () => { const q = questOf(s); if (q) bring(q); }, night: () => { const n = tonight(Date.now()); if (nightLeft(s, n.day)) attack(nightSpec(n)); }, match: () => { raid?.dispose(); raid = null; attack(matchSpec(playerLevel(s), newMap())); }, share: () => void share(), defend: () => attack(revengeSpec(s.revenge!, s.seed)), payoff: () => { plunder(s); say('They took their share and left'); sound.play('fail'); save(); },
  claim: () => { if (questDone(s)) learn(s); const q = claimQuest(s); if (q) { tell('quest_done', { quest: q.id, name: q.name }); sound.play('level'); say(q.reward.gun || q.reward.part ? `${q.name} complete. Your prize is in the Loadout` : `${q.name} complete`); save(); } }, view: a => { s.settings.view = a as View; save(); if (paused) pause(true); }, aimAssist: a => { s.settings.aimAssist = a === 'on'; save(); if (paused) pause(true); }, reports: a => { reports.on = a === 'on'; draw(); }, rumble: a => { s.settings.rumble = a === 'on'; applySettings(); save(); if (paused) pause(true); }, autoFire: a => { s.settings.autoFire = a === 'on'; save(); if (paused) pause(true); }, quality: a => { s.settings.quality = a as 'high'; applySettings(); save(); if (paused) pause(true); }, frames: a => { s.settings.frames = +a as 60; save(); if (paused) pause(true); },
  full: () => { if (viaHomeScreen) steps.showModal(); else void fullScreen().then(ok => { if (ok || !pad.on) return; fullOnTouch(); say('Click the mouse or press any key to go full screen', false, 6000); }); }, reset: () => ACT.new(''), lang: a => { if (a === lang) return; save(); if (screen === 'base') sessionStorage.setItem(BACK, '1'); speak(a as Lang); }, lessons: () => { s.taught = []; save(); say('The lessons are back, here and in your next raid'); }, resume: () => { pause(false); void input.lock(); }, retreat: () => { paused = false; overlay = ''; if (convoy) { rideOver('gave_up', convoy); ACT.home(''); return; } quit = raid!.player.alive; raid!.end(false); },
};
/** A press they could not pay for, told once until they press something else. */
const named = (act: string, arg: string) => act === 'upgrade' ? at(arg).type : act === 'upgun' ? s.weapons.find(w => w.uid === +arg)?.alias : act === 'uppart' ? s.parts.filter(p => p.uid === +arg).map(p => `${p.suit} ${p.slot}`)[0] : arg;
let poor = ''; function short4(t: HTMLElement) { const why = t.dataset.why!, lacks = /^Not enough (\w+)/.exec(why)?.[1] ?? (/^No gold/.test(why) ? 'gold' : /bigger Resource Silo$/.test(why) ? 'storage' : ''), key = `${t.dataset.act} ${t.dataset.arg} ${lacks}`; if (!lacks || key === poor) return; poor = key; tell('cannot_pay', { pressed: t.dataset.act, item: named(t.dataset.act!, t.dataset.arg ?? ''), lacks, ...purse(s) }); }
/** Settings worth hearing about: many who change the same one have the same trouble. */ const SETTINGS = ['view', 'aimAssist', 'rumble', 'autoFire', 'quality', 'frames', 'reports', 'lang'];
/** The tap that opens a building's panel must not also press what appears under the finger. */
let opened = 0;
ui.addEventListener('click', e => { sound.unlock(); if (performance.now() - opened < 350) return; const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]'); if (!t) { if (e.target === modal && open) { open = ''; draw(); } return; } if (t.dataset.why) { short4(t); say(t.dataset.why, true); sound.play('no'); return; } sound.play('click'); if (['new', 'continue', 'attack', 'defend', 'night', 'match', 'resume'].includes(t.dataset.act!)) playFull(); if (['skill', 'research', 'grow', 'produce'].includes(t.dataset.act!)) view.item = t.dataset.arg!.split(':')[0]; if (errand && (['close', 'deselect', 'open'].includes(t.dataset.act!) || (t.matches(guide(s, errand)[0]?.at ?? 'nothing') && !['place', 'slot'].includes(t.dataset.act!)))) errand = null; if (SETTINGS.includes(t.dataset.act!)) tell('setting', { name: t.dataset.act, value: t.dataset.arg }); ACT[t.dataset.act!](t.dataset.arg ?? ''); if (screen !== 'raid') draw(); });
ui.addEventListener('input', e => { const t = e.target as HTMLInputElement, k = t.dataset.set as 'music'; if (!k) return; s.settings[k] = +t.value; applySettings(); save(); });
ui.addEventListener('change', e => { const t = e.target as HTMLInputElement; if (t.dataset.set) tell('setting', { name: t.dataset.set, value: t.value }); });

/* ---------- loadout: drag turns the hero ---------- */
let turning = false, turnX = 0; ui.addEventListener('pointerdown', e => { const t = (e.target as HTMLElement).closest('.turn'); if (t) { turning = true; turnX = e.clientX; t.setPointerCapture(e.pointerId); } }); for (const t of ['pointerup', 'pointercancel']) ui.addEventListener(t, () => { turning = false; }); ui.addEventListener('pointermove', e => { if (turning) { locker?.drag(e.clientX - turnX); turnX = e.clientX; } });

/* ---------- base: mouse and fingers ---------- */
/** The first finger on an empty glass is the primary one, so any finger still on the list when it lands is one whose lift never got reported. */
let drag: { x: number; y: number; far: number } | null = null, pinch = 0; const fingers = new Map<number, { x: number; y: number }>(), apart = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
/** Walks out of a scene without controls. */ const cut = () => { if (screen === 'leave') leaving?.onEnd(true); else if (screen === 'raid' && (raid?.ride || raid?.entrance)) raid.skip(); };
const skip = (e: Event) => { if (screen === 'raid' && raid?.entrance) { if (!paused && (e instanceof KeyboardEvent ? e.code === 'Space' || e.code === 'Enter' : touch)) raid.skip(); return; } if (screen === 'leave') leaving?.onEnd(true); else if (screen === 'raid' && raid?.ride) { raid.skip(); e.stopImmediatePropagation(); } };
addEventListener('keydown', e => { if (!e.metaKey && !e.repeat) skip(e); }); canvas.addEventListener('mousedown', skip); addEventListener('pointerdown', e => { if (touch && raid?.entrance) skip(e); }, true);
canvas.addEventListener('pointerdown', e => { sound.unlock(); if (screen === 'base') { if (e.isPrimary) fingers.clear(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) { drag = null; pinch = apart(); } else drag = { x: e.clientX, y: e.clientY, far: 0 }; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', e => { if (screen !== 'base' || !base) return; const f = fingers.get(e.pointerId); if (f) { f.x = e.clientX; f.y = e.clientY; } if (fingers.size === 2) { const d = apart(); base.zoomBy((pinch - d) * 0.025); pinch = d; return; } if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.far += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; if (drag.far > TAP) base.pan(dx, dy); } if (e.pointerType === 'touch') return; canvas.style.cursor = base.pointer(e.clientX, e.clientY) || base.placing ? 'pointer' : 'grab'; });
/** A press that moves less than this is a click. */
const TAP = touch ? 16 : 6;
canvas.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); drag = null; });
canvas.addEventListener('pointerup', e => {
  fingers.delete(e.pointerId); const click = drag && drag.far <= TAP; drag = null; if (!click || screen !== 'base' || !base) return; const b = base.pointer(e.clientX, e.clientY);
  if (base.placing) { if (!touch) drop(); } // a finger hides the spot, so there a tap only moves the building and a button places it
  else if (b) { if (stored(b, Date.now()) >= 20) take(b); chosen = b.id; opened = performance.now(); base.look(b); sound.play('click'); } else chosen = null; draw();
});
canvas.addEventListener('wheel', e => { if (screen === 'base' && base) { if (base.placing && e.shiftKey) base.rotateGhost(Math.sign(e.deltaY)); else base.zoomBy(Math.sign(e.deltaY)); } }, { passive: true });
canvas.addEventListener('click', () => { if ((screen === 'raid' || screen === 'drive') && !input.captured && !paused) void input.lock(); });
addEventListener('keydown', e => { if (busy() && e.code === 'Escape' && !paused) pause(true); if (screen !== 'base') return; if (e.code === 'KeyR' && base!.placing) base!.rotateGhost(1); if (e.code === 'Escape') { if (base!.placing) base!.stopPlacing(); else if (open) open = ''; else chosen = null; draw(); } });
addEventListener('resize', () => base?.resize()); addEventListener('beforeunload', save);

/* ---------- loop ---------- */
/** The name plates follow the ground they stand on. */
function placeSigns() { for (const e of plates.children as unknown as HTMLElement[]) { const b = s.buildings.find(x => x.id === +e.dataset.sign!); if (!b) continue; const q = base!.signSpot(b); e.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px) scale(${q.k.toFixed(3)}) translate(-50%, -50%)`; e.classList.toggle('on', chosen === b.id); } }
function finishJobs() { for (const j of tick(s, Date.now())) { say(`${j.label} is ready`); sound.play('level'); tell('upgrade_done', { ...jobFacts(s, j, true), how: j.hurried ?? 'waited', minutes_late: Math.round((Date.now() - j.end) / 60000) }); const b = j.kind === 'build' ? s.buildings.find(x => x.id === +j.target) : null; if (b && base) base.celebrate(b); save(); } }
let last = performance.now(), slowT = 0, manual = false;
function wardrobe(dt: number) {
  const free = modal.querySelector('.turn')?.getBoundingClientRect(); locker ??= new Locker(pipe); locker.dress(lookOf(s), view.part ? undefined : s.weapons.find(w => w.uid === s.equipped[view.slot])); locker.look(view.part || 'gun'); locker.frame(dt, free?.left ?? 0, free?.right ?? innerWidth);
}
function region(dt: number) {
  const box = modal.querySelector('.poster')?.getBoundingClientRect(), head = modal.querySelector('.atlas header')?.getBoundingClientRect(); atlas ??= new Atlas(pipe); atlas.set(spots(s), pickOf(s, view.pick)); atlas.frame(dt, box?.left ?? innerWidth, head?.bottom ?? 0);
  modal.querySelector('.pins')?.classList.toggle('close', atlas.zoom > 1.45);
  for (const e of modal.querySelectorAll<HTMLElement>('.pin')) { const q = atlas.spot(e.dataset.pin!); e.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px) translate(-50%, -50%)`; }
}
function frame(dt: number) { if (picturesLate() && screen !== 'raid' && screen !== 'drive') draw();  pipe.close(screen === 'title' || (screen === 'base' && staged())); if (screen === 'title') stage!.frame(dt); else if (screen === 'base') { sound.space('open'); if (open === 'loadout') wardrobe(dt); else if (open === 'map') region(dt); else { base!.frame(dt, Date.now()); placeSigns(); } follow(); } else if (screen === 'leave') { leaving?.update(dt); leaving?.render(dt); } else if (screen === 'drive') { if (convoy) { if (!paused) { convoy.update(dt); input.endFrame(); } convoy.render(dt); } } else if (raid) { if (!paused && screen === 'raid') { raid.update(dt); input.endFrame(); } raid.render(dt); } if ((slowT += dt) > 0.25) { slowT = 0; if (newbie && raid?.kills) { tell('first_kill', { seconds: Math.round((performance.now() - newbie) / 1000) }); newbie = 0; } if (screen === 'base') { finishJobs(); draw(); } } }
/* ---------- region map: wheel or two fingers zoom, dragging moves ---------- */
let swept = 0; const onMap = (e: Event) => screen === 'base' && open === 'map' && !(e.target as HTMLElement).closest('.poster, .x, .whole');
modal.addEventListener('wheel', e => { if (!onMap(e)) return; e.preventDefault(); /* or a trackpad would enlarge the whole page */ const by = Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY)); atlas?.zoomAt(e.clientX, e.clientY, Math.exp(-by * (e.ctrlKey ? 0.01 : 0.0022))); }, { passive: false });
modal.addEventListener('pointerdown', e => { if (e.isPrimary) { fingers.clear(); swept = 0; } if (!onMap(e)) return; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size === 2) pinch = apart(); });
addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f || open !== 'map' || !atlas) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; swept += Math.abs(dx) + Math.abs(dy); if (swept <= TAP) return;
  atlas.pan(dx / fingers.size, dy / fingers.size); if (fingers.size === 2) { const [a, b] = fingers.values(), d = apart(); atlas.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / Math.max(1, pinch), true); pinch = d; }
});
for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, e => { fingers.delete(e.pointerId); });
/** Letting go after a drag is not a tap on whatever lies under the finger. */
modal.addEventListener('click', e => {
  if (!onMap(e)) return; if (swept > TAP) { swept = 0; e.stopPropagation(); return; }
  const id = (e.target as HTMLElement).closest('.pin') ? '' : atlas?.under(e.clientX, e.clientY); if (id) modal.querySelector<HTMLElement>(`.pin[data-pin=${id}]`)?.click();
}, true);

/** Another window in front, or a still screen, needs no new pictures: a few seconds later the game stops drawing and goes quiet, and carries on where it was. */
let stirred = performance.now(), handled = stirred; for (const t of ['resize', 'pointerdown', 'pointerup', 'keydown', 'wheel']) addEventListener(t, () => { stirred = handled = performance.now(); }, { passive: true });
if (!touch) addEventListener('blur', () => { if (busy() && !paused) pause(true); });
function asleep(n: number) { const away = PORTAL ? document.hidden : !document.hasFocus(); /* in a frame the focus is often with the page around it */ if (!away && !paused && screen !== 'report') stirred = n; const still = n - stirred > 3000; sound.rest(still && away); return still; }
/** A phone pays for every frame in heat: 30 a second where nothing is going on, or everywhere if the player wants it cool. */
const goal = (n: number) => !touch ? 60 : s.settings.frames === 30 || (screen !== 'raid' && screen !== 'drive' && screen !== 'leave' && n - handled > 1500 && !fingers.size) ? 30 : 60;
let due = 0, polled = 0, loud = false;
/* ---------- a controller in the menus and in the field ---------- */
const steer = new Steer(ui, {
  tick: () => sound.play('click'), press: e => { swept = 0; if (e.dataset.sign) { const b = at(e.dataset.sign); if (stored(b, Date.now()) >= 20) take(b); chosen = b.id; base!.look(b); sound.play('click'); draw(); } else e.click(); },
  back: () => { if (ask.open) ask.close(); else if (steps.open) steps.close(); else if (paused) ACT.resume(''); else if (screen === 'base' && (open || chosen !== null)) { errand = null; if (open) open = ''; else chosen = null; sound.play('click'); draw(); } },
  reveal: (e, x, y) => { if (e.dataset.sign) { if (x < innerWidth * 0.14 || x > innerWidth * 0.86 || y < innerHeight * 0.24 || y > innerHeight * 0.7) base!.face(at(e.dataset.sign)); } else if (e.dataset.pin) { const right = modal.querySelector('.poster')?.getBoundingClientRect().left ?? innerWidth, dx = Math.max(0, 90 - x) - Math.max(0, x - right + 90), dy = Math.max(0, 130 - y) - Math.max(0, y - innerHeight + 90); if (dx || dy) atlas?.pan(dx, dy); } },
});
const place = (): Place => ask.open ? { key: 'ask', root: ask } : steps.open ? { key: 'steps', root: steps } : overlay ? { key: screen + (paused ? ' paused' : ''), root: modal } : open ? { key: open, root: modal, start: aim } : chosen !== null ? { key: `side ${chosen}`, root: side, start: aim } : { key: 'base', root: ui, start: aim };
function steered(dt: number) {
  if (pad.poll(dt)) stirred = handled = performance.now(); if (!pad.on) { steer.hide(); return; }
  if (pad.pressed.size) { sound.unlock(); if (!loud) { loud = true; if (navigator.userActivation && !navigator.userActivation.hasBeenActive) say('Click the page once to hear the sound'); } }
  if (busy() && !paused) { steer.hide(); if (pad.pressed.has('options')) { pause(true); return; } if (raid?.entrance) { pad.rest(); if (pad.pressed.has('cross')) cut(); } else if (raid?.choice) pad.pick(); else pad.play(dt, { sensitivity: s.settings.sensitivity, speed: s.settings.padSpeed ?? 1, air: !!raid?.player.air, use: raid?.use ?? '' }); return; }
  pad.rest(); if (screen === 'leave' || (screen === 'raid' && raid?.ride)) { steer.hide(); if (pad.pressed.has('cross') || pad.pressed.has('circle') || pad.pressed.has('options')) cut(); return; } if (screen === 'drive' || screen === 'raid' && !paused) { steer.hide(); return; }
  if (pad.pressed.has('options') && !ask.open && !steps.open) { if (paused) ACT.resume(''); else if (screen === 'base' && !base!.placing) { if (open) open = ''; else ACT.open('settings'); draw(); } return; }
  const home = screen === 'base' && !overlay, x = pad.right.x, y = pad.right.y, near = pad.r2 - pad.l2;
  if (home && base!.placing) { steer.hide(); const go = pad.step; if (go) base!.nudge(+(go === 'right') - +(go === 'left'), +(go === 'down') - +(go === 'up')); if (pad.pressed.has('r1')) base!.rotateGhost(1); if (pad.pressed.has('l1')) base!.rotateGhost(-1); if (pad.pressed.has('cross')) { drop(); draw(); } if (pad.pressed.has('circle')) { base!.stopPlacing(); draw(); } }
  else { if (home && !open && chosen === null && pad.pressed.has('triangle')) { ACT.open('map'); draw(); return; } steer.update(pad, place()); }
  if (!home || (!x && !y && Math.abs(near) < 0.15)) return; const q = 900 * dt;
  if (open === 'loadout') locker?.drag(x * 420 * dt); else if (open === 'map') { atlas?.pan(-x * q, -y * q); if (Math.abs(near) > 0.15) { const r = (modal.querySelector('.poster')?.getBoundingClientRect().left ?? innerWidth) / 2; atlas?.zoomAt(r, innerHeight / 2, Math.exp(near * dt * 1.6)); } } else if (!open) { base!.pan(-x * q, -y * q); if (Math.abs(near) > 0.15) base!.zoomBy(-near * dt * 6); }
}
pad.onChange = on => { if (!on) steer.hide(); if (paused) pause(true); else draw(); }; pad.onLost = () => { if (busy() && !paused) pause(true); };
function loop() {
  requestAnimationFrame(loop); playing(busy() && !paused); const n = performance.now(); steered(Math.min(0.05, (n - polled) / 1000)); polled = n; if (asleep(n)) { last = n; return; } const want = goal(n);
  if (touch) { if (n < due - 3) return; due = Math.max(due + 1000 / want, n); } else if (n - last < 10.5) return; // a 120 Hz screen would cost twice the work
  const dt = Math.min(0.05, (n - last) / 1000); pipe.watch((n - last) / 1000, want); if (busy() && !paused) smooth.add((n - last) / 1000); last = n; if (!manual) frame(dt); }
about(() => ({ ...progress(s), input: pad.on ? 'controller' : touch ? 'touch' : 'keyboard', language: lang }));
{ const now = Date.now(), seen = lastSeen(); watchOver(doing); if (!sessionStorage.getItem(BACK)) tell('visit', { returning: started, hours_away: started && seen ? Math.round((now - seen) / 360_000) / 10 : undefined, jobs_ready: Object.values(s.jobs).filter(j => j.end <= now).length, plants_full: s.buildings.filter(b => { const room = BUILDINGS[b.type as 'forge']?.[b.level - 1]?.capacity; return room > 0 && stored(b, now) >= room; }).length, load_seconds: Math.round(performance.now() / 100) / 10 }); }
canvas.addEventListener('webglcontextlost', () => tell('graphics_lost', { where: doing() }));
document.addEventListener('visibilitychange', () => { if (document.hidden) tell('left', { where: doing(), ...(busy() && { ...out }), minutes: Math.round(performance.now() / 6000) / 10, job_running: Object.keys(s.jobs).length > 0 }); });
if (STAGING) document.title = 'Hordemaster staging';
/** On the test page the settings say how the picture is doing on this very device. */
if (STAGING || import.meta.env.DEV) setInterval(() => { const at = document.querySelector('.settings'); if (at) { let p = document.querySelector<HTMLElement>('.gauge'); if (!p) { p = document.createElement('div'); p.className = 'gauge'; document.body.append(p); } p.textContent = pipe.report; } else document.querySelector('.gauge')?.remove(); }, 500);
/** Somebody signed in at CrazyGames: their own save is on its way, so this one may not be written over it. The site reloads the game; this is for when it does not. */
sdk?.user.addAuthListener(() => { started = false; setTimeout(() => (inner ? parent : window).location.reload(), 3000); }); sdk?.game.addSettingsChangeListener(applySettings);
applySettings(); if (started && sessionStorage.getItem(BACK)) home(); else title(); sessionStorage.removeItem(BACK); loop(); sdk?.game.loadingStop();
if (import.meta.env.DEV) Object.assign(window, { hm: { told, misses, pad, get s() { return s; }, get open() { return open; }, get screen() { return screen; }, get paused() { return paused; }, get raid() { return raid; }, get base() { return base; }, get leaving() { return leaving; }, get convoy() { return convoy; }, attack, input, pipe, hud, ACT, draw, set manual(v: boolean) { manual = v; }, step(n: number, dt = 1 / 60, each?: (i: number) => void) { for (let i = 0; i < n && raid && screen === 'raid'; i++) { each?.(i); raid.update(dt); input.endFrame(); } raid?.render(dt); } } });
