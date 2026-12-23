import { Color, Group, MathUtils, PointLight, Vector3 } from "three";
import { city, company, items, market, species } from "@aqua/content";
import type { Look, RegionId } from "@aqua/content";
import { createSimulation, newLook } from "@aqua/sim";
import type { CommandError, CrewLogEntry, DeathCause, GameSnapshot, Place, SaveFile, Simulation, TimeSpeed, VehicleView } from "@aqua/sim";
import { GameAudio } from "../audio/audio.ts";
import { neighbor, outfitOf } from "../character/casting.ts";
import { Character } from "../character/character.ts";
import { FishingView } from "../fishing/fishing-view.ts";
import { LegendShadow } from "../fishing/legend-shadow.ts";
import type { FishingWater } from "../fishing/fishing-view.ts";
import { CameraRig } from "../player/camera-rig.ts";
import type { Framing } from "../player/camera-rig.ts";
import { device } from "../player/keys.ts";
import { PadFocus } from "../ui/pad-focus.ts";
import { Input } from "../player/input.ts";
import type { Action } from "../player/input.ts";
import { Player } from "../player/player.ts";
import { Droplets } from "../render/droplets.ts";
import { PAL } from "../render/palette.ts";
import { Sky } from "../render/sky.ts";
import { Stage } from "../render/stage.ts";
import { settleContacts, surface } from "../render/surface.ts";
import { Photographer, portraitStudio } from "../render/portraits.ts";
import { renderThumbnails } from "../render/thumbnails.ts";
import { Water } from "../render/water.ts";
import { solid } from "../render/geometry.ts";
import { h, money } from "../ui/dom.ts";
import { crewLine, firstName, isLoud, isTrouble } from "../ui/crew-text.ts";
import { currentGoal } from "../ui/goals.ts";
import { Hud } from "../ui/hud.ts";
import type { Hint } from "../ui/hud.ts";
import { grams, plural } from "../ui/farm-panels.ts";
import { Panels } from "../ui/panels.ts";
import { allPonds, allWorkers, capital, coldIn, crewIn, farmIn, gender, goodsName, legendOf, pondIn, REGION_NAME, theSite, theVehicle } from "../ui/words.ts";
import type { BookTab, PanelHost, PanelName } from "../ui/panels.ts";
import { createBuildings, glassMaterial } from "../world/buildings.ts";
import type { Buildings } from "../world/buildings.ts";
import { Colliders } from "../world/colliders.ts";
import { fryBagModel, kitCaseModel, sackGeometry } from "../world/farm-models.ts";
import { Fleet } from "../vehicles/fleet.ts";
import { backOnRoad } from "../vehicles/rescue.ts";
import { isTruck } from "../vehicles/trucks.ts";
import { EastWorld, VALLEY_STOP } from "../world/east.ts";
import { SierraWorld } from "../world/sierra.ts";
import { inSierra, LAGOON, lagoonShape, SIERRA_STOP, streamAt } from "../world/sierra-layout.ts";
import { BUYER_SPOT, createBuyerTruck, FarmScene, SIERRA_FARM, VALLEY_FARM } from "../world/farm-view.ts";
import { groundHeight, lakeShape } from "../world/heightfield.ts";
import { surfaceAt } from "../world/surfaces.ts";
import { Lamps } from "../world/lamps.ts";
import { Life } from "../world/life.ts";
import { People } from "../world/people.ts";
import { CrewScene } from "../crew/crew-scene.ts";
import { inCity, KM_PER_METER, zoneAt } from "../world/route.ts";
import type { Zone } from "../world/route.ts";
import type { ShopId } from "../world/city.ts";
import { CABIN_DOOR, REGIONS, regionAt } from "../world/regions.ts";
import { createTerrain } from "../world/terrain.ts";
import { createVegetation } from "../world/vegetation.ts";
import type { Vegetation } from "../world/vegetation.ts";
import { Wardrobe } from "../wardrobe/wardrobe.ts";
import { loadSettings, saveSettings } from "./settings.ts";
import type { Settings } from "./settings.ts";
import { BrowserStorage } from "./storage.ts";

const UNREADABLE = "No se pudo leer la partida guardada. Se conserva hasta que empieces una nueva.";
const AUTOSAVE_SECONDS = 20;
/** La partida del jugador y la de prueba, cada una con su guardado y su respaldo. */
type Slot = "principal" | "prueba";
const SPAWN = { x: 16.6, z: -5.6, facing: -0.98 };
const LOST: Readonly<Record<string, string>> = { too_early: "Muy pronto: espera a que se hunda la boya", too_late: "Se llevó la carnada", line_snapped: "Se rompió la línea. Suelta cuando la aguja llegue al rojo", escaped: "Se escapó. No dejes floja la línea" };
const OPEN_ERRORS: Readonly<Partial<Record<CommandError, string>>> = { not_available_here: "Ahí no hay suficiente agua" };
const { clamp, smoothstep } = MathUtils;

const CAUSES: Readonly<Record<DeathCause, string>> = { hunger: "de hambre", oxygen: "por falta de oxígeno", temperature: "por la temperatura del agua", dirty: "por el agua sucia", disease: "por la enfermedad", natural: "de forma natural" };
/** Cada puñado tarda esto en salir de la mano. */
const TOSS_SECONDS = 0.95, TOSS_RELEASE = 0.55, HANDFULS = 2;

/** Tramo de viaje que se reporta de una vez a las reglas, en kilómetros. */
const LEG_KM = 0.03, STALL_SECONDS = 2.2, JAM_SECONDS = 3.5, JAM_METRES = 1, LAKE_IN_SIGHT = 115, VALLEY_IN_SIGHT = 310;
/** Hasta dónde se sigue dibujando la granja en la que no se está, y cada cuánto se pone al día. */
const FARM_IN_SIGHT = 190, FAR_REFRESH_SECONDS = 1.5;
/** Mejora que procesa la cosecha de cada granja. */
const PLANT_OF: Readonly<Record<RegionId, string>> = { valley: "plant", highlands: "smokehouse" };
const CABIN_SPAWN = { x: CABIN_DOOR.x + 0.6, z: CABIN_DOOR.z - 0.4, facing: 1.6 };
const REGION_IDS: readonly RegionId[] = ["valley", "highlands"];

const SHOP_HINT: Readonly<Record<ShopId, string>> = { feed: "Comprar en la forrajera", gear: "Comprar en la ferretería", fish: "Vender en la pescadería", fuel: "Cargar gasolina", dealer: "Entrar a Vehículos Robles", market: "Tu puesto en el mercado", portal: "Vender en El Portal", central: "Vender en la central de abastos", office: "Trámites y préstamos", fonda: "Vender en la fonda", capital: "Carretera a la capital" };
/** Comprador que atiende en cada local, para saber su horario. */
const BUYER_AT: Readonly<Partial<Record<ShopId, string>>> = { fish: "ciudad", portal: "portal", central: "central", fonda: "fonda" };

type Mode = "title" | "play" | "panel" | "catch" | "sleep" | "dress";

