/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
import deepEqual from 'deep-equal'
import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker'
import { Component, Inject, Input, ChangeDetectionStrategy, ChangeDetectorRef, HostBinding } from '@angular/core'
import { BaseComponent, ConfigService, fjordDark, fjordLight, normalizeColorScheme, PlatformService, TerminalColorScheme, TranslateService } from 'tabby-core'
import { loadColorSchemes, schemeList, TerminalColorSchemeProvider } from '../api/colorSchemeProvider'

_('Search color schemes')

/** @hidden */
@Component({
    selector: 'color-scheme-settings-for-mode',
    templateUrl: './colorSchemeSettingsForMode.component.pug',
    styleUrls: ['./colorSchemeSettingsForMode.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColorSchemeSettingsForModeComponent extends BaseComponent {
    @Input() configKey: 'colorScheme'|'lightColorScheme'
    @Input() filter = ''
    stockColorSchemes: TerminalColorScheme[] = []
    customColorSchemes: TerminalColorScheme[] = []
    allColorSchemes: TerminalColorScheme[] = []
    colorIndexes = [...new Array(16).keys()]
    current: TerminalColorScheme
    selected?: TerminalColorScheme
    draft?: TerminalColorScheme

    @HostBinding('class.content-box') true

    constructor (
        @Inject(TerminalColorSchemeProvider) private colorSchemeProviders: TerminalColorSchemeProvider[],
        private changeDetector: ChangeDetectorRef,
        private platform: PlatformService,
        private translate: TranslateService,
        public config: ConfigService,
    ) {
        super()
        this.subscribeUntilDestroyed(config.changed$, () => this.update())
    }

    async ngOnInit () {
        this.stockColorSchemes = await loadColorSchemes(this.config.enabledServices(this.colorSchemeProviders))
        this.update()
    }

    ngOnChanges () {
        this.update()
    }

    selectScheme (scheme: TerminalColorScheme) {
        this.config.store.terminal[this.configKey] = normalizeColorScheme(scheme)
        this.config.save()
        this.cancelEditing()
    }

    update () {
        const terminal = this.config.store.terminal
        // Keep the original snapshot for comparison if another window changes it during editing.
        if (!this.draft) {
            this.current = normalizeColorScheme(terminal[this.configKey], this.configKey === 'lightColorScheme' ? fjordLight : fjordDark)
        }
        this.customColorSchemes = schemeList(terminal.customColorSchemes)
        this.allColorSchemes = this.customColorSchemes.concat(this.stockColorSchemes)
        this.selected = this.allColorSchemes.find(x => x.name === this.current.name && deepEqual(x, this.current))
        this.changeDetector.markForCheck()
    }

    editScheme () {
        this.draft = normalizeColorScheme(this.current)
    }

    setColor (key: number|'foreground'|'background'|'cursor'|'cursorAccent'|'selection'|'selectionForeground', color: string) {
        if (!this.draft) {
            return
        }
        if (typeof key === 'number') {
            this.draft.colors[key] = color
        } else {
            this.draft[key] = color
        }
        this.draft = { ...this.draft }
    }

    saveScheme () {
        if (!this.draft?.name.trim()) {
            return
        }
        const scheme = normalizeColorScheme(this.draft)
        const original = this.selected && this.customColorSchemes.includes(this.selected) ? this.selected : scheme
        this.config.store.terminal.customColorSchemes = [...this.withoutScheme(original), scheme]
        this.selectScheme(scheme)
    }

    cancelEditing () {
        this.draft = undefined
        this.update()
    }

    // Read the latest store even if another window saved during the confirmation dialog.
    private withoutScheme (scheme: TerminalColorScheme): TerminalColorScheme[] {
        const list = this.config.store.terminal.customColorSchemes
        return Array.isArray(list) ? list.filter(x => x?.name !== scheme.name || !deepEqual(normalizeColorScheme(x), scheme)) : []
    }

    async deleteScheme (scheme: TerminalColorScheme) {
        if ((await this.platform.showMessageBox(
            {
                type: 'warning',
                message: this.translate.instant('Delete "{name}"?', scheme),
                buttons: [
                    this.translate.instant('Delete'),
                    this.translate.instant('Keep'),
                ],
                defaultId: 1,
                cancelId: 1,
            },
        )).response === 0) {
            const terminal = this.config.store.terminal
            terminal.customColorSchemes = this.withoutScheme(scheme)
            if (deepEqual(normalizeColorScheme(terminal[this.configKey]), scheme)) {
                terminal[this.configKey] = undefined
            }
            this.config.save()
            this.update()
        }
    }

    colorsTrackBy (index) {
        return index
    }
}
