import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { Queue } from '../queue.ts'

/**
 * 一组写入（事务）没结束时，别的读写排队。
 *
 * 所有请求共用一个数据库连接。不排队的话，别的请求会混进正在进行的那一组：那一组中途失败撤回时，
 * 别人写的也跟着没了，而对方已经收到「成功」。所以在 $transaction 里只能用 tx，用外面的 db 会一直等到超时。
 */
export class QueuedSqlite extends PrismaBetterSqlite3 {
  override async connect() {
    const adapter = await super.connect()
    const queue = new Queue()

    const query = adapter.queryRaw.bind(adapter)
    const execute = adapter.executeRaw.bind(adapter)
    const begin = adapter.startTransaction.bind(adapter)
    adapter.queryRaw = (sql) => queue.add(() => query(sql))
    adapter.executeRaw = (sql) => queue.add(() => execute(sql))
    adapter.startTransaction = (level) =>
      new Promise((resolve, reject) => {
        const wholeGroup = async () => {
          const transaction = await begin(level)
          const isOver = new Promise<void>((done) => {
            for (const end of ['commit', 'rollback'] as const) {
              const finish = transaction[end].bind(transaction)
              transaction[end] = () => finish().finally(done)
            }
          })
          resolve(transaction)
          await isOver
        }
        queue.add(wholeGroup).catch(reject)
      })
    return adapter
  }
}