export class Game {
  readonly stage: Stage;
  readonly player: Player;
  readonly rig: CameraRig;
  readonly fishing: FishingView;
  readonly legend: LegendShadow;
  sim: Simulation = createSimulation({ seed: 1 });
  mode: Mode = "title";
  readonly #input: Input;
  readonly #padFocus: PadFocus;
  readonly #audio = new GameAudio();
  readonly #sky: Sky;
  readonly #water: Water;
  readonly #vegetation: Vegetation;
  readonly #buildings: Buildings;
  readonly #colliders = new Colliders();
  readonly #life: Life;
  readonly #east: EastWorld;
  readonly #highlands: SierraWorld;
  readonly #valley = new Group();
  readonly #fleet: Fleet;
  readonly #people: People;
  readonly #crews: Readonly<Record<RegionId, CrewScene>>;
  readonly #sierraRoot = new Group();
  #farRefresh = 0;
  #riding: string | null = null;
  #stalled = 0;
  /** Desde dónde lleva rato acelerando sin moverse, y cuánto. */
  #jam = { x: 0, z: 0, seconds: 0 };
  #bumpClock = 0;
  #skidClock = 0;
  /** Tienda abierta: decide qué vehículo de afuera cuenta. */
  #shop: ShopId | null = null;
  #zone: Zone = "valley";
  readonly #lamps: Lamps;
  /** Vidrios de todas las ventanas y faroles: se encienden juntos. */
  readonly #glow = glassMaterial();
  readonly #drops: Droplets;
  readonly #hero: Character;
  readonly #merchant: Character;
  readonly #buyer: Character;
  readonly #farms: Readonly<Record<RegionId, FarmScene>>;
  readonly #hud = new Hud();
  readonly #panels: Panels;
  readonly #host: PanelHost;
  readonly #cover = h("div");
  readonly #card = h("div");
  /** Luz suave que aclara al pescador cuando muestra su captura. */
  readonly #fill = new PointLight("#ffe2b8", 0, 6, 1.4);
  readonly #veil = h("div", { class: "veil" });
  readonly #storage = new BrowserStorage();
  #settings = loadSettings();
  #slot: Slot = "principal";
  #saved: SaveFile | null = null;
  #time = 0;
  readonly #lake: FishingWater = { level: 0, ripple: (x, z, strength) => { this.#water.ripple(x, z, strength); } };
  readonly #lagoon: FishingWater = { level: LAGOON.level, ripple: (x, z, strength) => { this.#highlands.lagoon.ripple(x, z, strength); } };
  #autosave = 0;
  #primary = false;
  #thunder = 8;
  #rodId = "";
  #kitOut = false;
  readonly #thumbnails: ReadonlyMap<string, string>;
  #backpackId: string | null | undefined = undefined;
  #calmAfterCatch = 0;
  #handsKey = "";
  /** Aspecto que lleva puesto el modelo. */
  #worn: Look | null = null;
  /** El creador se arma la primera vez que se abre. */
  #wardrobe: Wardrobe | null = null;
  readonly #photographer: Photographer;
  #selfie: { readonly look: Look; readonly url: string } | null = null;
  /** Todavía no hay partida en curso: portada, o creador de una nueva. Nada se guarda. */
  #idle = true;
  #toss: { siteId: string; kg: number; time: number; thrown: number } | null = null;
  #dark = 0;
  /** Granja donde anda el jugador. En la carretera y la ciudad cuenta como el valle. */
  get #region(): RegionId { return regionAt(this.player.position.x, this.player.position.z); }
  get #farm(): FarmScene { return this.#farms[this.#region]; }
  get #crew(): CrewScene { return this.#crews[this.#region]; }
  #farmOf(siteId: string): FarmScene { return this.#farms[pondIn(this.sim.snapshot(), siteId)?.region ?? "valley"]; }
  get crewScene(): CrewScene { return this.#crew; }
  get fleet(): Fleet { return this.#fleet; }
  get colliders(): Colliders { return this.#colliders; }
  deckOf(siteId: string): ReturnType<FarmScene["deckOf"]> { return this.#farmOf(siteId).deckOf(siteId); }
  get spots(): EastWorld["spots"] { return this.#east.spots; }
  get buyerSpot(): typeof BUYER_SPOT { return BUYER_SPOT; }
  /** Lo que pasó en la granja mientras se dormía: se lee al despertar. */
  #news: Map<string, number> | null = null;
  readonly #crewNews: CrewLogEntry[] = [];
  /** Salarios de este cuadro: se muestran juntos. */
  #wages = 0;
  #frames = 0;
  #frameSeconds = 0;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.stage = new Stage(canvas);
    const { scene, camera, renderer } = this.stage;
    this.#sky = new Sky(scene);
    this.#lamps = new Lamps(scene);
    const valley = this.#valley, terrain = createTerrain(valley);
    scene.add(valley);
    // El cerro lejano se ve también desde la carretera
    scene.add(terrain.far);
    this.#vegetation = createVegetation(valley, terrain.far, this.#colliders);
    this.#buildings = createBuildings(valley, this.#colliders, this.#lamps, this.#glow);
    this.#water = new Water(scene);
    this.#drops = new Droplets(scene);
    scene.add(this.#sierraRoot);
    createBuyerTruck(valley, this.#colliders);
    this.#farms = { valley: new FarmScene(valley, VALLEY_FARM(terrain, this.#vegetation), this.#colliders, this.#drops), highlands: new FarmScene(this.#sierraRoot, SIERRA_FARM, this.#colliders, this.#drops) };
    this.#east = new EastWorld(scene, this.#colliders, this.#lamps, this.#glow);
    this.#highlands = new SierraWorld(scene, this.#colliders, this.#lamps, this.#glow);
    this.#fleet = new Fleet(scene, this.#colliders, this.#east.spots.display);
    this.#crews = { valley: new CrewScene(scene, valley, REGIONS.valley, this.#colliders, this.#farms.valley, this.#fleet), highlands: new CrewScene(scene, this.#sierraRoot, REGIONS.highlands, this.#colliders, this.#farms.highlands, this.#fleet) };
    this.#people = new People(scene, this.#colliders, this.#east.spots);
    this.#life = new Life(scene, this.#water, this.#drops, this.#buildings.boat);
    this.#hero = new Character(outfitOf(newLook()), { detail: "fine", rod: true });
    this.#merchant = new Character(neighbor({ shirt: PAL.teal, trousers: PAL.trunk, boots: PAL.leather, skin: new Color("#9c6644"), hair: new Color("#4a423d"), hat: null, apron: PAL.cream, bun: true, build: 1.14 }));
    this.#buyer = new Character(neighbor({ shirt: PAL.cream, trousers: PAL.leather, boots: PAL.trunk, skin: new Color("#8f5d3e"), hair: new Color("#5a534d"), hat: PAL.wood, apron: null, bun: false, build: 1.12 }));
    scene.add(this.#hero.root, this.#merchant.root, this.#buyer.root, this.#fill);
    const b = BUYER_SPOT;
    this.#buyer.root.position.set(b.x, groundHeight(b.x, b.z), b.z);
    this.#buyer.root.rotation.y = b.yaw;
    this.#colliders.addCircle(b.x, b.z, 0.3);
    const m = this.#buildings.merchantSpot;
    this.#merchant.root.position.set(m.x, m.y, m.z);
    this.#merchant.root.rotation.y = m.yaw;
    this.#merchant.root.scale.setScalar(0.95);

    this.player = new Player(this.#hero, this.#colliders);
    this.rig = new CameraRig(camera, this.#colliders);
    this.fishing = new FishingView(scene, this.#hero, (x, z) => (inSierra(x, z) ? this.#lagoon : this.#lake), this.#drops, this.#colliders);
    this.legend = new LegendShadow(scene, (x, z) => (inSierra(x, z) ? this.#lagoon : this.#lake), this.#drops);
    this.#input = new Input(canvas);
    this.#padFocus = new PadFocus(ui);
    this.#thumbnails = renderThumbnails(renderer);
    this.#photographer = new Photographer(renderer, 200, 220);
    this.#host = {
      sim: () => this.sim, thumbnails: this.#thumbnails, settings: () => this.#settings, persistent: this.#storage.persistent, trial: () => this.#slot === "prueba",
      changeSettings: (patch) => { this.#changeSettings(patch); }, close: () => { this.#closePanel(); }, saveNow: () => this.#save(), toTitle: () => { void this.#toTitle(); },
      resolveCatch: (keep) => { this.#resolveCatch(keep); }, sound: (name) => { this.#audio[name](); }, farmSound: (name) => { this.#audio[name](); },
      feed: (siteId, kg) => { this.#closePanel(); this.#startToss(siteId, kg); },
      stock: (siteId) => { this.#stock(siteId); },
      harvest: (siteId, share, live) => { this.#closePanel(); this.#do(this.sim.dispatch("farm.harvest", { siteId, share, live })); },
      poured: (siteId) => { this.#closePanel(); this.#audio.pour(); this.#farmOf(siteId).pour(siteId); },
      vehicleNear: () => this.#vehicleNear(), shedNear: (id) => { const p = this.#fleet.position(id); if (p === null) return false; const shed = this.#farms[regionAt(p.x, p.z)].place.shed; return Math.hypot(p.x - shed.x, p.z - shed.z) < 16; },
      region: () => this.#region,
      playerAt: () => this.#here(), delivery: () => { this.#fleet.sync(this.sim.snapshot().travel); const d = this.#east.spots.delivery; return this.#fleet.nearest(d.x, d.z, 1.2) === null ? d : { ...d, x: d.x - 4.4 }; },
      tow: (id, to) => { void this.#tow(id, to); }, capitalTrip: (id, shares) => { void this.#capitalTrip(id, shares); },
      portrait: portraitStudio(renderer), showWorker: (id, inPerson) => { this.#panels.showWorker(id, inPerson); }, showCrew: () => { this.#panels.show("notebook", "crew"); },
      selfPortrait: () => { const { look } = this.sim.snapshot(); if (this.#selfie?.look !== look) this.#selfie = { look, url: this.#photographer.shoot(outfitOf(look), { crop: "bust", yaw: 0.3 }) }; return this.#selfie.url; },
      dressUp: () => { this.#panels.hide(); this.#dressUp(() => { this.#openPanel("notebook", "pack"); }); },
    };
    this.#panels = new Panels(this.#host);
    ui.append(this.#hud.root, this.#card, this.#panels.root, this.#cover, this.#veil);
    this.#wire();
    this.#applySettings();
    this.#respawn();
    this.#subscribe();
  }

  /** Busca una partida y muestra la portada. La de prueba vive en su propio lugar: la del jugador no se lee ni se escribe mientras tanto. */
  async start(slot: Slot = "principal"): Promise<void> {
    let problem = "";
    this.#slot = slot;
    try { await this.#open(() => this.#storage.read(slot)); } catch (error) {
      console.warn("Partida guardada ilegible", error);
      try {
        await this.#open(() => this.#storage.readBackup(slot));
        problem = this.#saved ? "La última partida guardada estaba dañada. Recuperamos la de unos minutos antes." : UNREADABLE;
      } catch (worse) { console.warn("Respaldo ilegible", worse); problem = UNREADABLE; }
    }
    this.#sky.snap(this.sim.snapshot().weather);
    this.#drawCover(false, problem);
  }

  async #open(read: () => Promise<SaveFile | null>): Promise<void> {
    this.#saved = null;
    this.#renew();
    const save = await read();
    if (!save) return;
    this.sim = createSimulation({ save });
    this.#saved = save;
    this.#subscribe();
  }

  #renew(): void {
    this.sim = createSimulation({ seed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 1, trial: this.#slot === "prueba" });
    this.#subscribe();
    this.#hud.forget();
    this.#wages = 0; this.#fled = null; this.#toss = null;
  }

  /** Guarda lo que se pueda cuando algo falla sin remedio. */
  rescue(): void { if (!this.#idle) void this.#save(); }

  // ---------- Portada, partidas y guardado ----------

  #drawCover(confirming = false, problem = ""): void {
    const s = this.sim.snapshot(), hasSave = this.#saved !== null, trial = this.#slot === "prueba";
    const start = (fresh: boolean) => (): void => { this.#audio.unlock(); if (fresh) this.#create(); else this.#begin(null); };
    const buttons = confirming
      ? [h("button", { class: "main", onclick: start(true) }, "Sí, empezar de cero"), h("button", { onclick: () => { this.#drawCover(); } }, "No, volver")]
      : hasSave ? [h("button", { class: "main", onclick: start(false) }, "Continuar"), h("button", { onclick: () => { this.#drawCover(true); } }, "Nueva partida")]
        : [h("button", { class: "main", onclick: start(true) }, "Empezar")];
    if (!confirming) buttons.push(h("button", { onclick: () => { void this.start(trial ? "principal" : "prueba"); } }, trial ? "Volver a tu partida" : "Partida de prueba"));
    const about = trial ? "Para conocer todo el juego sin esperar. Se guarda aparte: tu partida queda como la dejaste." : null;
    this.#cover.replaceChildren(h("div", { class: "cover" }, h("h1", {}, "Aqua", h("br"), "Life"),
      h("p", {}, hasSave || trial ? `${trial ? "Partida de prueba" : "Tu partida"}: día ${s.date.day + 1}, ${money(s.moneyCents)} en la bolsa.` : "Una casa vieja, una caña de bambú y un lago entero por delante."),
      h("div", { class: "choices" }, ...buttons),
      confirming ? h("p", { class: "warn" }, trial ? "La partida de prueba se borra y empieza otra. La tuya no se toca." : "La partida actual se borra y no se puede recuperar.") : problem ? h("p", { class: "warn", role: "alert" }, problem) : about ? h("p", { class: "note" }, about) : null));
    this.#cover.querySelector("button")?.focus();
  }

  /** Partida nueva: primero se elige quién la juega. La anterior no se borra hasta que lo confirme. */
  #create(): void {
    this.#fitting({ look: newLook(), title: "¿Quién llega al lago?", about: "Elige un personaje o ármalo a tu gusto. Después podrás cambiarlo en casa.", confirm: "Empezar así", cancel: "Volver", done: (look) => { this.#begin(look); }, back: () => { this.#setMode("title"); this.#drawCover(); } }, "who");
  }
  /** A media partida: en casa, o desde la mochila. */
  #dressUp(after: () => void): void {
    this.#fitting({ look: this.sim.snapshot().look, title: "Cambiarte", about: "No cuesta nada y no cambia cómo pescas.", confirm: "Listo", cancel: "Dejarlo como estaba", done: (look) => { this.#do(this.sim.dispatch("player.dress", { look })); this.#hud.root.hidden = false; after(); void this.#save(); }, back: () => { this.#hud.root.hidden = false; after(); } }, "top");
  }
  #fitting(...[fitting, tab]: Parameters<Wardrobe["open"]>): void {
    if (!this.#wardrobe) { this.#wardrobe = new Wardrobe(this.stage.renderer, fitting.look, (name) => { this.#audio[name](); }); this.#cover.after(this.#wardrobe.root); }
    this.#cover.replaceChildren();
    this.#hud.root.hidden = true;
    this.#setMode("dress");
    this.#wardrobe.open(fitting, tab);
  }

  /** Sigue la partida guardada o, con un aspecto, empieza otra desde cero. */
  #begin(look: Look | null): void {
    if (look) { void this.#storage.remove(this.#slot); this.#renew(); this.sim.dispatch("player.dress", { look }); this.#sky.snap(this.sim.snapshot().weather); }
    this.#idle = false;
    this.#restore();
    this.#cover.replaceChildren();
    this.#hud.root.hidden = false;
    this.#setMode("play");
    void this.#save();
  }

  #here(): Place { return { x: this.player.position.x, z: this.player.position.z, yaw: this.player.facing }; }

  /** Vuelve a donde quedó la partida, a pie o manejando. */
  #restore(): void {
    const { travel } = this.sim.snapshot();
    this.#respawn();
    this.#fleet.sync(travel);
    if (travel.driving !== null) { this.#mount(travel.driving, travel.place); return; }
    if (travel.place) this.#stand(travel.place);
  }
  #stand({ x, z, yaw }: Place): void {
    this.player.place(x, z, yaw);
    this.rig.yaw = yaw;
    this.rig.snap(this.player.position, 1.45);
  }

  #respawn(region: RegionId = "valley"): void {
    const at = region === "valley" ? SPAWN : CABIN_SPAWN;
    this.#riding = null;
    this.fishing.reset();
    this.player.place(at.x, at.z, at.facing);
    this.rig.yaw = at.facing;
    this.rig.pitch = 0.16;
    this.rig.snap(this.player.position, 1.45);
  }

  async #toTitle(): Promise<void> {
    await this.#save();
    this.#idle = true;
    this.#panels.hide();
    this.#hud.root.hidden = true;
    this.#setMode("title");
    this.#drawCover();
  }

  async #save(): Promise<boolean> {
    this.#autosave = 0;
    if (!this.#idle) this.sim.dispatch("world.place", { at: this.#here(), inCity: inCity(this.player.position.x, this.player.position.z) });
    const save = this.sim.save();
    try { await this.#storage.write(this.#slot, save); this.#saved = save; return this.#storage.persistent; } catch (error) { console.warn("No se pudo guardar", error); return false; }
  }

  // ---------- Conexiones ----------

  #subscribe(): void {
    const { sim } = this, audio = this.#audio;
    sim.on("fishing.nibble", () => { this.fishing.nibble(); audio.nibble(); });
    sim.on("fishing.bite", () => { this.fishing.bite(); audio.bite(); this.#hud.notify("¡Pica!", 1.4, true); });
    sim.on("fishing.hooked", ({ strength, legendId }) => { audio.hook(); this.fishing.showHooked(strength, legendId); if (legendId) this.legend.hide(); this.#hud.notify(legendId ? `¡Es ${this.#legendName(legendId)}!` : strength > 0.7 ? "¡Es grande!" : "¡Enganchado!", legendId ? 2.4 : 1.2, legendId !== null); });
    sim.on("fishing.lost", ({ reason }) => {
      this.fishing.reset();
      if (reason === "line_snapped") audio.snap(); else audio.escape();
      const fled = this.#fled;
      this.#fled = null;
      this.#hud.notify(fled ? `${reason === "line_snapped" ? "Reventó la línea" : reason === "escaped" ? "Se soltó" : reason === "too_early" ? "Muy pronto: lo espantaste" : "Tardaste en clavar"}. ${this.#legendName(fled, true)} se fue por hoy${reason === "line_snapped" || (reason === "escaped" && sim.snapshot().gear.rodId !== "rod_carbon") ? ". Con una caña más fuerte será otra cosa" : ""}` : LOST[reason] ?? "", fled ? 4 : 2.8);
    });
    sim.on("legend.lured", () => { this.legend.lure(); this.#hud.notify("La sombra cambia de rumbo. No te muevas", 3); });
    sim.on("legend.ignored", ({ why }) => { this.legend.ignore(); this.#hud.notify(why === "bait" ? "La sombra pasó de largo: querrá otra carnada" : "La sombra no se acerca a tan poca agua: lanza más adentro", 3.4); });
    sim.on("legend.fled", ({ legendId }) => { this.#fled = legendId; this.legend.flee(this.fishing.bobber.position); audio.splash(1); });
    sim.on("legend.caught", ({ legendId, weightKg, isFirst }) => {
      this.fishing.land(legendId, weightKg, true);
      this.legend.hide();
      audio.caught(true);
      this.#hud.clearNotice();
      this.#setMode("catch");
      this.#card.replaceChildren(Panels.legendCard(this.#host, { id: legendId, weightKg, isFirst, bestKg: sim.snapshot().legends.find((l) => l.id === legendId)?.bestKg ?? 0 }));
    });
    sim.on("fishing.caught", (e) => {
      this.fishing.land(e.speciesId, e.weightKg);
      audio.caught(e.isNew || e.isRecord);
      const { fishing } = sim.snapshot();
      this.#hud.clearNotice();
      this.#setMode("catch");
      this.#card.replaceChildren(Panels.catchCard(this.#host, { ...e, fits: fishing.phase === "landed" && fishing.fits }));
    });
    sim.on("money.changed", ({ deltaCents, reason }) => {
      if (this.#news) return;
      // La raya se paga al amanecer; lo demás del personal suena solo si pasa cerca
      if (reason === "wages" && this.mode !== "panel") this.#wages += deltaCents;
      else { audio.coins(); this.#hud.moneyDelta(deltaCents); }
      void this.#save();
    });
    sim.on("crew.report", (entry) => {
      if (this.#news) { this.#crewNews.push(entry); return; }
      if (isLoud(entry.kind)) this.#hud.queue(crewLine(entry, (id) => this.#siteName(id)));
      if (entry.kind === "harvested" && entry.siteId) { this.#farmOf(entry.siteId).pour(entry.siteId); if ((entry.region ?? "valley") === this.#region) audio.distantSplash(14, 0); }
    });
    sim.on("crew.quit", ({ name }) => { this.#tell(`${name} renunció: no estaba a gusto con su paga`); });
    sim.on("farm.built", ({ siteId }) => { this.#tell(`El ${this.#siteName(siteId).toLowerCase()} ya tiene agua`); });
    sim.on("farm.deaths", ({ siteId, count, cause }) => {
      const pond = pondIn(sim.snapshot(), siteId), id = pond?.phase === "ready" ? pond.lot?.speciesId : undefined, key = `${id ?? ""}|${cause}|${this.#siteName(siteId)}`;
      if (this.#news) this.#news.set(key, (this.#news.get(key) ?? 0) + count);
      else this.#hud.queue(this.#deathLine(key, count));
    });
    sim.on("farm.sick", ({ siteId }) => { this.#tell(`Hay peces enfermos en el ${this.#siteName(siteId).toLowerCase()}`); });
    sim.on("farm.cured", ({ siteId }) => { this.#tell(`Los peces del ${this.#siteName(siteId).toLowerCase()} ya están sanos`); });
    sim.on("farm.sized", ({ siteId }) => { this.#tell(`Los peces del ${this.#siteName(siteId).toLowerCase()} ya dan la talla`); });
    sim.on("farm.feederEmpty", ({ siteId }) => { this.#tell(`Se vació el comedero del ${this.#siteName(siteId).toLowerCase()}`); });
    sim.on("farm.fryLost", () => { this.#tell("Los alevines de la bolsa se quedaron sin oxígeno"); });
    sim.on("farm.creditPaid", ({ cents }) => { this.#hud.queue(`Pagaste ${money(cents)} a la cooperativa`); });
    sim.on("farm.harvested", ({ siteId, speciesId, count, kg, fry, live }) => {
      audio.splash(1); audio.bag(); this.#farmOf(siteId).pour(siteId);
      this.#hud.queue(`Cosechaste ${count} ${plural(speciesId, count)}, ${kg < 100 ? kg.toFixed(1) : Math.round(kg)} kg ${live ? "vivos en la tina de espera" : "en hielo junto a la bodega"}`);
      if (fry > 0) this.#hud.queue(`En la red salieron ${fry} crías: puedes sembrarlas otra vez`);
      void this.#save();
    });
    const client = (id: string): string => market.clients.find((c) => c.id === id)?.name ?? id;
    sim.on("market.shock", ({ id }) => { const n = market.shocks.list.find((k) => k.id === id); if (n) this.#tell(`${n.name}. ${n.text}`.replace(/\.$/, "")); });
    sim.on("market.rivalSold", ({ rivalId, speciesId, kg }) => { this.#tell(`${market.rivals.find((r) => r.id === rivalId)?.name ?? ""} vendió ${Math.round(kg)} kg de ${(species.find((k) => k.id === speciesId)?.name ?? "").toLowerCase()}: el precio bajó en la ciudad`); });
    sim.on("contract.offered", ({ clientId }) => { if (sim.snapshot().travel.visitedCity) this.#tell(`${client(clientId)} te propone un pedido. Míralo en la libreta`); });
    sim.on("contract.delivered", ({ clientId, cents, finished }) => { this.#hud.queue(finished ? `Cumpliste con ${client(clientId)}: ${money(cents)} y su confianza` : `Entregaste a ${client(clientId)} por ${money(cents)}`); void this.#save(); });
    sim.on("contract.missed", ({ clientId, penaltyCents, cancelled }) => { this.#tell(`Fallaste la entrega a ${client(clientId)} y pagaste ${money(penaltyCents)}${cancelled ? ". Se terminó el pedido" : ""}`); });
    sim.on("stall.closed", ({ kg, netCents }) => { this.#tell(kg > 0.05 ? `El puesto vendió ${kg.toFixed(1)} kg y te deja ${netCents < 0 ? "−" : ""}${money(Math.abs(netCents))}` : "El puesto no vendió nada hoy"); });
    sim.on("upgrade.ready", ({ upgradeId }) => { this.#tell(`Ya está listo tu ${(market.upgrades.find((u) => u.id === upgradeId)?.name ?? "").toLowerCase()}`); });
    sim.on("vehicle.stalled", () => { this.#stalled = STALL_SECONDS; audio.stall(); this.#hud.notify("Se apagó el motor. Necesita servicio en el taller", 2.6); });
    sim.on("vehicle.empty", ({ vehicleId }) => { audio.stall(); this.#hud.notify(`${capital(theVehicle(vehicleId))} se quedó sin combustible. Avanza despacio o pide la grúa en la libreta`, 4); });
    sim.on("vehicle.worn", ({ vehicleId }) => { this.#hud.queue(`${capital(theVehicle(vehicleId))} ya falla: ${gender(vehicleId, "llévalo", "llévala")} al taller de San Jacinto`); });
    sim.on("vehicle.bought", ({ vehicleId }) => { this.#hud.queue(`${capital(theVehicle(vehicleId))} ya es ${gender(vehicleId, "tuyo", "tuya")}. Te espera frente a la agencia`); void this.#save(); });
    sim.on("farm.stream", ({ dry, days }) => { if (sim.snapshot().commerce.company.highlands) this.#tell(dry ? `El arroyo de la sierra bajó mucho. Durará unos ${days} días: reparte bien el agua entre los canales` : "El arroyo de la sierra volvió a su nivel"); });
    sim.on("plant.done", ({ region, speciesId, form, kg }) => { this.#tell(`${goodsName(speciesId, form)}: ${Math.round(kg)} kg listos ${region === "valley" ? "en la bodega" : "en la sierra"}`); });
    sim.on("company.level", ({ level }) => { this.#audio.caught(true); this.#hud.queue(`Ya eres: ${company.levels[level]?.name ?? ""}`); void this.#save(); });
    sim.on("company.audit", ({ passed, fault, siteId, lost }) => { this.#tell(passed ? "Pasaste la inspección del Sello Agua Limpia" : `La inspección encontró ${fault === "sick" ? "peces enfermos" : fault === "dirty" ? "agua sucia" : "demasiados peces"}${siteId ? ` en ${this.#siteName(siteId).toLowerCase()}` : ""}${lost ? " y perdiste el sello" : ". A la segunda se pierde el sello"}`); });
    sim.on("company.tax", ({ cents }) => { this.#tell(`Pagaste ${money(cents)} de impuestos de la estación`); });
    sim.on("company.loanPaid", () => { this.#tell("Terminaste de pagar tu préstamo"); });
    sim.on("company.loanLate", ({ feeCents }) => { this.#tell(`No alcanzó para el abono del préstamo: te cobraron ${money(feeCents)} de recargo`); });
    sim.on("weather.changed", ({ weather }) => { if (this.mode === "play") this.#hud.notify({ clear: "Se despeja el cielo", cloudy: "Se nubla", rain: "Empieza a llover", storm: "Viene tormenta", fog: "Baja la niebla" }[weather]); });
  }

  #wire(): void {
    const audio = this.#audio;
    this.#hero.onFootfall((side) => { this.#footstep(side); });
    for (const id of REGION_IDS) this.#farms[id].onSplash = (x, z, power) => { const dx = x - this.player.position.x, dz = z - this.player.position.z; audio.distantSplash(Math.hypot(dx, dz) + 26 * (1 - Math.min(1, power * 3)), clamp(-Math.sin(Math.atan2(dx, dz) - this.rig.yaw), -0.9, 0.9)); };
    this.#life.onJump = (at) => { const d = at.clone().sub(this.player.position), side = Math.sin(Math.atan2(d.x, d.z) - this.rig.yaw); audio.distantSplash(d.length(), clamp(-side, -0.9, 0.9)); };
    this.fishing.onSplashdown = (distanceM, depthM) => {
      const result = this.sim.dispatch("fishing.cast", { distanceM, depthM, region: this.#region, legendId: this.legend.near(this.fishing.bobber.position.x, this.fishing.bobber.position.z) });
      if (!result.ok) this.#hud.notify(OPEN_ERRORS[result.error] ?? "Ahora no se puede lanzar");
      return result.ok;
    };
    this.legend.onRoll = (at, first) => {
      const dx = at.x - this.player.position.x, dz = at.z - this.player.position.z, away = Math.hypot(dx, dz);
      audio.distantSplash(away * 0.45, clamp(-Math.sin(Math.atan2(dx, dz) - this.rig.yaw), -0.9, 0.9));
      if (first && away < 34 && this.mode === "play" && this.#riding === null) this.#hud.notify("Algo enorme asomó el lomo en el agua", 3.2, true);
    };
    this.fishing.onEvent = (event) => {
      if (event === "cast") audio.cast();
      else if (event === "splashdown") audio.splash(0.3);
      else if (event === "runSplash") audio.splash(0.35);
      else if (event === "releaseSplash") audio.splash(0.9);
      else this.#hud.notify("Lanza hacia el agua");
    };
    this.#input.onPrimary = (down) => { this.#onPrimary(down); };
    this.#input.onAction = (action) => { this.#onAction(action); };
    this.#input.onCycle = (step) => { this.#cycleSlot(step); };
    this.#input.onLockLost = () => { if (this.mode === "play") this.#openPanel("menu"); };
    document.addEventListener("visibilitychange", () => { audio.setMuted(document.hidden); if (document.hidden && !this.#idle) void this.#save(); });
    window.addEventListener("pagehide", () => { if (!this.#idle) void this.#save(); });
  }

  #changeSettings(patch: Partial<Settings>): void {
    const quality = this.#settings.quality;
    this.#settings = { ...this.#settings, ...patch };
    saveSettings(this.#settings);
    this.#applySettings(quality !== this.#settings.quality);
  }

  /** Ajusta la imagen al equipo. En automático baja también el nivel de detalle y lo recuerda para la próxima vez. */
  govern(seconds: number): void {
    const s = this.#settings, lower = this.stage.govern(seconds, s.quality === "auto" && this.mode !== "title" && this.mode !== "dress");
    if (lower === null) return;
    this.#settings = { ...s, autoQuality: lower };
    saveSettings(this.#settings);
    this.#applySettings();
  }

  /** Muestra el ritmo real de cuadros y la resolución que se está dibujando. */
  measure(seconds: number): void {
    this.#frames++;
    this.#frameSeconds += seconds;
    if (this.#frameSeconds < 0.5) return;
    const canvas = this.stage.renderer.domElement;
    this.#hud.showFps(this.#settings.showFps ? `${Math.round(this.#frames / this.#frameSeconds)} fps, ${canvas.width}×${canvas.height}` : null);
    this.#frames = this.#frameSeconds = 0;
  }

  #applySettings(withQuality = true): void {
    const s = this.#settings;
    if (withQuality) this.stage.setQuality(s.quality === "auto" ? s.autoQuality : s.quality, this.#sky, this.#water, this.#vegetation);
    device.keys = s.keys;
    this.rig.sensitivity = s.sensitivity;
    this.#audio.setVolumes(s);
    document.documentElement.style.setProperty("--ui", String(s.textSize));
  }

  // ---------- Acciones ----------

  /** El paso suena según el suelo y deja huella: salpica en la orilla y levanta polvo al correr en tierra seca. */
  #footstep(side: 0 | 1): void {
    const surface = this.player.surface(), { position, facing } = this.player, { running } = this.#input;
    this.#audio.footstep(surface, running);
    const s = side === 0 ? 0.09 : -0.09, x = position.x + Math.cos(facing) * s, z = position.z - Math.sin(facing) * s;
    if (surface === "water" && lakeShape(x, z) < 1.1) { this.#drops.splash(x, z, running ? 0.32 : 0.12); this.#water.ripple(x, z, running ? 0.9 : 0.5); }
    else if (running && (surface === "sand" || surfaceAt(x, z) === "dirt") && surface !== "wood" && surface !== "stone" && this.#sky.rain < 0.1) this.#fleet.dust.puff(new Vector3(x, position.y + 0.05, z), 0.1, "#b59a78", 0.25, 0.7);
  }

  #setMode(mode: Mode): void { this.mode = mode; this.#input.setPlaying(mode === "play"); if (mode !== "play") this.#primary = false; }

  #openPanel(name: PanelName, tab?: BookTab): void {
    if (this.fishing.aiming) this.fishing.reset();
    this.#setMode("panel");
    this.#panels.show(name, tab);
  }

  #openShop(shop: ShopId): void { this.#shop = shop; this.#setMode("panel"); this.#panels.showCity(shop); }
  #openCargo(vehicleId: string): void { this.#shop = null; this.#setMode("panel"); this.#panels.showCargo(vehicleId); }

  #closePanel(): void { this.#panels.hide(); this.#audio.paper(); this.#setMode("play"); }

  // ---------- Vehículos ----------

  #vehicle(id: string | null): VehicleView | null { return this.sim.snapshot().travel.vehicles.find((v) => v.id === id) ?? null; }

  /** En las tiendas cuenta el que más carga; en la gasolinera y el taller, el que tiene motor. */
  #vehicleNear(): VehicleView | null {
    if (this.#riding !== null) return this.#vehicle(this.#riding);
    const { x, z } = this.player.position, motor = this.#shop === "fuel" || this.#shop === "dealer" || this.#shop === "capital", reach = this.#shop === "dealer" ? 26 : 16;
    const near = this.sim.snapshot().travel.vehicles.filter((v) => { const p = this.#fleet.position(v.id); return p !== null && Math.hypot(p.x - x, p.z - z) < reach; });
    return near.sort((a, b) => (motor ? Number(b.tankL > 0) - Number(a.tankL > 0) || Number(this.#shop === "capital" && b.longHaul) - Number(this.#shop === "capital" && a.longHaul) || Math.hypot((this.#fleet.position(a.id)?.x ?? 0) - x, (this.#fleet.position(a.id)?.z ?? 0) - z) - Math.hypot((this.#fleet.position(b.id)?.x ?? 0) - x, (this.#fleet.position(b.id)?.z ?? 0) - z) : b.capacityKg - a.capacityKg))[0] ?? null;
  }

  #board(id: string): void {
    const result = this.sim.dispatch("vehicle.board", { vehicleId: id });
    if (!result.ok) { this.#audio.refuse(); this.#hud.notify(result.error === "hands_full" ? "Deja primero lo que cargas" : "Ahora no se puede"); return; }
    this.#mount(id, null);
    this.#audio.door();
    if (id !== "bicycle" && (this.#vehicle(id)?.fuelL ?? 0) > 0) this.#audio.ignition(id === "motorcycle");
    if ((this.#vehicle(id)?.tankL ?? 0) > 0 && (this.#vehicle(id)?.fuelL ?? 0) <= 0) this.#hud.notify("No tiene combustible. Pide la grúa en la libreta, en Vehículos", 3.4);
  }
  /** `at` lo coloca ahí, al reanudar una partida guardada a medio camino. */
  #mount(id: string, at: Place | null): void {
    const drive = this.#fleet.board(id);
    if (!drive) return;
    this.#shop = null;
    if (at) { drive.place(at.x, at.z, at.yaw); this.rig.yaw = at.yaw; }
    this.#riding = id;
    this.#stalled = 0;
    this.#jam = { x: drive.x, z: drive.z, seconds: 0 };
    this.player.carry(drive.x, drive.y, drive.z, drive.yaw);
    if (at) this.rig.snap(this.player.position, 1.6, 6);
  }
  #leave(): void {
    const id = this.#riding, drive = id === null ? null : this.#fleet.drive(id);
    if (id === null || !drive) return;
    if (Math.abs(drive.speed) > 1.6) { this.#hud.notify("Detente para bajar"); return; }
    this.#reportTravel(true);
    if (!this.#do(this.sim.dispatch("vehicle.leave", { at: { x: drive.x, z: drive.z, yaw: drive.yaw } }))) return;
    const spot = this.#fleet.exit(id);
    this.#riding = null;
    this.#fleet.sync(this.sim.snapshot().travel);
    this.player.place(spot.x, spot.z, drive.yaw);
    this.#audio.door();
    void this.#save();
  }

  #reportTravel(all = false): void {
    const drive = this.#riding === null ? null : this.#fleet.drive(this.#riding);
    if (!drive) return;
    const km = drive.travelled * KM_PER_METER;
    if (km < (all ? 0.0005 : LEG_KM)) return;
    this.sim.dispatch("vehicle.drive", { km: Math.min(5, km), offroad: drive.offroad > drive.travelled * 0.5 });
    drive.travelled = drive.offroad = 0;
  }

  #drive(dt: number): void {
    const view = this.#vehicle(this.#riding), playing = this.mode === "play" && dt > 0;
    if (!view) return;
    const { forward, right } = this.#input.move(), motor = view.tankL > 0, engine = motor && (view.fuelL <= 0 || this.#stalled > 0) ? "off" : "running", input = playing ? { throttle: forward, steer: -right, handbrake: this.#input.handbrake } : { throttle: 0, steer: 0, handbrake: true };
    if (this.#stalled > 0 && playing) { this.#stalled -= dt; if (this.#stalled <= 0 && view.fuelL > 0) this.#audio.ignition(view.id === "motorcycle"); }
    const drive = this.#fleet.step(playing ? dt : 0, view, input, engine);
    if (!drive) return;
    this.player.carry(drive.x, drive.y, drive.z, drive.yaw);
    if (Math.hypot(drive.x - this.#jam.x, drive.z - this.#jam.z) > JAM_METRES) this.#jam = { x: drive.x, z: drive.z, seconds: 0 };
    else if (input.throttle !== 0 && engine === "running") this.#jam.seconds += dt;
    this.#bumpClock -= dt; this.#skidClock -= dt;
    if (drive.impact > 2.2 && this.#bumpClock <= 0) {
      this.#bumpClock = 0.5;
      this.#audio.crash(Math.min(1, drive.impact / 14));
      this.sim.dispatch("vehicle.bump", { speedKmh: drive.impact * 3.6 });
    }
    if (this.#skidClock <= 0 && drive.surface === "paved" && Math.abs(drive.speed) > 7 && (input.handbrake || (Math.abs(drive.steer) > 0.92 && Math.abs(drive.speed) > drive.topSpeed * 0.75)) && playing && view.id !== "bicycle") { this.#skidClock = 0.17; this.#audio.skid(); }
    this.#reportTravel();
    this.#audio.drive(dt, playing ? { id: view.id, speed: drive.speed, top: drive.topSpeed, throttle: Math.abs(input.throttle), running: engine === "running", rough: Math.max(0, 0.35 - view.condition) / 0.35, loose: drive.surface !== "paved" } : null);
  }

  get #jammed(): boolean { return this.#riding !== null && this.#jam.seconds > JAM_SECONDS; }
  /** Atorado sin remedio: vuelve al punto libre más cercano del camino, sin cobrar nada. */
  async #backToRoad(): Promise<void> {
    const id = this.#riding, drive = id === null ? null : this.#fleet.drive(id), spot = drive && backOnRoad(drive);
    if (id === null || !drive) return;
    if (!spot) { this.#audio.refuse(); this.#hud.notify("Aquí no hay camino cerca. Pide la grúa en la libreta, en Vehículos", 3.4); return; }
    await this.#fade(() => { if (this.#riding === id) this.#mount(id, spot); }, "De vuelta al camino");
  }

  /** Oscurece, hace algo y vuelve: autobús, grúa. */
  async #fade(act: () => void, text: string): Promise<void> {
    this.#setMode("sleep");
    this.#veil.replaceChildren(h("div", {}, text));
    this.#veil.classList.add("on");
    await new Promise((r) => setTimeout(r, 750));
    act();
    await new Promise((r) => setTimeout(r, 900));
    this.#veil.classList.remove("on");
    this.#setMode("play");
    void this.#save();
  }

  #bus(to: "city" | RegionId): void {
    const { moneyCents, date } = this.sim.snapshot(), [from, until] = city.bus.hours;
    if (date.hour < from || date.hour >= until) { this.#audio.refuse(); this.#hud.notify(`El autobús pasa de ${from}:00 a ${until}:00`); return; }
    if (moneyCents < city.bus.price * 100) { this.#audio.refuse(); this.#hud.notify("No te alcanza para el pasaje"); return; }
    void this.#fade(() => {
      if (!this.#do(this.sim.dispatch("travel.bus", { to }))) return;
      const { bus } = this.#east.spots;
      this.#stand(to === "city" ? { x: bus.x + 2.6, z: bus.z + 1.5, yaw: 1.4 } : to === "highlands" ? { x: SIERRA_STOP.x - 2, z: SIERRA_STOP.z + 0.6, yaw: -0.4 } : { x: VALLEY_STOP.x, z: VALLEY_STOP.z - 1.6, yaw: -Math.PI / 2 });
      this.#sky.snap(this.sim.snapshot().weather);
    }, to === "city" ? `Camino a ${city.name}` : to === "highlands" ? "Subiendo a La Sierra" : "De vuelta al valle");
  }

  /** A dónde lleva el autobús desde cada parada: la primera con E, la otra con F. */
  #busStop(): readonly ("city" | RegionId)[] | null {
    return this.#near(this.#east.spots.bus, 3) ? ["valley", "highlands"] : this.#near(VALLEY_STOP, 2.3) ? ["city", "highlands"] : this.#near(SIERRA_STOP, 2.6) ? ["city", "valley"] : null;
  }

  /** Cinco horas de carretera: ida, venta y regreso. */
  async #capitalTrip(id: string, shares: Readonly<Record<string, number>>): Promise<void> {
    this.#panels.hide();
    this.#reportTravel(true);
    const before = this.sim.snapshot();
    let line = "";
    await this.#fade(() => {
      if (!this.#do(this.sim.dispatch("travel.capital", { vehicleId: id, shares }))) return;
      const { moneyCents, date } = this.sim.snapshot(), gain = moneyCents - before.moneyCents;
      line = `Volviste de la capital a las ${date.hour}:${String(date.minute).padStart(2, "0")}, con ${money(Math.abs(gain))} ${gain >= 0 ? "más" : "menos"}`;
      this.#sky.snap(this.sim.snapshot().weather);
    }, "Camino a la capital");
    if (line) this.#hud.queue(line);
  }

  async #tow(id: string, to: RegionId): Promise<void> {
    this.#panels.hide();
    const riding = this.#riding === id;
    this.#reportTravel(true);
    await this.#fade(() => {
      if (!this.#do(this.sim.dispatch("vehicle.tow", { vehicleId: id, to }))) return;
      if (riding) { this.#riding = null; this.#respawn(to); }
      this.#fleet.sync(this.sim.snapshot().travel);
    }, "La grúa va en camino");
  }

  // ---------- Granja ----------

  #siteName(siteId: string): string { return pondIn(this.sim.snapshot(), siteId)?.name ?? siteId; }
  #deathLine(key: string, count: number): string {
    const [id = "", cause = "natural", place = ""] = key.split("|");
    return `${count === 1 ? "Murió" : "Murieron"} ${count} ${id ? plural(id, count) : count === 1 ? "pez" : "peces"} ${CAUSES[cause as DeathCause]} en el ${place.toLowerCase()}`;
  }
  /** Lo que hizo el equipo mientras se dormía, en pocas líneas: primero lo que salió mal. */
  #crewSummary(): string[] {
    const news = this.#crewNews.splice(0), sum = (kinds: readonly string[], pick: (e: CrewLogEntry) => number): number => news.filter((e) => kinds.includes(e.kind)).reduce((n, e) => n + pick(e), 0);
    const bad = news.filter((e) => isTrouble(e.kind)).map((e) => crewLine(e, (id) => this.#siteName(id))), harvested = sum(["harvested"], (e) => e.kg), sold = sum(["sold", "city_sale", "delivered"], (e) => e.cents), done = [harvested > 0 ? `cosechó ${Math.round(harvested)} kg` : "", sold > 0 ? `vendió por ${money(sold)}` : ""].filter(Boolean);
    return [...bad.slice(0, 2), ...(bad.length > 2 ? [`Hubo ${bad.length - 2} ${bad.length === 3 ? "error" : "errores"} más. Están en la libreta, en Personal`] : []), ...(done.length > 0 ? [`Tu equipo ${done.join(" y ")}`] : [])];
  }

  /** Avisa ahora o, si el jugador duerme, al despertar. */
  #tell(text: string): void { if (this.#news) this.#news.set(text, 0); else this.#hud.queue(text); }

  #do(result: { ok: boolean; error?: CommandError }): boolean { if (!result.ok) { this.#audio.refuse(); this.#hud.notify("Ahora no se puede"); } return result.ok; }

  #stock(siteId: string): void {
    const { hands } = this.sim.snapshot().farm;
    this.#closePanel();
    if (hands?.kind !== "fry" || !this.#do(this.sim.dispatch("farm.stock", { siteId }))) return;
    this.#audio.pour();
    this.#farmOf(siteId).pour(siteId);
    this.#hud.notify(`Soltaste ${hands.count} ${plural(hands.speciesId, hands.count)}`);
    void this.#save();
  }

  #startToss(siteId: string, kg: number): void { if (kg > 0.004 && !this.#toss && !this.sim.snapshot().farm.hands) this.#toss = { siteId, kg, time: 0, thrown: 0 }; }

  /** Ración recomendada sin abrir la hoja del estanque. */
  #quickFeed(s: GameSnapshot): void {
    const siteId = this.#farm.siteNear(this.player.position.x, this.player.position.z, this.rig.yaw), { storeKg, ponds } = farmIn(s, this.#region), pond = ponds.find((p) => p.siteId === siteId);
    if (this.fishing.busy || this.#toss || pond?.phase !== "ready" || !pond.lot) return;
    const kg = Math.min(pond.lot.roomKg, pond.lot.dailyKg, storeKg);
    if (s.farm.hands) this.#hud.notify("Tienes las manos ocupadas");
    else if (storeKg <= 0.01) { this.#audio.refuse(); this.#hud.notify("No queda alimento en la bodega"); }
    else if (pond.lot.roomKg < pond.lot.dailyKg * 0.12) this.#hud.notify("Ya comieron. Si sirves más, se pudre en el agua");
    else this.#startToss(pond.siteId, kg);
  }

  #updateToss(dt: number): void {
    const toss = this.#toss;
    if (!toss) return;
    toss.time += dt;
    const target = this.#farm.aim(toss.siteId, this.player.position);
    if (target) this.player.turnTo(Math.atan2(target.x - this.player.position.x, target.z - this.player.position.z), dt, 9);
    if (toss.time > (toss.thrown + TOSS_RELEASE) * TOSS_SECONDS && toss.thrown < HANDFULS) {
      if (this.#do(this.sim.dispatch("farm.feed", { siteId: toss.siteId, kg: Math.min(toss.kg / HANDFULS, farmIn(this.sim.snapshot(), this.#region).storeKg) }))) { this.#farm.toss(toss.siteId, this.#hero.handPosition()); this.#audio.pellets(); }
      toss.thrown++;
    }
    if (toss.time > HANDFULS * TOSS_SECONDS) this.#toss = null;
  }

  /** Frente a la puerta de la casa, o de la cabaña si ya es suya. */
  #atHome(s: GameSnapshot): boolean { return !this.fishing.busy && (this.#near(this.#buildings.doorPoint, 1.7) || (s.commerce.company.highlands && this.#near(CABIN_DOOR, 1.7))); }
  #near(point: { x: number; z: number }, radius: number): boolean { return Math.hypot(point.x - this.player.position.x, point.z - this.player.position.z) < radius; }

  #onPrimary(down: boolean): void {
    if (this.mode !== "play") return;
    this.#audio.unlock();
    if (this.#riding !== null) return;
    this.#primary = down;
    const { phase } = this.sim.snapshot().fishing;
    if (phase === "idle") {
      const s = this.sim.snapshot(), { inHand, rodId } = s.gear;
      if (this.#toss || s.farm.hands) return;
      if (inHand !== rodId) {
        if (down && inHand === "test_kit") this.#measure(s);
        else if (down && this.#facesWater(s)) { const key = this.#rodKey(s); this.#hud.notify(key === null ? "Pon la caña en la barra desde la mochila, con I" : `Saca la caña con la tecla ${key}`); }
        return;
      }
      if (!down) this.fishing.release();
      else if (!this.fishing.busy && this.#calmAfterCatch <= 0) this.fishing.startAim();
    } else if (down && (phase === "waiting" || phase === "bite")) this.sim.dispatch("fishing.hook", {});
  }

  #onAction(action: Action): void {
    if (this.mode === "catch") { if (action === "interact") this.#resolveCatch(true); else if (action === "release") this.#resolveCatch(false); return; }
    if (this.mode === "panel") { if (action === "menu" || ((action === "notebook" || action === "bag") && this.#panels.open === "notebook")) this.#closePanel(); else if (action.startsWith("slot")) this.#panels.slotKey(Number(action.slice(4)) - 1); return; }
    if (this.mode === "dress") { if (action === "menu") this.#wardrobe?.cancel(); return; }
    if (this.mode !== "play") return;
    const s = this.sim.snapshot();
    switch (action) {
      case "menu": this.#openPanel("menu"); break;
      case "notebook": this.#openPanel("notebook"); break;
      case "bag": this.#openPanel("notebook", "pack"); break;
      case "feed": {
        const stop = this.#riding === null ? this.#busStop() : null;
        if (stop?.[1]) this.#bus(stop[1]); else if (this.#riding === null && this.#atHome(s)) this.#dressUp(() => { this.#setMode("play"); }); else if (this.#riding === null) this.#quickFeed(s); else if (this.#jammed) void this.#backToRoad(); else if (this.#atPump()) this.#openShop("fuel"); else if (this.#atRoadEnd()) this.#openShop("capital");
        break;
      }
      case "horn": if (this.#riding !== null) this.#audio.horn(this.#riding); break;
      case "cargo": { const id = this.#riding ?? this.#reachVehicle(2.4); if (id !== null) this.#openCargo(id); break; }
      case "cancel": if (s.farm.hands) this.#dropHands(s); else if (this.fishing.busy && !this.fishing.casting) { this.sim.dispatch("fishing.cancel", {}); this.fishing.reset(); } break;
      case "interact": this.#interact(s); break;
      case "slot1": case "slot2": case "slot3": case "slot4": case "slot5": this.#takeSlot(s, Number(action.slice(4)) - 1); break;
      case "speed": {
        const speed: TimeSpeed = s.speed === 1 ? 3 : s.speed === 3 ? 6 : 1;
        if (!this.sim.dispatch("time.setSpeed", { speed }).ok) this.#hud.notify(this.#riding === null ? "Recoge la línea para acelerar el tiempo" : "Al manejar, el tiempo va a su paso normal");
        break;
      }
      case "release": break;
    }
  }

  /** El mando mueve al personaje, o el foco si hay portada, tarjeta o panel. */
  #listenPad(dt: number): void {
    const before = this.mode, { pad } = this.#input;
    this.#input.driving = this.#riding !== null;
    this.#input.poll();
    // El botón que abrió un panel no debe apretar además lo que haya dentro
    if (!pad.connected || before === "play" || this.mode !== before) return;
    if (before === "catch") { if (pad.pressed("a")) this.#resolveCatch(true); else if (pad.pressed("b")) this.#resolveCatch(false); return; }
    if (this.#padFocus.update(dt, pad) || pad.pressed("menu")) this.#onAction("menu");
  }

  /** LB y RB: el espacio de al lado, sin pasar por la carnada, que va al anzuelo y no a la mano. */
  #cycleSlot(step: 1 | -1): void {
    const s = this.sim.snapshot(), { bar, held } = s.gear, isBait = (id: string | null | undefined): boolean => items.find((i) => i.id === id)?.kind === "bait";
    let slot = held ?? (step > 0 ? -1 : 0);
    do slot = (slot + step + bar.length) % bar.length; while (isBait(bar[slot]));
    this.#takeSlot(s, slot);
  }

  /** Tecla de la barra: toma lo de ese espacio, o lo guarda si ya estaba en la mano. La carnada va directo al anzuelo. */
  #takeSlot(s: GameSnapshot, slot: number): void {
    if (this.#riding !== null || this.#toss) return;
    const { gear } = s, id = gear.bar[slot] ?? null, item = items.find((i) => i.id === id), refuse = (why: string): void => { this.#audio.refuse(); this.#hud.notify(why); };
    if (this.fishing.busy) { refuse("Recoge la línea para cambiar lo que traes en la mano"); return; }
    if (item?.kind === "bait") {
      const off = gear.activeBait === item.id;
      if (this.#do(this.sim.dispatch("inventory.useBait", { itemId: off ? null : item.id }))) { this.#audio.tap(); this.#hud.showHeld(off ? "Anzuelo solo" : `Carnada: ${item.name.toLowerCase()}`); }
      return;
    }
    if (s.farm.hands) { refuse("Tienes las manos ocupadas"); return; }
    const free = gear.held === slot && id !== null;
    if (!this.#do(this.sim.dispatch("inventory.hold", { slot: free ? null : slot }))) return;
    this.#audio.tap();
    this.#hud.showHeld(free || !item ? "Manos libres" : item.name);
  }

  /** Mide el estanque de enfrente con el estuche en la mano. */
  #measure(s: GameSnapshot): void {
    const siteId = this.#farm.siteNear(this.player.position.x, this.player.position.z, this.rig.yaw), pond = allPonds(s).find((p) => p.siteId === siteId);
    if (pond?.phase !== "ready") { this.#hud.notify("Acércate a un estanque con agua para medirla"); return; }
    this.#audio.tap();
    this.#hud.notify(`${pond.name}: ${pond.water.tempC.toFixed(1)} °C, oxígeno ${pond.water.o2.toFixed(1)} mg/L`, 3.4);
  }

  /** Tecla que saca la caña, o nulo si no está en la barra. */
  #rodKey(s: GameSnapshot): string | null { const slot = s.gear.bar.indexOf(s.gear.rodId); return slot < 0 ? null : String(slot + 1); }

  #shopOpen(s: GameSnapshot, shop: ShopId): boolean {
    const range = shop === "market" ? market.stall.hours : market.buyers.find((b) => b.id === BUYER_AT[shop])?.hours;
    return shop === "capital" ? true : shop === "fuel" ? s.travel.fuelOpen : range ? s.date.hour >= range[0] && s.date.hour < range[1] : s.travel.cityOpen;
  }
  #atPump(): boolean { const drive = this.#riding === null ? null : this.#fleet.drive(this.#riding); return drive !== null && Math.abs(drive.speed) < 1 && this.#near(this.#east.spots.shops.fuel, this.#east.spots.shops.fuel.reach + 2.6); }
  /** Detenido con un vehículo bajo el letrero de la capital. */
  #atRoadEnd(): boolean { const drive = this.#riding === null ? null : this.#fleet.drive(this.#riding), spot = this.#east.spots.shops.capital; return drive !== null && Math.abs(drive.speed) < 1 && this.#near(spot, spot.reach + 1.5); }
  #reachVehicle(reach: number): string | null { return this.#fleet.nearest(this.player.position.x, this.player.position.z, reach); }
  #shopNear(): ShopId | null { return this.#zone !== "city" && this.#zone !== "sierra" ? null : (Object.keys(this.#east.spots.shops) as ShopId[]).find((id) => this.#near(this.#east.spots.shops[id], this.#east.spots.shops[id].reach)) ?? null; }

  #interact(s: GameSnapshot): void {
    if (this.fishing.busy || this.#toss) return;
    if (this.#riding !== null) { this.#leave(); return; }
    const beside = this.#reachVehicle(1.2), shop = this.#shopNear();
    if (beside !== null && (shop === null || shop === "fuel" || shop === "capital")) {
      if (!s.farm.hands) this.#board(beside);
      else if (this.sim.dispatch("cargo.stow", { vehicleId: beside }).ok) { this.#audio.thud(); this.#hud.notify("Subiste la carga"); void this.#save(); }
      else { this.#audio.refuse(); this.#hud.notify("No cabe: ya va llena"); }
      return;
    }
    if (shop !== null) { this.#openShop(shop); return; }
    const stop = this.#busStop();
    if (stop?.[0]) { this.#bus(stop[0]); return; }
    if (this.#near(this.#buildings.counterPoint, 2.1)) { if (s.standOpen) this.#openPanel("shop"); else { this.#audio.refuse(); this.#hud.notify("Doña Meche abre a las 6:00"); } }
    else if (this.#near(this.#buildings.doorPoint, 1.7)) void this.#sleep("valley");
    else if (this.#near(CABIN_DOOR, 1.7)) { if (s.commerce.company.highlands) void this.#sleep("highlands"); else { this.#audio.refuse(); this.#hud.notify("La cabaña viene con la concesión de agua, que se tramita en la caja popular", 3.2); } }
    else if (this.#near(this.#crew.boardPoint, 1.7)) { if (this.#region === "valley" || s.commerce.company.highlands) this.#openPanel("board"); else this.#hud.notify("El tablón está vacío"); }
    else if (this.#workerNear() !== null) { this.#setMode("panel"); this.#panels.showWorker(this.#workerNear() ?? "", true); }
    else if (this.#near(this.#farm.shedPoint, 1.9)) this.#useShed(s);
    else if (s.buyerHere && this.#near(BUYER_SPOT, 2.3)) this.#openPanel("buyer");
    else if (this.#plantNear(s)) { this.#setMode("panel"); this.#panels.showPlant(this.#region); }
    else {
      const siteId = this.#farm.siteNear(this.player.position.x, this.player.position.z, this.rig.yaw);
      if (siteId !== null) { this.#setMode("panel"); this.#panels.showPond(siteId); }
    }
  }

  /** Está frente a la sala de proceso ya terminada de esta granja. */
  #plantNear(s: GameSnapshot): boolean { const id = PLANT_OF[this.#region], at = this.#farm.upgradePoint(id); return at !== null && this.#near(at, 2) && s.commerce.upgrades.some((u) => u.id === id && u.ready); }

  /** Con quién se puede hablar: alguien del equipo, cerca y enfrente. */
  #workerNear(): string | null {
    const { x, z } = this.player.position, id = this.#crew.nearest(x, z, 2.1), at = id === null ? null : this.#crew.position(id);
    if (!at) return null;
    const dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz), yaw = this.player.facing;
    return d < 0.8 || dx * Math.sin(yaw) + dz * Math.cos(yaw) > d * 0.55 ? id : null;
  }

  #useShed(s: GameSnapshot): void {
    if (s.farm.hands?.kind === "feed") { if (this.sim.dispatch("farm.deposit", { region: this.#region }).ok) { this.#audio.thud(); this.#hud.notify(`Bodega: ${Math.round(farmIn(s, this.#region).storeKg + s.farm.hands.kg)} kg de alimento`); void this.#save(); } else { this.#audio.refuse(); this.#hud.notify("La bodega está llena"); } }
    else this.#openPanel("notebook", "ponds");
  }

  /** Soltar es definitivo, así que pide una segunda pulsación. */
  #dropAt = -9;
  #dropHands(s: GameSnapshot): void {
    if (this.#time - this.#dropAt > 3) { this.#dropAt = this.#time; this.#hud.notify(s.farm.hands?.kind === "fry" ? "Q otra vez para soltarlos en el campo: se pierden" : "Q otra vez para tirar el costal: se pierde", 2.8); return; }
    this.#dropAt = -9;
    if (this.sim.dispatch("farm.dropHands", {}).ok) this.#audio.thud();
  }

  async #sleep(where: RegionId): Promise<void> {
    this.#setMode("sleep");
    this.#veil.textContent = "";
    this.#veil.classList.add("on");
    await new Promise((r) => setTimeout(r, 750));
    this.#news = new Map();
    this.sim.dispatch("time.sleep", {});
    this.sim.dispatch("time.setSpeed", { speed: 1 });
    const s = this.sim.snapshot();
    this.#sky.snap(s.weather);
    const lines = [...this.#news].map(([key, count]) => (count > 0 ? this.#deathLine(key, count) : key)).slice(0, 4);
    lines.push(...this.#crewSummary());
    this.#news = null;
    this.#veil.replaceChildren(h("div", {}, `Día ${s.date.day + 1}`, ...lines.map((line) => h("p", {}, `${line}.`))));
    void this.#save();
    await new Promise((r) => setTimeout(r, 1300 + Math.min(5, lines.length) * 1100));
    this.#respawn(where);
    this.#veil.classList.remove("on");
    this.#setMode("play");
  }

  /** Se fue en este mismo instante: el aviso de la pesca perdida lo menciona. */
  #fled: string | null = null;
  /** Su nombre, si ya le contaron la historia. */
  #legendName(id: string, capital = false): string { const known = this.sim.snapshot().legends.find((l) => l.id === id), name = legendOf(id)?.name; return known && name && (known.heard || known.count > 0) ? name : capital ? "Ese gigante" : "un gigante"; }

  #resolveCatch(wanted: boolean): void {
    if (this.mode !== "catch") return;
    const { fishing } = this.sim.snapshot(), keep = wanted && !(fishing.phase === "landed" && fishing.legend);
    if (!this.sim.dispatch("fishing.resolve", { keep }).ok) { this.#audio.refuse(); return; }
    if (keep) this.#audio.bag();
    this.fishing.resolve(keep);
    this.#card.replaceChildren();
    this.#calmAfterCatch = 0.35;
    this.rig.yaw = this.player.facing;
    this.#setMode("play");
    void this.#save();
  }

  // ---------- Bucle ----------

  /** Avanza y prepara un cuadro. `dt` en segundos reales. */
  update(dt: number): void {
    this.#time += dt;
    this.#listenPad(dt);
    if (this.mode === "dress") { this.#wardrobe?.update(dt, this.#input.pad.look.x); return; }
    this.#calmAfterCatch = Math.max(0, this.#calmAfterCatch - dt);
    if (this.mode === "play" || this.mode === "catch") {
      if (this.mode === "play" && this.sim.snapshot().fishing.phase === "reeling") this.sim.dispatch("fishing.reel", { pulling: this.#primary });
      this.sim.advance(dt);
      if (this.#wages !== 0) { this.#hud.moneyDelta(this.#wages); this.#hud.queue(`Pagaste la raya: ${money(-this.#wages)}`); this.#wages = 0; }
      this.#autosave += dt;
      if (this.#autosave > AUTOSAVE_SECONDS && !this.fishing.busy) void this.#save();
    }
    const s = this.sim.snapshot();
    this.#fleet.sync(s.travel);
    this.#updateToss(this.mode === "play" ? dt : 0);
    this.#syncGear(s);
    this.#updatePlayer(dt, s);
    this.#updateWorld(dt, s);
    if (this.mode === "title") return;
    const drive = this.#riding === null ? null : this.#fleet.drive(this.#riding);
    this.#hud.drive(drive ? this.#vehicle(this.#riding) : null, drive?.kmh ?? 0);
    this.#hud.quickbar(s, this.#riding === null && !this.fishing.busy && this.mode !== "catch", this.#thumbnails);
    this.#hud.update(s, this.#region === "highlands" ? s.sierra.airTempC : s.airTempC, currentGoal(s), this.mode === "play" ? this.#hints(s) : [], this.fishing.aiming ? this.fishing.charge : null);
  }

  #syncGear(s: GameSnapshot): void {
    if (s.look !== this.#worn) { this.#worn = s.look; this.#hero.dress(outfitOf(s.look)); }
    if (s.gear.rodId !== this.#rodId) { this.#rodId = s.gear.rodId; this.#hero.rod?.setModel(s.gear.rodId); }
    if (s.gear.backpackId !== this.#backpackId) { this.#backpackId = s.gear.backpackId; this.#hero.setBackpack(s.gear.backpackId !== null); }
    const rodOut = s.gear.inHand === s.gear.rodId;
    if (rodOut !== this.#hero.rodOut && this.mode !== "title") this.#audio.stow(rodOut);
    this.#hero.rodOut = rodOut;
    const kit = s.gear.inHand === "test_kit";
    if (kit !== this.#kitOut) { this.#kitOut = kit; this.#hero.setTool(kit ? kitCaseModel() : null, "pail"); }
    this.#syncHands(s);
  }

  #syncHands(s: GameSnapshot): void {
    const { hands } = s.farm, key = hands === null ? "" : hands.kind === "fry" ? hands.speciesId : "feed";
    if (key === this.#handsKey) return;
    this.#handsKey = key;
    if (hands === null) { this.#hero.setCarry(null); return; }
    if (hands.kind === "fry") { const bag = fryBagModel(hands.speciesId); bag.position.set(0, 0.14, 0.09); this.#hero.setCarry(bag); return; }
    const sack = solid([sackGeometry()]);
    sack.position.set(0, -0.04, 0.12);
    this.#hero.setCarry(sack);
  }

  #castMetres(rodId: string): number { const rod = items.find((i) => i.id === rodId); return rod?.kind === "rod" ? rod.castM : 12; }

  #updatePlayer(dt: number, s: GameSnapshot): void {
    const playing = this.mode === "play", look = this.#input.takeLook(dt), { fishing, player } = this;
    if (playing) this.rig.look(look.x, look.y, look.wheel);
    let heading: number | null = null;
    const { forward, right } = this.#input.move();
    if (playing && !fishing.busy && !this.#toss && (forward !== 0 || right !== 0)) heading = this.rig.yaw + Math.atan2(-right, forward);
    const { hands } = s.farm;
    if (this.#riding !== null) this.#drive(dt);
    else this.#audio.drive(dt, null);
    if (this.#riding === null) this.#farm.pushOut(player.position);
    if (this.#riding === null) player.update(dt, heading, this.#input.running && hands?.kind !== "feed", hands?.kind === "feed" ? 0.92 : hands ? 0.8 : 1);
    if (fishing.busy && this.mode !== "catch") player.turnTo(fishing.aiming ? this.rig.yaw : fishing.aimYaw, dt, 9);
    if (this.#riding !== null) this.#fleet.update(0, this.stage.camera.position, this.#dark);
    const ride = this.#riding === null ? null : this.#fleet.ridePose(this.#riding, this.#hero.root);
    const pulling = this.#primary && s.fishing.phase === "reeling";
    fishing.update(dt, s.fishing, this.#castMetres(s.gear.rodId), this.rig.yaw, pulling);
    const onLine = fishing.stance(s.fishing), stance = this.#toss ? "toss" : hands ? "carry" : onLine.stance, effort = this.#toss ? (this.#toss.time / TOSS_SECONDS) % 1 : onLine.effort, floorAt = (x: number, z: number, y: number): number => this.#colliders.floorAt(x, z, y);
    this.#hero.update(dt, { speed: player.speed, stance, effort, pulling, lineDirection: fishing.lineDirection(), floorAt, ride });
    this.#merchant.root.visible = s.standOpen;
    if (s.standOpen) this.#merchant.update(dt, { speed: 0, stance: "counter", effort: 0, pulling: false, lineDirection: null, floorAt, watch: player.position });
    this.#buyer.root.visible = s.buyerHere;
    if (s.buyerHere) this.#buyer.update(dt, { speed: 0, stance: "free", effort: 0, pulling: false, lineDirection: null, floorAt, watch: player.position });
    this.#audio.reel(dt, playing && s.fishing.phase === "reeling", pulling, s.fishing.phase === "reeling" ? s.fishing.tension : 0);

    if (this.mode === "title") {
      const a = 0.9 + Math.sin(this.#time * 0.045) * 0.16, camera = this.stage.camera;
      camera.position.set(-3.6 + Math.sin(a) * 9, 2.3, 0.5 + Math.cos(a) * 9);
      camera.lookAt(-3.6 - Math.sin(a) * 9, 2.4, -1 - Math.cos(a) * 8);
      if (camera.fov !== 46) { camera.fov = 46; camera.updateProjectionMatrix(); }
      return;
    }
    this.rig.update(dt, this.#framing(s));
  }

  #framing(s: GameSnapshot): Framing {
    const drive = this.#riding === null ? null : this.#fleet.drive(this.#riding);
    if (drive) {
      const truck = isTruck(this.#riding ?? ""), large = truck || this.#riding === "pickup", v = Math.abs(drive.speed), back = drive.speed < -0.6;
      return { target: this.player.position, interest: null, distance: (truck ? 11 : large ? 7.2 : 5.2) + v * 0.05, height: truck ? 3 : large ? 1.9 : 1.5, fov: 51 + Math.min(15, v * 0.75), shoulder: 0, forced: null, follow: { yaw: drive.yaw, pitch: 0.17 - drive.pitch * 0.55, rate: back ? 0 : Math.min(3.4, 0.4 + v * 0.35) } };
    }
    const target = this.player.position, onLine = s.fishing.phase !== "idle" || this.fishing.casting;
    if (this.mode === "catch") return { target, interest: null, distance: 2.1 + Math.min(1, this.fishing.catchLength), height: 1.08, fov: 42, shoulder: 0.72, forced: { yaw: this.player.facing + Math.PI - 0.12, pitch: 0.05 } };
    if (this.fishing.aiming) return { target, interest: null, distance: 3.4, height: 1.65, fov: 52, shoulder: 0.6, forced: null };
    if (onLine) return { target, interest: this.fishing.bobber.position, distance: 5.6, height: 1.45, fov: 48, shoulder: 0.85, forced: null };
    return { target, interest: null, distance: 4.2, height: 1.45, fov: this.player.speed > 3 ? 55 : 50, shoulder: 0.35, forced: null };
  }

  #updateWorld(dt: number, s: GameSnapshot): void {
    const time = this.#time, sky = this.#sky, { camera } = this.stage, hour = s.date.hour + s.date.minute / 60, { position } = this.player;
    sky.update(dt, time, hour, s.weather, this.mode === "title" ? new Vector3(8, 0, -2) : position, camera.position);
    surface.uWind.value = time;
    surface.uWindStrength.value = sky.wind * 1.6;
    this.#vegetation.update(camera.position);
    settleContacts(camera.position);
    this.#water.update(time, sky, sky.wind, sky.rain);
    const sierra = camera.position.x > 200 && camera.position.z > 150;
    this.#sierraRoot.visible = Math.hypot(camera.position.x - REGIONS.highlands.center.x, camera.position.z - REGIONS.highlands.center.z) < FARM_IN_SIGHT;
    // La granja que no se ve solo se pone al día de vez en cuando
    this.#farRefresh -= dt;
    const refresh = this.#farRefresh <= 0;
    if (refresh) this.#farRefresh = FAR_REFRESH_SECONDS;
    for (const id of REGION_IDS) if (refresh || (id === "valley" ? !sierra && camera.position.x < VALLEY_IN_SIGHT : this.#sierraRoot.visible)) this.#farms[id].update(dt, time, farmIn(s, id), s.commerce.upgrades, coldIn(s, id), sky, position);
    this.#east.update(time, sky, camera.position, s.commerce.stall);
    this.#highlands.update(time, sky, camera.position, clamp(s.sierra.farm.streamLps / 21, 0, 1));
    this.legend.update(this.mode === "play" || this.mode === "catch" ? dt : 0, s.legends.find((l) => l.here && legendOf(l.id)?.region === this.#region)?.id ?? null, position, this.fishing.floating);
    this.#drops.update(dt, sky.ambient);
    this.#fill.position.copy(camera.position).setY(camera.position.y + 0.5);
    this.#fill.intensity = MathUtils.damp(this.#fill.intensity, this.mode === "catch" ? 5 : 0, 5, dt);
    this.#life.update(dt, time, sky, camera.position, this.stage.renderer.getPixelRatio());
    const lit = clamp(smoothstep(hour, 17.7, 18.8) + 1 - smoothstep(hour, 6, 7) + (s.weather === "storm" || s.weather === "rain" ? 0.4 : 0), 0, 1);
    this.#glow.emissiveIntensity = lit * 1.7;
    this.#lamps.update(dt, position, lit);
    this.#dark = lit;
    for (const id of REGION_IDS) this.#crews[id].update(this.mode === "play" || this.mode === "catch" || this.mode === "title" ? dt : 0, s, crewIn(s, id), position, camera.position);
    this.#fleet.update(this.mode === "play" ? dt : 0, camera.position, lit);
    const riding = this.#riding === null ? null : this.#fleet.drive(this.#riding);
    this.#people.update(dt, position, camera.position, Math.abs(riding?.speed ?? 0), (shop) => this.#shopOpen(s, shop), sky.night);
    this.#valley.visible = camera.position.x < VALLEY_IN_SIGHT && camera.position.z < 170;
    this.#water.mirrors = camera.position.x < LAKE_IN_SIGHT;
    const zone = zoneAt(position.x, position.z);
    if (zone !== this.#zone) { const arrived = zone === "city" || zone === "sierra" || (zone === "valley" && this.#zone === "road"); this.#zone = zone; if (zone === "city") this.sim.dispatch("world.place", { at: this.#here(), inCity: true }); if (arrived && this.mode === "play") this.#hud.notify(zone === "city" ? city.name : REGION_NAME[zone === "sierra" ? "highlands" : "valley"], 2.6, true); }
    if (s.weather === "storm") {
      this.#thunder -= dt;
      if (this.#thunder < 0) { this.#thunder = 9 + Math.random() * 16; sky.flash(); this.#audio.thunder(0.5 + Math.random() * 2); }
    }
    const nearWater = inSierra(position.x, position.z) ? Math.max(1 - smoothstep(lagoonShape(position.x, position.z), 0.95, 1.7), 0.8 * (1 - smoothstep(streamAt(position.x, position.z).d, 1, 14))) : 1 - smoothstep(lakeShape(position.x, position.z), 0.95, 1.7);
    this.#audio.update(dt, { night: sky.night, rain: sky.rain, wind: sky.wind, nearWater, hour, place: zone === "city" ? "city" : inSierra(position.x, position.z) ? "sierra" : "valley", motor: this.#farm.hum(farmIn(s, this.#region), position), market: this.#shopOpen(s, "market") ? 1 - smoothstep(Math.hypot(position.x - this.#east.spots.stall.x, position.z - this.#east.spots.stall.z), 6, 30) : 0, city: s.travel.cityOpen ? smoothstep(position.x, 590, 650) : smoothstep(position.x, 590, 650) * 0.35 });
  }

  #hints(s: GameSnapshot): Hint[] {
    const { fishing } = s;
    if (fishing.phase === "waiting") return [{ key: "Clic", text: "Clava cuando se hunda la boya" }, { key: "Q", text: "Recoger" }];
    if (fishing.phase === "bite") return [{ key: "Clic", text: "¡Clava!" }];
    if (fishing.phase === "reeling") return [{ key: "Clic", text: "Mantén para recoger, suelta si se tensa" }];
    if (this.fishing.busy) return this.fishing.aiming ? [{ key: "Q", text: "Cancelar" }] : [];
    if (this.#toss) return [];
    if (this.#riding !== null) {
      if (this.#jammed) return [{ key: "F", text: "Atorado: volver al camino" }, { key: "E", text: "Bajar" }];
      const v = this.#vehicle(this.#riding), drive = this.#fleet.drive(this.#riding), still = Math.abs(drive?.speed ?? 0) < 1.6;
      if (this.#atPump() && v && v.tankL > 0) return [{ key: "F", text: s.travel.fuelOpen ? "Cargar gasolina" : `La gasolinera abre a las ${city.fuelHours[0]}:00` }, { key: "E", text: "Bajar" }];
      if (this.#atRoadEnd() && v) return [{ key: "F", text: v.longHaul ? "Salir a la capital" : "A la capital solo llegan los camiones" }, { key: "E", text: "Bajar" }];
      return still ? [{ key: "W", text: "Avanzar" }, { key: "E", text: "Bajar" }, { key: "C", text: "Carga" }] : [];
    }
    const { hands } = s.farm, shop = this.#shopNear(), beside = this.#reachVehicle(1.2);
    if (beside !== null && (shop === null || shop === "fuel" || shop === "capital")) { const name = theVehicle(beside); return hands ? [{ key: "E", text: `Subir ${name.replace(/^el /, "al ").replace(/^la /, "a la ")} lo que cargas` }, { key: "C", text: "Ver la carga" }] : [{ key: "E", text: beside === "bicycle" ? "Montar la bicicleta" : `Manejar ${name}` }, { key: "C", text: "Ver la carga" }]; }
    if (shop !== null) return [{ key: "E", text: SHOP_HINT[shop] }];
    const stop = this.#busStop();
    if (stop) return stop.map((to, i) => ({ key: i === 0 ? "E" : "F", text: `Autobús a ${to === "city" ? city.name : REGION_NAME[to]}, $${city.bus.price}` }));
    if (hands && this.#near(this.#buildings.counterPoint, 2.1) && !s.standOpen) return [];
    if (this.#near(this.#buildings.counterPoint, 2.1)) return [{ key: "E", text: s.standOpen ? "Hablar con doña Meche" : "El puesto abre a las 6:00" }];
    if (this.#near(this.#buildings.doorPoint, 1.7)) return [{ key: "E", text: "Dormir hasta las 6:00" }, { key: "F", text: "Cambiarte" }];
    if (this.#near(CABIN_DOOR, 1.7)) return s.commerce.company.highlands ? [{ key: "E", text: "Dormir en la cabaña hasta las 6:00" }, { key: "F", text: "Cambiarte" }] : [{ key: "E", text: "Cabaña cerrada" }];
    if (this.#near(this.#crew.boardPoint, 1.7)) return [{ key: "E", text: s.crew.board.length > 0 ? "Ver quién busca trabajo" : "Tablón de avisos" }];
    const mate = this.#workerNear(), worker = allWorkers(s).find((w) => w.id === mate);
    if (worker) return [{ key: "E", text: worker.guided || worker.role === "manager" ? `Hablar con ${firstName(worker.name)}` : `Orientar a ${firstName(worker.name)}` }];
    if (this.#near(this.#farm.shedPoint, 1.9)) return [{ key: "E", text: hands?.kind === "feed" ? "Dejar el costal en la bodega" : `Bodega: ${Math.round(farmIn(s, this.#region).storeKg)} kg de alimento` }];
    if (s.buyerHere && this.#near(BUYER_SPOT, 2.3)) return [{ key: "E", text: "Hablar con don Chuy, que compra cosecha" }];
    if (this.#plantNear(s)) { const { batch } = farmIn(s, this.#region); return [{ key: "E", text: batch ? `${goodsName(batch.speciesId, batch.form)}: faltan ${Math.max(1, Math.ceil(batch.hoursLeft))} h` : this.#region === "valley" ? "Filetear cosecha" : "Ahumar trucha" }]; }
    const siteId = this.#farm.siteNear(this.player.position.x, this.player.position.z, this.rig.yaw), pond = allPonds(s).find((p) => p.siteId === siteId);
    if (pond) return this.#pondHints(s, pond);
    if (hands) return [{ key: "Q", text: hands.kind === "feed" ? "Tirar el costal" : "Soltar la bolsa" }];
    if (s.gear.inHand === "test_kit") return [{ key: "Clic", text: "Medir el agua de un estanque" }];
    if (this.#facesWater(s)) {
      const key = this.#rodKey(s);
      if (s.gear.inHand === s.gear.rodId) return [{ key: "Clic", text: "Mantén para lanzar la línea" }, ...(key === null ? [] : [{ key, text: "Guardar la caña" }])];
      return [key === null ? { key: "I", text: "Poner la caña en la barra" } : { key, text: "Sacar la caña" }];
    }
    return Object.keys(s.log).length === 0 ? [{ key: "W A S D", text: "Caminar" }, { key: "Mayús", text: "Correr" }, { key: "I", text: "Mochila" }] : [];
  }

  #pondHints(s: GameSnapshot, pond: GameSnapshot["farm"]["ponds"][number]): Hint[] {
    if (pond.phase === "wild") return [{ key: "E", text: `Ver ${theSite(pond.name)}` }];
    if (pond.phase === "building") return [{ key: "E", text: `En obra, faltan ${Math.max(1, Math.ceil(pond.hoursLeft))} h` }];
    const { lot } = pond, { hands } = s.farm;
    if (!lot) return [{ key: "E", text: hands?.kind === "fry" ? `Soltar ${hands.count} ${plural(hands.speciesId, hands.count)}` : `Revisar el ${pond.name.toLowerCase()}` }];
    const name = species.find((sp) => sp.id === lot.speciesId)?.name ?? "";
    return [{ key: "E", text: `${name}, ${lot.count} de ${grams(lot.avgG)}` }, ...(lot.roomKg > lot.dailyKg * 0.12 && !hands ? [{ key: "F", text: "Dar de comer" }] : []), ...(s.gear.inHand === "test_kit" ? [{ key: "Clic", text: "Medir el agua" }] : [])];
  }

  #facesWater(s: GameSnapshot): boolean {
    const { x, z } = this.player.position, reach = this.#castMetres(s.gear.rodId) * 0.6, shape = inSierra(x, z) ? lagoonShape : lakeShape;
    return [4, reach].some((d) => shape(x + Math.sin(this.rig.yaw) * d, z + Math.cos(this.rig.yaw) * d) < 0.95);
  }

  async warm(): Promise<void> { await this.stage.warm(); }
  render(): void {
    if (this.mode === "dress" && this.#wardrobe) this.stage.renderRoom(this.#wardrobe.scene, this.#wardrobe.camera);
    else this.stage.render(this.#water, this.#sky.night);
  }

  /** Cifras del último cuadro, para medir el presupuesto. */
  stats(): { triangles: number; calls: number; visibleTriangles: number } {
    const { info, shadowMap } = this.stage.renderer;
    this.render();
    const { triangles, calls } = info.render;
    // Solo la cámara: sin reflejo ni sombras
    shadowMap.autoUpdate = false;
    info.reset();
    this.stage.renderer.render(this.stage.scene, this.stage.camera);
    shadowMap.autoUpdate = true;
    return { triangles, calls, visibleTriangles: info.render.triangles };
  }
}
