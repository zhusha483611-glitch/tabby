import Color from 'color'
import { TerminalColorScheme } from './api/theme'

// Core also paints the unlock screen, before terminal providers or the user store are available.
export const fjordDark: TerminalColorScheme = {
    name: 'Tabby Fjord',
    background: '#101c2b', foreground: '#dce9f4',
    cursor: '#65e2cf', cursorAccent: '#101c2b',
    selection: '#519cdd69', selectionForeground: '#ffffff',
    backgroundPattern: 'fjord',
    colors: [
        '#18293b', '#ff858e', '#75dfad', '#ffd187', '#79baff', '#c6a5ff', '#65e2cf', '#c3d5e6',
        '#7893ab', '#ffabb1', '#a0f1c8', '#ffe2ae', '#a5d4ff', '#dfc7ff', '#99f3e6', '#f5faff',
    ],
}

export const fjordLight: TerminalColorScheme = {
    name: 'Tabby Fjord Light',
    background: '#f3f7fb', foreground: '#22384d',
    cursor: '#00766e', cursorAccent: '#ffffff',
    selection: '#5699e052', selectionForeground: '#102a43',
    backgroundPattern: 'fjord',
    colors: [
        '#172a3e', '#b8324d', '#17734c', '#905600', '#155eac', '#774aba', '#00746f', '#c7d7e6',
        '#577087', '#cd3752', '#208154', '#a26409', '#236ec3', '#8952c9', '#00847b', '#ffffff',
    ],
}

function cssColor (value: unknown): string|undefined {
    if (typeof value !== 'string' || !value.trim()) {
        return undefined
    }
    if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) {
        return value
    }
    try {
        const color = Color(value.trim())
        return color.alpha() === 1 ? color.hex() : color.hexa()
    } catch {
        return undefined
    }
}

/** Read old snapshots and plugin colors without modifying the user's saved palette. */
export function normalizeColorScheme (scheme: Partial<TerminalColorScheme>|null|undefined, fallback = fjordDark): TerminalColorScheme {
    if (!scheme || typeof scheme !== 'object') {
        scheme = fallback
    }
    const colors = Array.isArray(scheme.colors) ? scheme.colors : []
    const result: TerminalColorScheme = {
        name: typeof scheme.name === 'string' ? scheme.name : fallback.name,
        background: cssColor(scheme.background) ?? fallback.background,
        foreground: cssColor(scheme.foreground) ?? fallback.foreground,
        cursor: cssColor(scheme.cursor) ?? cssColor(scheme.foreground) ?? fallback.cursor,
        colors: Array.from({ length: Math.max(16, Math.min(256, colors.length)) },
            (_, i) => cssColor(colors[i]) ?? (i < 16 ? fallback.colors[i] : '')),
    }
    for (const key of ['selection', 'selectionForeground', 'cursorAccent'] as const) {
        const value = cssColor(scheme[key])
        if (value) {
            result[key] = value
        }
    }
    if (scheme.backgroundPattern === 'fjord') {
        result.backgroundPattern = 'fjord'
    }
    return result
}

const black = Color('#000')
const white = Color('#fff')

// Test the rounded sRGB result, not an unrepresentable floating-point color.
export function readable (value: string, background: ReturnType<typeof Color>, minimum: number): string {
    const color = Color(value)
    if (color.contrast(background) >= minimum) {
        return color.alpha() === 1 ? value : color.hex()
    }
    const ink = black.contrast(background) > white.contrast(background) ? black : white
    let result = ink.hex()
    let lo = 0
    let hi = 1
    for (let i = 0; i < 9; i++) {
        const t = (lo + hi) / 2
        const candidate = color.mix(ink, t).hex()
        if (Color(candidate).contrast(background) >= minimum) {
            result = candidate
            hi = t
        } else {
            lo = t
        }
    }
    return result
}

export function displayColors (scheme: TerminalColorScheme, minimum: number): TerminalColorScheme {
    const bg = Color(scheme.background)
    const foreground = readable(scheme.foreground, bg, minimum)
    const cursor = readable(scheme.cursor, bg, Math.min(3, minimum))
    const selection = scheme.selection ?? readable(scheme.colors[4], bg, minimum).slice(0, 7) + '55'
    const tint = Color(selection)
    const selected = bg.alpha(1).mix(tint.alpha(1), tint.alpha()).round()
    return {
        ...scheme, foreground, cursor, selection,
        selectionForeground: readable(scheme.selectionForeground ?? foreground, selected, minimum),
        cursorAccent: readable(scheme.cursorAccent ?? scheme.background, Color(cursor), minimum),
    }
}

