export function createTempDirectoryLease (cleanup: () => Promise<void>): { finish: () => Promise<void>, retain: () => void, begin: () => () => Promise<void> } {
    let terminal = false
    let pending = 0
    let cleaned = false
    let retained = false
    const cleanIfIdle = async () => {
        if (terminal && pending === 0 && !cleaned && !retained) {
            cleaned = true
            await cleanup()
        }
    }
    return {
        async finish () {
            terminal = true
            await cleanIfIdle()
        },
        retain () {
            retained = true
        },
        begin () {
            pending++
            let ended = false
            return async () => {
                if (!ended) {
                    ended = true
                    pending--
                    await cleanIfIdle()
                }
            }
        },
    }
}
