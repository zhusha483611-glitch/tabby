/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker'

import { Component, Inject, Input, ChangeDetectionStrategy, ChangeDetectorRef, HostBinding, Output, EventEmitter } from '@angular/core'
import deepEqual from 'deep-equal'
import { BaseComponent, ConfigService, normalizeColorScheme, TerminalColorScheme } from 'tabby-core'
import { loadColorSchemes, schemeList, TerminalColorSchemeProvider } from '../api/colorSchemeProvider'

_('Search color schemes')

/** @hidden */
@Component({
    selector: 'color-scheme-selector',
    templateUrl: './colorSchemeSelector.component.pug',
    styles: [`
        :host {
            display: block;
            max-height: 100vh;
            overflow-y: auto;
        }
    `],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColorSchemeSelectorComponent extends BaseComponent {
    private stockColorSchemes: TerminalColorScheme[] = []
    allColorSchemes: TerminalColorScheme[] = []
    selected?: TerminalColorScheme
    filter = ''

    @Input() model?: TerminalColorScheme|null
    @Output() modelChange = new EventEmitter<TerminalColorScheme|undefined>()

    @HostBinding('class.content-box') true

    constructor (
        @Inject(TerminalColorSchemeProvider) private colorSchemeProviders: TerminalColorSchemeProvider[],
        private changeDetector: ChangeDetectorRef,
        public config: ConfigService,
    ) {
        super()
        this.subscribeUntilDestroyed(config.changed$, () => this.update())
    }

    async ngOnInit () {
        this.stockColorSchemes = await loadColorSchemes(this.config.enabledServices(this.colorSchemeProviders))
        this.update()
    }

    private update () {
        this.allColorSchemes = schemeList(this.config.store.terminal.customColorSchemes).concat(this.stockColorSchemes)
        this.ngOnChanges()
    }

    ngOnChanges () {
        const model = this.model && normalizeColorScheme(this.model)
        this.selected = this.allColorSchemes.find(x => x.name === model?.name && deepEqual(x, model))
        this.changeDetector.markForCheck()
    }

    selectScheme (scheme: TerminalColorScheme|undefined) {
        this.modelChange.emit(scheme && normalizeColorScheme(scheme))
    }
}
