// Builds the world in Node and prints how long that takes, and what is standing
// round the start at each graphics level: npm run stats:world [-- seed]
globalThis.location = new URL(`http://localhost/?seed=${process.argv[2] ?? 4817}`);
const THREE = await import('three');
const { QUALITY_LEVELS } = await import('../src/graphics.js');
const { setResidentWindow } = await import('../src/world/resident.js');
const t0 = performance.now();
const { CitydriverWorld } = await import('../src/world/citydriver-world.js');
const { journeyStart } = await import('../src/world/city-route.js');
const t1 = performance.now();
const world = new CitydriverWorld(new THREE.Scene()), { s, u } = journeyStart();
const t2 = performance.now();
const count = groups => {
  const total = { meshes: 0, instances: 0, triangles: 0 };
  for (const group of groups) group.traverse(o => {
    if (!o.isMesh) return;
    const { index, attributes } = o.geometry, copies = o.isInstancedMesh ? o.count : 1;
    total.meshes++; total.triangles += (index ?? attributes.position).count / 3 * copies;
    if (o.isInstancedMesh) total.instances += o.count;
  });
  return total;
};
const rows = [];
for (const level of [...QUALITY_LEVELS].reverse()) {
  setResidentWindow({ cells: level.chunks, skyline: level.skyline });
  world.update(s, u); while (world.pending.length) world.update(s, u);
  const chunks = [...world.chunks.values()], detailed = count(chunks.map(chunk => chunk.group));
  rows.push({ level: level.label, blocks: chunks.length, ...detailed, colliders: chunks.reduce((n, chunk) => n + chunk.features.colliders.length, 0) });
}
const t3 = performance.now();
world.far.buildAll();
const t4 = performance.now(), ms = (from, to) => Math.round(to - from);
console.log('Built in (ms):', { city: ms(t0, t1), world: ms(t1, t2), blocks: ms(t2, t3), farCity: ms(t3, t4) });
console.log('Detailed blocks, by graphics level:'); console.table(rows);
console.log('Whole city:'); console.table({ streets: count([world.staticGroup]), skyline: count([...world.distant.values()].map(chunk => chunk.group)), 'far city': count([...world.far.tiles.values()].flatMap(tile => tile.mesh ?? [])) });
console.log('furniture', [...world.furnitureByChunk.values()].reduce((n, list) => n + list.length, 0), 'bridges', world.bridges.length, 'most lots in a block', Math.max(...[...world.lotsByChunk.values()].map(lots => lots.length)));
