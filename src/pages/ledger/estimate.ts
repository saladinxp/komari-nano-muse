/* 估算海报 maths (2.1.2-beta.2), free of DOM so qa/test-poster.mjs can check it: the
   remaining value on a trade date, an optional typed exchange rate and the premium of an
   asking price over that value. */
import { fDate, validDate } from '../../utils/format'
import type { KomariNode } from '../../types/komari'
import {
  LONG_TERM_DAYS,
  calendarDays,
  cycleOf,
  currencyOf,
  money,
  priceKind,
  remainingValue,
  type Remaining,
} from './model'

export interface PosterInput {
  /** Trade / valuation date, local midnight. */
  at: Date
  /** Label of the converted currency (CNY, ¥ …); used only with a rate. */
  to: string
  /** 1 unit of the node's currency = rate × `to`. */
  rate: number | null
  /** Asking price, in `to` when a rate is set, else in the node's currency. */
  ask: number | null
}
export interface Estimate {
  r: Remaining | null
  /** Why there is no value, when r is null. */
  why: string
  /** Currency the value, ask and premium are shown in. */
  shown: string
  value: number | null
  premium: number | null
  premiumPct: number | null
}

/** Why a node has no remaining value, in the same order remainingValue checks. */
function whyNot(n: KomariNode, at: Date): string {
  const kind = priceKind(n)
  if (kind === 'free') return '免费节点，没有剩余价值'
  if (kind === 'unpriced') return '后台没有填写价格'
  const c = cycleOf(n.billing_cycle)
  if (!c) return '后台没有填写计费周期'
  if (c.oneTime) return '一次性付费，不按周期折算'
  const e = validDate(n.expired_at)
  if (!e) return '没有到期日（长期）'
  const days = calendarDays(e, at)
  if (days <= 0) return `已于 ${fDate(e)} 到期，没有剩余时间`
  if (days > LONG_TERM_DAYS) return '到期日在十年以后，按长期处理'
  return '无法估算'
}

export function estimate(n: KomariNode, input: PosterInput): Estimate {
  const r = remainingValue(n, input.at),
    cur = currencyOf(n),
    rate = input.rate != null && input.rate > 0 ? input.rate : null,
    shown = rate ? input.to.trim() || '?' : cur
  const value = r ? r.amount * (rate ?? 1) : null
  const premium = value != null && input.ask != null && input.ask >= 0 ? input.ask - value : null
  return {
    r,
    why: r ? '' : whyNot(n, input.at),
    shown,
    value,
    premium,
    premiumPct: premium != null && value > 0 ? (premium / value) * 100 : null,
  }
}

export const signed = (cur: string, v: number) => (v >= 0 ? '+' : '−') + money(cur, Math.abs(v))
