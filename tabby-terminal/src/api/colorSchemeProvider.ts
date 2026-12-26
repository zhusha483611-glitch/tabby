import { normalizeColorScheme, TerminalColorScheme } from 'tabby-core'

/**
 * Extend to add more terminal color schemes
 */
export abstract class TerminalColorSchemeProvider {
    abstract getSchemes (): Promise<TerminalColorScheme[]>
}

export function schemeList (schemes: TerminalColorScheme[]): TerminalColorScheme[] {
    return Array.isArray(schemes) ? schemes.filter(s => typeof s?.name === 'string').map(s => normalizeColorScheme(s)) : []
}

export async function loadColorSchemes (providers: TerminalColorSchemeProvider[]): Promise<TerminalColorScheme[]> {
    const lists = await Promise.all(providers.map(async provider => {
        try {
            return schemeList(await provider.getSchemes())
        } catch (error) {
            console.warn('Could not load color schemes', provider.constructor.name, error)
            return []
        }
    }))
    return lists.flat().sort((a, b) => a.name.localeCompare(b.name))
}
