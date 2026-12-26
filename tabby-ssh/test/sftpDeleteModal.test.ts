import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import type { SFTPFile } from '../src/session/sftp.ts'

const require = createRequire(import.meta.url)

function loadComponent () {
    const source = readFileSync(new URL('../src/components/sftpDeleteModal.component.ts', import.meta.url), 'utf8')
    const compiled = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText
    const module = { exports: {} as any }
    const decorator = () => () => undefined
    class BaseComponent {
        protected destroyed$ = { subscribe: () => undefined }
    }
    const dependencies = {
        '@angular/core': { Component: decorator },
        '@ng-bootstrap/ng-bootstrap': {},
        'tabby-core': { BaseComponent },
        '../session/sftp': {},
    }
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('require', 'module', 'exports', compiled)((name: string) => {
        if (name in dependencies) { return dependencies[name] }
        return require(name)
    }, module, module.exports)
    return module.exports.SFTPDeleteModalComponent as new (...args: any[]) => any
}

const file = (fullPath: string, isDirectory = false): SFTPFile => ({
    name: fullPath.split('/').pop()!, fullPath, isDirectory, isRegularFile: !isDirectory,
    isSymlink: false, mode: 0, size: 0, modified: new Date(0),
})

function modal (ComponentType: new (...args: any[]) => any, sftp: any) {
    const state = { closed: 0 }
    const component = new ComponentType({ close: () => { state.closed++ } })
    component.sftp = sftp
    return { component, state }
}

test('awaits unlink and rejects when remote deletion fails', async () => {
    const SFTPDeleteModalComponent = loadComponent()
    let finish: () => void = () => undefined
    const pending = new Promise<void>(resolve => { finish = resolve })
    const { component } = modal(SFTPDeleteModalComponent, { owner: {}, coordinator: { generation: 0 }, unlink: () => pending })
    let settled = false
    const deleting = component.run(file('/item')).then(() => { settled = true })
    await Promise.resolve()
    assert.equal(settled, false)
    finish()
    await deleting

    const failure = new Error('remote unlink failed')
    const failed = modal(SFTPDeleteModalComponent, { owner: {}, coordinator: { generation: 0 }, unlink: async () => { throw failure } })
    failed.component.item = file('/item')
    await failed.component.ngOnInit()
    assert.equal(failed.state.closed, 0)
    assert.match(failed.component.errorMessage, /remote unlink failed/)
})

test('cancellation during a child delete skips later children and its parent rmdir', async () => {
    const SFTPDeleteModalComponent = loadComponent()
    let finish: () => void = () => undefined
    const pending = new Promise<void>(resolve => { finish = resolve })
    const calls: string[] = []
    const { component } = modal(SFTPDeleteModalComponent, {
        owner: {}, coordinator: { generation: 0 },
        readdir: async () => [file('/dir/first'), file('/dir/second')],
        unlink: (path: string) => { calls.push(`unlink:${path}`); return pending },
        rmdir: async (path: string) => { calls.push(`rmdir:${path}`) },
    })
    const deleting = component.run(file('/dir', true))
    await Promise.resolve()
    await Promise.resolve()
    component.cancel()
    finish()
    await deleting
    assert.deepEqual(calls, ['unlink:/dir/first'])
})

test('cancellation while listing skips the current directory removal', async () => {
    const SFTPDeleteModalComponent = loadComponent()
    let finish: (children: SFTPFile[]) => void = () => undefined
    const pending = new Promise<SFTPFile[]>(resolve => { finish = resolve })
    const calls: string[] = []
    const { component } = modal(SFTPDeleteModalComponent, {
        owner: {}, coordinator: { generation: 0 }, readdir: () => pending,
        unlink: async path => { calls.push(`unlink:${path}`) },
        rmdir: async path => { calls.push(`rmdir:${path}`) },
    })
    const deleting = component.run(file('/dir', true))
    component.cancel()
    finish([file('/dir/child')])
    await deleting
    assert.deepEqual(calls, [])
})
