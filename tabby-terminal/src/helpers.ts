import { ConfigService, ThemesService, Theme, TerminalColorScheme } from 'tabby-core'

function getActiveTerminalTheme (
    themes: ThemesService,
): { appTheme: Theme, appColorScheme: TerminalColorScheme } {
    const appTheme = themes.findCurrentTheme()
    const appColorScheme = themes._getActiveColorScheme()

    return { appTheme, appColorScheme }
}

export function getTerminalBackgroundColor (
    config: ConfigService,
    themes: ThemesService,
    scheme: TerminalColorScheme | null,
): string|null {
    const { appTheme, appColorScheme } = getActiveTerminalTheme(themes)

    if (!appTheme.followsColorScheme) {
        return config.store.terminal.background === 'colorScheme' ? (scheme ?? appColorScheme).background : null
    }
    return scheme && scheme.background.toLowerCase() !== appColorScheme.background.toLowerCase() ? scheme.background : null
}

export function getXtermBackgroundColor (
    config: ConfigService,
    themes: ThemesService,
    scheme: TerminalColorScheme | null,
): string {
    const { appTheme, appColorScheme } = getActiveTerminalTheme(themes)
    const effective = scheme ?? appColorScheme
    const configured = getTerminalBackgroundColor(config, themes, scheme)
    const background = configured ?? (appTheme.followsColorScheme ? appColorScheme.background : appTheme.terminalBackground)
    const showFjord = appTheme.followsColorScheme === true && effective.backgroundPattern === 'fjord'
    // Preserve the RGB channels for xterm's contrast, selection and reverse-video calculations.
    if (showFjord || !configured && config.store.appearance.vibrancy) {
        return /^#[\da-f]{6}/i.test(background) ? background.slice(0, 7) + '00' : '#00000000'
    }
    return background
}

export function normalizePasteLineEndings (data: string): string {
    return data.replace(/\r?\n/g, '\r')
}
