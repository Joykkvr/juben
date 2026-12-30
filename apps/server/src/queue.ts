/** 一件一件做：前一件做完，不管成没成，才做下一件。 */
export class Queue {
  private last: Promise<unknown> = Promise.resolve()

  add<T>(work: () => Promise<T>): Promise<T> {
    const doing = this.last.then(work)
    this.last = doing.catch(() => {})
    return doing
  }

  /** 等已经排上的都做完。 */
  async done(): Promise<void> {
    await this.last
  }
}
