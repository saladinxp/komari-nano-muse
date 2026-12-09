/* 探针 view · offline joke mode, carried over from 1.3.x (user, 2026-12-07: 「老版本掉线显示
   被攻击 负载高，是趣味玩法」). A node that is really offline shows a made-up "under attack" or
   "overload" act: invented OS, CPU model, capacities and loads. Seeded by the node UUID, so the
   same node always tells the same story. Same word lists and ranges as 1.3.1 (genFake).

   Only for confirmed offline nodes: the caller checks live data has arrived (S.lastSync) and the
   node is not in the online set, so a node still waiting for data, or a site whose socket is
   blocked by a proxy, never puts on the act. Admin setting `offline_joke` turns it off. */

export const JOKE_OS = [
  'Quantum OS 12.0',
  'NeuroLinux 25',
  'ArcOS 7.7',
  'HyperDebian 15',
  'CrystalBSD 4.0',
  'Void Engine 3.2',
]
export const JOKE_CPU = [
  'AMD EPYC 9B84 256-Core',
  'Intel Xeon w9-5690X 128-Core',
  'Ampere Altra Q256-80',
  'NVIDIA Grace 144-Core ARM',
  'Qualcomm Oryon X1 96-Core',
  'RISC-V SG2380 128-Core',
]
/** Cores of each JOKE_CPU entry, same order: shown as 「N 核」 and used to size the made-up load. */
const JOKE_CORES = [256, 128, 256, 144, 96, 128]
const TB = 1024 ** 4
const JOKE_MEM = [0.125 * TB, 0.25 * TB, 0.5 * TB, 1 * TB]
const JOKE_DISK = [2 * TB, 4 * TB, 8 * TB, 16 * TB]

export interface Joke {
  /** true: 遭受攻击 (flood of connections and traffic); false: 过载 (everything pinned near 100 %). */
  attack: boolean
  cpu: number
  ram: number
  disk: number
  tcp: number
  udp: number
  proc: number
  up: number
  down: number
  os: string
  cpuModel: string
  cores: number
  /** 1 / 5 / 15 minute load, from the CPU percentage and the core count. */
  load: [number, number, number]
  mem: number
  diskTotal: number
}

/** 1.3.1's string hash (Java-style), kept so a node's act matches what the old theme showed.
    `>>> 0` in r() only matters for the one hash whose abs() overflows int32 (2^31). */
export function jokeHash(uuid: string): number {
  let h = 0
  for (let i = 0; i < uuid.length; i++) {
    h = (h << 5) - h + uuid.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h)
}

const cache = new Map<string, Joke>()

/** The made-up readings for an offline node. Pure and deterministic per UUID. */
export function jokeOf(uuid: string): Joke {
  const hit = cache.get(uuid)
  if (hit) return hit
  const s = jokeHash(uuid),
    attack = ((s >> 7) & 1) === 0,
    r = (min: number, max: number) => min + (((s ^ (min * 7 + max * 13)) >>> 0) % (max - min)),
    pick = <T>(xs: T[]) => xs[s % xs.length]
  const act = attack
    ? {
        attack,
        cpu: r(55, 96),
        ram: r(35, 73),
        disk: r(20, 56),
        tcp: r(5000, 30000),
        udp: r(1000, 8000),
        proc: r(2000, 8000),
        up: r(52428800, 1073741824),
        down: r(83886080, 1073741824),
      }
    : {
        attack,
        cpu: Math.min(100, r(88, 106)),
        ram: Math.min(100, r(85, 103)),
        disk: Math.min(100, r(78, 100)),
        tcp: r(200, 700),
        udp: r(10, 70),
        proc: r(800, 1300),
        up: r(1024, 51200),
        down: r(1024, 51200),
      }
  const cores = pick(JOKE_CORES),
    load1 = (cores * act.cpu) / 100
  const j: Joke = {
    ...act,
    os: pick(JOKE_OS),
    cpuModel: pick(JOKE_CPU),
    cores,
    load: [load1, load1 * 0.93, load1 * 0.86],
    mem: pick(JOKE_MEM),
    diskTotal: pick(JOKE_DISK),
  }
  cache.set(uuid, j)
  return j
}
