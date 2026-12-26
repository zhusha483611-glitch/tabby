import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { compileFunction } from 'node:vm'
import * as angular from '@angular/core'
import Color from 'color'
import { Subject } from 'rxjs'
import ts from 'typescript'
import * as palette from '../src/themeColors.ts'
import { BaseComponent } from '../src/components/base.component.ts'
import { generatePalette } from '../../tabby-terminal/src/generatePalette.ts'
import { getTerminalBackgroundColor, getXtermBackgroundColor } from '../../tabby-terminal/src/helpers.ts'

const { fjordDark, fjordLight, normalizeColorScheme, displayColors, themeVariables } = palette
const require = createRequire(import.meta.url)
// Use the real providers, services and editor without booting Electron or loading plugin bundles.
function load (file, dependencies = {}, document) {
    const source = readFileSync(new URL(`../../${file}.ts`, import.meta.url), 'utf8')
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true, esModuleInterop: true,
    } })
    const modules = { '@angular/core': angular, 'tabby-core': { ...palette, BaseComponent }, ...dependencies }
    const resolve = id => modules[id] ?? (id.startsWith('.') ? {} : require(id))
    resolve.context = dependencies.context
    const exports = {}
    compileFunction(outputText, ['exports', 'require', 'document'])(exports, resolve, document)
    return exports
}

const providers = load('tabby-terminal/src/api/colorSchemeProvider')
const { DefaultColorSchemes } = load('tabby-terminal/src/colorSchemes', { './api/colorSchemeProvider': providers })

