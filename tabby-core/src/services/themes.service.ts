import { Inject, Injectable } from '@angular/core'
import { Subject, Observable, merge } from 'rxjs'
import Color from 'color'
import { ConfigService } from './config.service'
import { TerminalColorScheme, Theme } from '../api/theme'
import { PlatformService } from '../api/platform'
import { NewTheme } from '../theme'
import { displayColors, fjordDark, fjordLight, normalizeColorScheme, readable, themeVariables } from '../themeColors'

@Injectable({ providedIn: 'root' })
export class ThemesService {
    get themeChanged$ (): Observable<Theme> { return this.themeChanged }
    private themeChanged = new Subject<Theme>()
    private styleElement = document.createElement('style')
    private customCSS = document.querySelector('style#custom-css') ?? document.createElement('style')
    private activeScheme: TerminalColorScheme
    private minimum = 4
    get minimumContrastRatio (): number { return this.minimum }
    private scopedProperties = new WeakMap<HTMLElement, Map<string, string>>()

    /** @hidden */
    private constructor (
        private config: ConfigService,
        private standardTheme: NewTheme,
        private platform: PlatformService,
        @Inject(Theme) private themes: Theme[],
    ) {
        this.styleElement.id = 'theme'
        document.head.appendChild(this.styleElement)
        if (!this.customCSS.parentNode) {
            this.customCSS.id = 'custom-css'
            document.head.appendChild(this.customCSS)
        }
        this.applyTheme(standardTheme)
        config.ready$.subscribe(() => {
            this.applyTheme(this.findCurrentTheme())
            merge(platform.themeChanged$, config.changed$).subscribe(() => this.applyTheme(this.findCurrentTheme()))
        })
    }

    private getConfigStoreOrDefaults (): any {
        // The vault unlock screen appears before the user store is available.
        return this.config.store ?? this.config.getDefaults()
    }

    findTheme (name: string): Theme|null {
        return this.config.enabledServices(this.themes).find(x => x.name === name) ?? null
    }

    findCurrentTheme (): Theme {
        return this.findTheme(this.getConfigStoreOrDefaults().appearance.theme) ?? this.standardTheme
    }

    /** @hidden */
    _getActiveColorScheme (): TerminalColorScheme {
        return this.activeScheme
    }

    /** @hidden */
    resolveColorScheme (override?: TerminalColorScheme|null): TerminalColorScheme {
        return override ? displayColors(normalizeColorScheme(override, this.activeScheme), this.minimum) : this.activeScheme
    }

    /** @hidden Adjust foreground contrast without changing the original ANSI palette. */
    readableText (foreground: string, background: string): string {
        return readable(foreground, Color(background), this.minimum)
    }

    /** @hidden Scope profile overrides to the pane, never to its siblings or the window. */
    applyPaneTheme (element: HTMLElement, scheme: TerminalColorScheme): void {
        const scoped = scheme !== this.activeScheme && this.findCurrentTheme().followsColorScheme
        this.setVariables(element, scoped ? themeVariables(scheme, this.minimum) : {})
    }

    private setVariables (element: HTMLElement, vars: Record<string, string>): void {
        const style = element.style
        const previous = this.scopedProperties.get(element) ?? new Map<string, string>()
        for (const [key, value] of previous) {
            if (!(key in vars)) {
                style.setProperty(key, value)
                previous.delete(key)
            }
        }
        for (const [key, value] of Object.entries(vars)) {
            if (!previous.has(key)) {
                previous.set(key, style.getPropertyValue(key))
            }
            style.setProperty(key, value)
        }
        this.scopedProperties.set(element, previous)
    }

    applyTheme (theme: Theme): void {
        const { appearance, terminal, accessibility } = this.getConfigStoreOrDefaults()
        const mode = appearance.colorSchemeMode
        const light = mode === 'light' || mode === 'auto' && this.platform.getTheme() === 'light'
        const scheme = normalizeColorScheme(light ? terminal.lightColorScheme : terminal.colorScheme, light ? fjordLight : fjordDark)
        const ratio = Number(terminal.minimumContrastRatio)
        this.minimum = ratio >= 1 && ratio <= 21 ? ratio : 4
        this.activeScheme = displayColors(scheme, this.minimum)
        const background = Color(scheme.background)
        const isLight = background.luminosity() >= Color(this.activeScheme.foreground).luminosity()
        document.body.classList.toggle('light-theme', isLight)
        document.body.classList.toggle('no-animations', !accessibility.animations)
        const vars = theme.followsColorScheme ? themeVariables(this.activeScheme, this.minimum) : {}
        vars['--body-bg'] = appearance.vibrancy ? background.fade(.6).string() : scheme.background
        vars['--spaciness'] = String(appearance.spaciness)
        this.setVariables(document.documentElement, vars)
        if (this.styleElement.textContent !== theme.css) {
            this.styleElement.textContent = theme.css
        }
        if (this.customCSS.textContent !== appearance.css) {
            this.customCSS.textContent = appearance.css ?? ''
        }
        this.themeChanged.next(theme)
    }
}
