// 2.1.2-beta.1 · 探针 view: the offline joke data (1.3.x fun mode) and the new admin switches.
import assert from 'node:assert/strict'
import { createServer } from 'vite'

/* state.ts reads saved preferences at load: a bare window + localStorage, as test-live does. */
const mem = new Map()
globalThis.window = globalThis
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
}

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const J = await server.ssrLoadModule('/src/nodes/joke.ts')
  assert.equal(J.jokeHash('abc'), 96354, 'Java String.hashCode, as in 1.3.1')
  assert.equal(J.jokeHash(''), 0)

  const uuids = Array.from(
    { length: 600 },
    (_, i) => `${i.toString(16).padStart(8, '0')}-4e1b-9c2d-node-${i * 7919}`,
  )
  let attacks = 0
  for (const u of uuids) {
    const j = J.jokeOf(u)
    assert.deepEqual(j, J.jokeOf(u), 'same node, same act')
    const within = (v, lo, hi, k) => assert.ok(Number.isInteger(v) && v >= lo && v < hi, `${k}=${v} (${u})`)
    if (j.attack) {
      attacks++
      within(j.cpu, 55, 96, 'cpu')
      within(j.ram, 35, 73, 'ram')
      within(j.disk, 20, 56, 'disk')
      within(j.tcp, 5000, 30000, 'tcp')
      within(j.down, 83886080, 1073741824, 'down')
    } else {
      within(j.cpu, 88, 101, 'cpu')
      within(j.ram, 85, 101, 'ram')
      within(j.disk, 78, 101, 'disk')
      within(j.up, 1024, 51200, 'up')
    }
    assert.ok(J.JOKE_OS.includes(j.os) && J.JOKE_CPU.includes(j.cpuModel))
    assert.ok(j.mem > 0 && j.diskTotal > j.mem)
    assert.ok([96, 128, 144, 256].includes(j.cores), `cores ${j.cores}`)
    assert.ok(j.cpuModel.includes(String(j.cores)), `${j.cpuModel} is a ${j.cores}-core part`)
    assert.ok(
      Math.abs(j.load[0] - (j.cores * j.cpu) / 100) < 1e-9 && j.load[0] > j.load[1] && j.load[1] > j.load[2],
    )
  }
  assert.ok(attacks > 150 && attacks < 450, `both acts appear (${attacks} attacks / 600)`)

  const { S, viewOf, homeSceneOn, viewSwitchOn, dutyOn } = await server.ssrLoadModule('/src/state.ts')
  assert.equal(viewOf('probe'), 'probe')
  assert.equal(viewOf('medium'), 'medium')
  assert.equal(viewOf('dense'), null, 'unknown admin value falls back')
  assert.equal(viewOf(undefined), null)
  S.ts = {}
  assert.equal(homeSceneOn(), true, 'the 「家」 stays on by default')
  S.ts = { home_scene: 'off' }
  assert.equal(homeSceneOn(), false)
  // 2.1.2-beta.6: the view switch is off unless turned on; 值班室 stays on unless turned off
  S.ts = {}
  assert.equal(viewSwitchOn(), false, 'only 探针 by default')
  assert.equal(dutyOn(), true, '值班室 on by default')
  S.ts = { view_switch: 'on', duty_room: 'off' }
  assert.equal(viewSwitchOn(), true)
  assert.equal(dutyOn(), false)
  S.ts = { view_switch: 'yes' }
  assert.equal(viewSwitchOn(), false, 'anything but on keeps it off')
  console.log(
    'Probe: joke acts are stable per node and in 1.3 ranges; view, scene, view-switch and 值班室 switches passed.',
  )
} finally {
  await server.close()
}
