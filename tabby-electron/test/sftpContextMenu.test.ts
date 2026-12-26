import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'
import { createTempDirectoryLease } from '../src/sftpTempDirectory.ts'

const require = createRequire(import.meta.url)

test('temporary directory is cleaned after early cancellation or setup failure', async () => {
    for (const finish of [async (lease: ReturnType<typeof createTempDirectoryLease>) => lease.finish(), async (lease: ReturnType<typeof createTempDirectoryLease>) => {
        try {
            throw new Error('setup failed')
        } catch {
            await lease.finish()
        }
    }]) {
        let cleanups = 0
        const lease = createTempDirectoryLease(async () => { cleanups++ })
        await finish(lease)
        assert.equal(cleanups, 1)
    }
})

test('terminal cleanup waits for an in-progress upload and runs once', async () => {
    let cleanups = 0
    const lease = createTempDirectoryLease(async () => { cleanups++ })
    const uploadDone = lease.begin()
    await lease.finish()
    assert.equal(cleanups, 0)
    await uploadDone()
    await lease.finish()
    assert.equal(cleanups, 1)
})

test('a retained recovery copy is not removed when the lease finishes', async () => {
    let cleanups = 0
    const lease = createTempDirectoryLease(async () => { cleanups++ })
    lease.retain()
    await lease.finish()
    assert.equal(cleanups, 0)
})

test('local edit watches in-place changes and reconnects after an atomic file replacement', async () => {
    class Watcher extends EventEmitter {
        closed = false
        constructor (public watchedPath: string, private listener: (event: string, filename: string|null) => void) { super() }
        emitWatch (event: string, filename: string|null = null): void { this.listener(event, filename) }
        close (): void { this.closed = true }
    }
    const watchers: Watcher[] = []
    const fs = {
        chmodSync: () => undefined,
        watch: (watchPath: string, listener: (event: string, filename: string|null) => void) => {
            const watcher = new Watcher(watchPath, listener)
            watchers.push(watcher)
            return watcher
        },
    }
    const source = readFileSync(new URL('../src/sftpContextMenu.ts', import.meta.url), 'utf8')
    const compiled = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText
    const module = { exports: {} as any }
    const decorator = () => (target: unknown) => target
    const dependencies = {
        'tmp-promise': { dir: async () => ({ path: '/tmp/sftp-edit', cleanup: async () => undefined }) },
        fs,
        '@angular/core': { Injectable: decorator },
        'tabby-core': { CommandProvider: class { provide (): unknown[] { return [] } }, CommandLocation: { SFTPItemMenu: 1 } },
        'tabby-ssh': {},
        './services/platform.service': { resolveInsideBase: (base: string, name: string) => path.join(base, name) },
        './sftpTempDirectory': { createTempDirectoryLease },
    }
    // Load the real provider with only Electron, Angular, and filesystem edges replaced.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('require', 'module', 'exports', compiled)((name: string) => name in dependencies ? dependencies[name as keyof typeof dependencies] : require(name), module, module.exports)
    const uploaded: string[] = []
    const notifications: string[] = []
    const closed$ = new (require('rxjs').Subject)()
    const provider = new module.exports.EditSFTPContextMenu(
        { instant: (message: string, params?: { path: string }) => params ? message.replace('{path}', params.path) : message },
        {
            startDownload: async () => ({}),
            startUpload: async (_options: unknown, paths: string[]) => paths.map(p => ({ path: p })),
            openPath: () => undefined,
        },
        { error: (message: string) => notifications.push(message) },
    )
    const sftp = {
        closed$,
        download: async () => undefined,
        upload: async (_path: string, transfer: { path: string }) => { uploaded.push(transfer.path) },
        chmod: async () => undefined,
    }
    await provider.edit({ name: 'file.txt', fullPath: '/remote/file.txt', isDirectory: false }, sftp)
    assert.deepEqual(watchers.map(watcher => watcher.watchedPath), ['/tmp/sftp-edit', '/tmp/sftp-edit/file.txt'])

    watchers[1].emitWatch('change')
    await new Promise<void>(resolve => setTimeout(resolve, 1100))
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.deepEqual(uploaded, ['/tmp/sftp-edit/file.txt'])

    watchers[0].emitWatch('rename', 'file.txt')
    const replacementWatcher = watchers[2]
    assert.equal(watchers[1].closed, true)
    assert.equal(replacementWatcher.watchedPath, '/tmp/sftp-edit/file.txt')
    replacementWatcher.emitWatch('change')
    await new Promise<void>(resolve => setTimeout(resolve, 1100))
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.deepEqual(uploaded, ['/tmp/sftp-edit/file.txt', '/tmp/sftp-edit/file.txt'])

    closed$.next()
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.equal(notifications.length, 1)
    assert.match(notifications[0], /local edit copy is kept at \/tmp\/sftp-edit\/file.txt/)
    assert.equal(watchers.every(watcher => watcher.closed), true)
})
