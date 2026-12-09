/* 待关注 in the home head: which nodes need a look, and why. Pure helpers, so qa can run them.
   2.1.2-beta.10 kept these beside a node ranking; the ranking went in 2.1.2-beta.14 (the node
   list's own sort does the same job). */

export type WatchKind = 'offline' | 'cpu' | 'ram' | 'disk' | 'expiry'

/** Most urgent first: a dead link, then a resource over its threshold, then a bill coming due. */
const KIND_LABEL: [WatchKind, string][] = [
  ['offline', '离线'],
  ['cpu', '负载'],
  ['ram', '内存'],
  ['disk', '磁盘'],
  ['expiry', '到期'],
]
export const watchOrder = (kind: WatchKind): number => KIND_LABEL.findIndex(([k]) => k === kind)

/** Watch kinds → 「1 离线 · 2 负载 · 2 到期」 (short: it sits under the 需关注 count) in a fixed order; '' when there are none. */
export function watchBreakdown(kinds: string[]): string {
  return KIND_LABEL.map(([k, label]) => {
    const n = kinds.filter(x => x === k).length
    return n ? n + ' ' + label : ''
  })
    .filter(Boolean)
    .join(' · ')
}

const RESOURCE: Record<string, string> = { cpu: 'CPU', ram: '内存', disk: '磁盘' }
/** The reason written beside a node's name: 离线, CPU 86%, 6 天后到期. `value` is the percentage
    for a resource and the days left for expiry. */
export function watchTag(kind: WatchKind, value = 0): string {
  if (kind === 'offline') return '离线'
  if (kind === 'expiry') return value < 0 ? '已到期' : value === 0 ? '今日到期' : value + ' 天后到期'
  return RESOURCE[kind] + ' ' + Math.round(value) + '%'
}