test('every shipped scheme has complete ANSI colors, readable UI roles and both extended palettes', async () => {
    const dir = new URL('../../tabby-community-color-schemes/schemes/', import.meta.url)
    const files = readdirSync(dir).map(name => `schemes/${name}`)
    const context = key => readFileSync(new URL(key.slice('schemes/'.length), dir), 'utf8')
    context.keys = () => files
    const { ColorSchemes } = load('tabby-community-color-schemes/src/colorSchemes', { 'tabby-terminal': providers, context: () => context })
    const schemes = [...await new DefaultColorSchemes().getSchemes(), ...await new ColorSchemes().getSchemes()]
    assert.equal(new Set(schemes.map(s => s.name)).size, files.length + 4)
    assert.ok(schemes.length >= 195)
    for (const raw of schemes) {
        assert.ok(raw.colors.length >= 16, raw.name)
        for (const value of [raw.background, raw.foreground, ...raw.colors]) {
            assert.match(value, /^#[\da-f]{6}$/i, raw.name)
        }
        const s = displayColors(normalizeColorScheme(raw), 4)
        const tint = Color(s.selection)
        const selected = Color(s.background).mix(tint.alpha(1), tint.alpha()).round()
        assert.ok(Color(s.selectionForeground).contrast(selected) >= 4, `${s.name}: selection`)
        assert.ok(Color(s.cursorAccent).contrast(Color(s.cursor)) >= 4, `${s.name}: cursor`)
        const vars = themeVariables(s, 4)
        const check = (fg, bg) => assert.ok(Color(vars[fg]).contrast(Color(vars[bg])) >= 4, `${s.name}: ${fg} on ${bg}`)
        assert.equal(vars['--bs-body-color'], s.foreground)
        assert.equal(vars['--theme-accent'], vars['--bs-primary'])
        for (const bg of ['--theme-bg', '--theme-bg-more', '--theme-bg-more-2']) {
            for (const fg of ['body-color', 'secondary-color', 'primary', 'success', 'danger', 'warning', 'info']) {
                check(`--bs-${fg}`, bg)
            }
        }
        for (const role of ['primary', 'secondary', 'success', 'danger', 'warning', 'info', 'light', 'dark']) {
            const key = `--theme-${role}`
            check(`${key}-fg`, key)
            check(`${key}-hover-fg`, `${key}-less`)
            check(`${key}-active-fg`, `${key}-active-bg`)
            check(`--bs-${role}-text-emphasis`, `--bs-${role}-bg-subtle`)
        }
        for (const harmonious of [true, false]) {
            const colors = generatePalette(s.colors, s.background, s.foreground, harmonious)
            assert.equal(colors.length, 240, raw.name)
            assert.deepEqual(colors.slice(0, raw.colors.length - 16), raw.colors.slice(16))
            assert.ok(colors.every(x => /^#[\da-f]{6}$/i.test(x)), raw.name)
        }
    }
})

test('damaged snapshots and a failed provider cannot break other schemes or mutate the source', async t => {
    const raw = { name: 'Partial', background: '#fff', foreground: 'rgb(15, 24, 30)', colors: [null, 'bad color', 'red'] }
    t.mock.method(console, 'warn', () => {})
    assert.deepEqual(await providers.loadColorSchemes([]), [])
    const [fixed] = await providers.loadColorSchemes([
        { getSchemes: async () => { throw new Error('plugin unavailable') } },
        { getSchemes: async () => [null, raw] },
    ])
    assert.equal(fixed.colors.length, 16)
    assert.equal(fixed.colors[1], fjordDark.colors[1])
    assert.equal(fixed.colors[2], '#FF0000')
    assert.equal(fixed.background, '#FFFFFF')
    assert.equal(raw.colors.length, 3)
    assert.equal(generatePalette(fixed.colors, fixed.background, fixed.foreground, false).length, 240)
    assert.deepEqual(generatePalette(raw.colors, raw.background, raw.foreground, true), [])
    assert.deepEqual(generatePalette([123, ...fixed.colors], fixed.background, fixed.foreground, true), [])
    const extended = generatePalette([...fixed.colors, 'broken', '#aabbcc'], fixed.background, fixed.foreground, false)
    assert.match(extended[0], /^#[\da-f]{6}$/i)
    assert.equal(extended[1], '#aabbcc')
})

function element () {
    const props = new Map()
    return { style: {
        getPropertyValue: key => props.get(key) ?? '',
        setProperty: (key, value) => props.set(key, value),
    } }
}

test('unlock, OS changes, reload and same-name profile overrides publish only fully applied colors', () => {
    const root = element()
    const document = { documentElement: root, createElement: element, querySelector: () => null,
        head: { appendChild () {} }, body: { classList: { toggle () {} } } }
    const { ThemesService } = load('tabby-core/src/services/themes.service', { '../themeColors': palette }, document)
    const store = { appearance: { colorSchemeMode: 'auto', spaciness: 1 }, accessibility: {}, terminal: {} }
    const config = { ready$: new Subject(), changed$: new Subject(), getDefaults: () => store, enabledServices: x => x }
    const platform = { themeChanged$: new Subject(), getTheme: () => 'dark' }
    const standard = { name: 'standard', css: '', followsColorScheme: true }
    const themes = new ThemesService(config, standard, platform, [standard, { name: 'plugin', css: '' }])
    const read = el => el.style.getPropertyValue('--bs-body-bg')
    assert.equal(read(root), fjordDark.background)
    const events = []
    themes.themeChanged$.subscribe(() => events.push(read(root)))
    config.store = store
    config.ready$.next(true)
    platform.getTheme = () => 'light'
    platform.themeChanged$.next('light')
    const pane = element()
    const other = { ...fjordDark, name: fjordLight.name }
    const scheme = themes.resolveColorScheme(other)
    themes.applyPaneTheme(pane, scheme)
    assert.equal(read(pane), other.background)
    assert.equal(read(root), fjordLight.background)
    assert.equal(getTerminalBackgroundColor(config, themes, scheme), other.background)
    assert.equal(getXtermBackgroundColor(config, themes, scheme), `${other.background}00`)
    themes.applyPaneTheme(pane, themes.resolveColorScheme(null))
    assert.equal(read(pane), '')
    store.terminal.lightColorScheme = { ...fjordLight, background: '#ffffff', backgroundPattern: undefined }
    config.changed$.next()
    assert.equal(getXtermBackgroundColor(config, themes, null), '#ffffff')
    store.appearance.vibrancy = true
    config.changed$.next()
    assert.equal(getXtermBackgroundColor(config, themes, null), '#ffffff00')
    root.style.setProperty('unrelated', 'kept')
    store.appearance.theme = 'plugin'
    config.changed$.next()
    assert.deepEqual(events, [fjordDark.background, fjordLight.background, '#ffffff', '#ffffff', ''])
    assert.equal(root.style.getPropertyValue('unrelated'), 'kept')
})

test('Windows overlay receives the applied foreground and native frames are left alone', () => {
    const Platform = { Windows: 'win', macOS: 'mac' }
    const { default: ElectronModule } = load('tabby-electron/src/index', {
        'tabby-core': { Platform }, 'tabby-ssh': {}, 'tabby-terminal': {}, 'tabby-local': {},
    })
    const appearance = { frame: 'thin' }
    const config = { store: { appearance }, ready$: new Subject(), changed$: new Subject() }
    const host = { platform: Platform.Windows }
    const messages = []
    const electron = { ipcRenderer: { send: (...args) => messages.push(args) } }
    const themes = { themeChanged$: new Subject(), _getActiveColorScheme: () => fjordLight }
    new ElectronModule(config, host, electron, null, null, null, themes, { tabOpened$: new Subject() }, null)
    themes.themeChanged$.next({})
    appearance.frame = 'native'
    themes.themeChanged$.next({})
    host.platform = 'linux'
    appearance.frame = 'thin'
    themes.themeChanged$.next({})
    assert.deepEqual(messages, [['window-set-window-controls-color', { foreground: fjordLight.foreground }]])
})

test('profile overrides replace the complete inherited scheme and follow saved changes without reconnecting', () => {
    const configModule = load('tabby-core/src/services/config.service')
    const { ProfilesService } = load('tabby-core/src/services/profiles.service', { './config.service': configModule })
    const group = { name: 'Group', colors: fjordLight.colors }
    const saved = { id: 'example', type: 'ssh', group: 'g', name: 'server', options: { host: 'original' } }
    const store = { profiles: [saved], profileDefaults: { ssh: { terminalColorScheme: fjordDark } },
        groups: [{ id: 'g', defaults: { ssh: { terminalColorScheme: group } } }] }
    const service = new ProfilesService(null, { store }, null, null, null, null, [{ id: 'ssh' }])
    const profile = service.getConfigProxyForProfile(saved)
    assert.deepEqual(profile.terminalColorScheme, group)
    profile.terminalColorScheme = fjordLight
    assert.deepEqual(service.getProfileColorScheme(profile), fjordLight)
    profile.terminalColorScheme = undefined
    profile.__cleanup()
    assert.equal(saved.terminalColorScheme, undefined)
    assert.deepEqual(service.getProfileColorScheme(profile), group)
    store.profiles = [{ ...saved, group: '', options: { host: 'changed' } }]
    assert.deepEqual(service.getProfileColorScheme(profile), fjordDark)
    assert.equal(profile.options.host, 'original')
    assert.equal(service.getProfileColorScheme(undefined), null)
})

test('editing and cancelling leave the saved scheme, stock palette and custom list independent', async () => {
    const { ColorSchemeSettingsForModeComponent: Editor } = load('tabby-terminal/src/components/colorSchemeSettingsForMode.component', {
        '../api/colorSchemeProvider': providers,
    })
    const terminal = { colorScheme: fjordDark, customColorSchemes: [] }
    let saves = 0
    const config = { changed$: new Subject(), store: { terminal }, save: () => saves++, enabledServices: x => x }
    const editor = new Editor([new DefaultColorSchemes()], { markForCheck () {} }, { showMessageBox: async () => ({ response: 0 }) }, { instant: x => x }, config)
    editor.configKey = 'colorScheme'
    await editor.ngOnInit()
    editor.selectScheme(editor.selected)
    editor.editScheme()
    const initialDraft = editor.draft
    editor.setColor(1, '#abcdef')
    editor.setColor('background', '#112233')
    assert.notEqual(initialDraft, editor.draft)
    assert.equal(editor.draft.background, '#112233')
    editor.cancelEditing()
    assert.equal(saves, 1)
    assert.notEqual(fjordDark.colors[1], '#abcdef')
    assert.deepEqual(terminal.colorScheme, fjordDark)
    editor.editScheme()
    editor.setColor(1, '#abcdef')
    editor.saveScheme()
    assert.equal(terminal.colorScheme.colors[1], '#abcdef')
    assert.notEqual(terminal.customColorSchemes[0].colors, terminal.colorScheme.colors)
    assert.equal(editor.selected, editor.customColorSchemes[0])
    editor.editScheme()
    editor.draft.name = 'Renamed'
    editor.saveScheme()
    assert.deepEqual(terminal.customColorSchemes.map(x => x.name), ['Renamed'])
    const sameName = { ...fjordDark, foreground: '#abcdef' }
    terminal.customColorSchemes.push(sameName)
    editor.editScheme()
    editor.setColor(1, '#123456')
    editor.saveScheme()
    assert.equal(terminal.customColorSchemes.length, 2)
    await editor.deleteScheme(editor.current)
    assert.deepEqual(terminal.customColorSchemes, [sameName])
    assert.deepEqual(editor.current, fjordDark)
    editor.ngOnDestroy()
})
