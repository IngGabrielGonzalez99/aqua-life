// Partida con la granja completa y personal contratado, lista para abrirse en el juego.
const DAY = 1440, PONDS = ["site_old", "site_north", "site_east", "site_south"], COUNTS = [130, 190, 190, 600];
const TASKS = { helper: ["feed", "harvest", "stock", "clean", "pack"], technician: ["health", "water", "pack", "feed"], driver: ["haul", "harvest", "clean"], manager: ["manage", "water", "health"] };
const NAMES = { helper: ["Toño Reyes", false], technician: ["Chela Ríos", true], driver: ["Beto Salas", false], manager: ["Rosa Tapia", true] };
const WAGES = { helper: 105, technician: 165, driver: 155, manager: 245 };

export const worker = (role, i, more = {}) => ({
  id: `w${i}`, name: NAMES[role][0], bun: NAMES[role][1], look: 137 * i + 41, role, trait: "steady", skills: { field: 0.5, water: 0.5, packing: 0.5, driving: 0.5, command: 0.5 }, pace: 1, care: 0.6, wage: WAGES[role], shift: "morning", resting: false,
  tasks: TASKS[role], mood: 0.75, daysWorked: 3, hiredDay: 0, guidedUntil: 0, lateUntil: 0, workedToday: false, unpaidDays: 0, job: null, done: 12, mistakes: 1, ...more,
});

/** Escribe la partida, vuelve a cargar la página y continúa. `edit` recibe el estado ya preparado. */
export async function openFarm(game, { ponds = 4, team = Object.keys(TASKS), edit = () => undefined } = {}) {
  const save = await game.page.evaluate(() => window.structuredClone(window.aqua.sim.save())), { state } = save;
  Object.assign(state, { moneyCents: 600_000 });
  state.log = { tilapia: { count: 3, bestKg: 0.6 } };
  state.ledger.soldKg = 3;
  state.farm.storeKg = 200;
  PONDS.slice(0, ponds).forEach((id, i) => {
    state.farm.ponds[id] = { startedAt: 0, readyAt: 0, tempC: 26, pollution: 0.05, speciesId: i === 2 ? "catfish" : "tilapia", count: COUNTS[i], avgG: 90 + 110 * i, stress: 0.05, stocked: COUNTS[i], stockedAt: 0, gutKg: 0, feedKg: 0, sick: 0, treatedUntil: 0, deadCount: 0, deadKg: 0, aerator: i > 1, feeder: null, exchangedAt: -DAY, costCents: 0 };
    state.crew.orders.restock[id] = "same";
  });
  state.travel.owned.pickup = { fuelL: 40, condition: 1, km: 0, at: null, base: "valley", cargo: { sacks: 0, gear: {}, crates: [], fry: null } };
  state.travel.visitedCity = true;
  state.crew.workers = team.map((role, i) => worker(role, i));
  edit(state);
  await game.page.evaluate((s) => { window.localStorage.setItem("aqua-life/partida/principal", JSON.stringify(s)); window.aqua.sim = null; }, save);
  await game.reload();
}
/** Evita que la página guarde la partida vieja al recargar. */
export const guard = (game) => game.page.addInitScript(() => { window.addEventListener("pagehide", (e) => { if (window.aqua?.sim === null) e.stopImmediatePropagation(); }, true); });
/** Captura desde un punto dado sin mover al jugador. */
export async function look(game, path, [x, y, z, tx, ty, tz], fov = 46) {
  await game.page.evaluate(([px, py, pz, ax, ay, az, f]) => { const { camera } = window.aqua.stage; camera.position.set(px, py, pz); camera.lookAt(ax, ay, az); camera.fov = f; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); window.aqua.render(); }, [x, y, z, tx, ty, tz, fov]);
  await game.page.screenshot({ path, type: "jpeg", quality: 88 });
}
