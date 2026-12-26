import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/services/fileProviders.service.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
} }).outputText
const module = { exports: {} as any }
const classDecorator = () => (target: unknown) => target
const dependencies = {
    '@angular/core': { Inject: () => () => undefined, Injectable: classDecorator },
    '@ngx-translate/core': {},
    '../api': {},
}
// Exercise the provider fallback without bootstrapping Angular.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
new Function('require', 'module', 'exports', compiled)((name: string) => name in dependencies ? dependencies[name as keyof typeof dependencies] : require(name), module, module.exports)

function service (providers: { retrieveFile: (key: string) => Promise<Buffer> }[]): any {
    return new module.exports.FileProvidersService({}, {}, {}, providers)
}

test('file retrieval continues only when a provider says the key has another type', async () => {
    const content = Buffer.from('private key')
    let fallbackCalls = 0
    const result = await service([
        { retrieveFile: async () => { throw new Error('Incorrect type') } },
        { retrieveFile: async () => { fallbackCalls++; return content } },
    ]).retrieveFile('vault://secret')
    assert.equal(result, content)
    assert.equal(fallbackCalls, 1)
})

test('file read failures remain visible after other providers are tried', async () => {
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' })
    const instance = service([
        { retrieveFile: async () => { throw failure } },
        { retrieveFile: async () => { throw new Error('Incorrect type') } },
    ])
    await assert.rejects(instance.retrieveFile('file:///private/key'), error => error === failure)
})

test('unmatched keys still return not found', async () => {
    const instance = service([{ retrieveFile: async () => { throw new Error('Incorrect type') } }])
    await assert.rejects(instance.retrieveFile('unsupported://key'), /Not found/)
})