/** Shared by the application shell and each independently colored terminal pane. */
export function themeVariables (scheme: TerminalColorScheme, minimum: number): Record<string, string> {
    const { background, foreground, colors } = scheme
    const bg = Color(background).alpha(1)
    const fg = Color(foreground).alpha(1)
    const dark = bg.luminosity() < fg.luminosity()
    const shade = dark ? black : white
    const panel = bg.mix(shade, .16).hex()
    const rail = bg.mix(shade, .32).hex()
    const hover = bg.mix(fg, .055).hex()
    const raised = bg.mix(fg, .10).hex()
    const onSurface = (color: string) => readable(color, bg, minimum)
    const muted = onSurface(fg.mix(bg, .28).hex())
    const accent = onSurface(colors[4])
    const rgb = (color: string) => Color(color).alpha(1).rgb().round().array().join(', ')
    const vars: Record<string, string> = {
        '--body-bg': background,
        '--theme-bg': background, '--theme-fg': foreground,
        '--theme-bg-more': panel, '--theme-bg-more-2': rail,
        '--theme-bg-less': hover, '--theme-bg-less-2': raised,
        '--theme-fg-more': onSurface(fg.mix(bg, .15).hex()), '--theme-fg-more-2': muted,
        '--theme-fg-less': readable(foreground, Color(hover), minimum),
        '--theme-fg-less-2': readable(foreground, Color(raised), minimum),
        '--theme-accent': accent,
        '--bs-body-bg': background, '--bs-body-bg-rgb': rgb(background),
        '--bs-body-color': foreground, '--bs-body-color-rgb': rgb(foreground),
        '--bs-emphasis-color': foreground, '--bs-emphasis-color-rgb': rgb(foreground),
        '--bs-border-color': bg.mix(fg, .20).hex(),
        '--bs-border-color-translucent': bg.mix(fg, .16).hex(),
        '--bs-focus-ring-color': `rgba(${rgb(accent)}, .32)`,
        '--bs-link-color-rgb': rgb(accent),
        '--bs-link-hover-color': accent, '--bs-link-hover-color-rgb': rgb(accent),
        '--bs-secondary-color-rgb': rgb(muted), '--bs-tertiary-color-rgb': rgb(muted),
        '--bs-secondary-bg-rgb': rgb(raised), '--bs-tertiary-bg-rgb': rgb(panel),
        '--theme-color-scheme': dark ? 'dark' : 'light',
        '--bs-btn-close-filter': dark ? 'invert(1)' : 'none',
        '--bs-code-color': onSurface(colors[5]),
    }
    for (const [i, key] of ['black', 'red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'gray', 'gray-dark'].entries()) {
        vars[`--bs-${key}`] = colors[i]
    }
    const roles = {
        primary: accent, info: onSurface(colors[6]), success: onSurface(colors[2]),
        warning: onSurface(colors[3]), danger: onSurface(colors[1]), link: accent,
        secondary: raised, tertiary: panel, dark: rail, light: foreground,
    }
    for (const [key, value] of Object.entries(roles)) {
        const color = Color(value)
        const surface = key === 'secondary' || key === 'tertiary' || key === 'dark'
        const text = surface ? muted : onSurface(value)
        const subtle = bg.mix(color, .12).hex()
        const over = color.mix(fg, .12).hex()
        const active = key === 'secondary' ? accent : color.mix(bg, .18).hex()
        vars[`--bs-${key}`] = value
        vars[`--bs-${key}-rgb`] = rgb(value)
        vars[`--bs-${key}-color`] = text
        vars[`--bs-${key}-bg`] = surface ? value : subtle
        vars[`--bs-${key}-bg-subtle`] = subtle
        vars[`--bs-${key}-border-subtle`] = bg.mix(color, .45).hex()
        vars[`--bs-${key}-text-emphasis`] = readable(text, Color(subtle), minimum)
        vars[`--theme-${key}`] = value
        vars[`--theme-${key}-fg`] = readable(surface ? foreground : background, color, minimum)
        vars[`--theme-${key}-more`] = color.mix(shade, .2).hex()
        vars[`--theme-${key}-more-2`] = color.mix(shade, .4).hex()
        vars[`--theme-${key}-less`] = over
        vars[`--theme-${key}-less-2`] = color.mix(fg, .25).hex()
        vars[`--theme-${key}-hover-fg`] = readable(vars[`--theme-${key}-fg`], Color(over), minimum)
        vars[`--theme-${key}-active-bg`] = active
        vars[`--theme-${key}-active-fg`] = readable(surface && key !== 'secondary' ? foreground : background, Color(active), minimum)
    }
    return vars
}
