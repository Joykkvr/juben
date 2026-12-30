import type { Tokens } from '../ai/client.ts'
import type { Candidate } from '../ai/providers.ts'

/** 单价是每这么多 tokens 的。 */
const PER = 1_000_000

/** 写一份用了多少。中间可能问好几次、换几家，加在一起。 */
export class Spending {
  /** 最近问的是哪一家。一直没问就是 null。 */
  by: Candidate | null = null
  tokens: Tokens | null = { input: 0, output: 0 }
  /** 多少元。算不出来就是 null。 */
  cost: number | null = 0

  /** 答完了一次。接口没有说用了多少，后面再知道也加不出总数了。 */
  add({ price }: Candidate, used: Tokens | null): void {
    this.tokens = this.tokens &&
      used && { input: this.tokens.input + used.input, output: this.tokens.output + used.output }
    if (this.cost === null) return
    if (!used || price.input === null || price.output === null) this.cost = null
    else this.cost += (used.input * price.input + used.output * price.output) / PER
  }
}
