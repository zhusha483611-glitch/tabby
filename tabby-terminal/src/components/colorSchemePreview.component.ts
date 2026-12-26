import { Component, Input, ChangeDetectorRef } from '@angular/core'
import { BaseComponent, ConfigService, getCSSFontFamily, TerminalColorScheme, ThemesService } from 'tabby-core'

/** @hidden */
@Component({
    selector: 'color-scheme-preview',
    templateUrl: './colorSchemePreview.component.pug',
    styleUrls: ['./colorSchemePreview.component.scss'],
})
export class ColorSchemePreviewComponent extends BaseComponent {
    @Input() scheme: TerminalColorScheme
    @Input() fontPreview = false
    preview: TerminalColorScheme
    text: string[]
    inverse: string[]

    constructor (
        public config: ConfigService,
        private themes: ThemesService,
        changeDetector: ChangeDetectorRef,
    ) {
        super()
        this.subscribeUntilDestroyed(themes.themeChanged$, () => {
            this.ngOnChanges()
            changeDetector.markForCheck()
        })
    }

    ngOnChanges (): void {
        this.preview = this.themes.resolveColorScheme(this.scheme)
        const { colors, background } = this.preview
        this.text = colors.slice(0, 16).map(color => this.themes.readableText(color, background))
        this.inverse = colors.slice(0, 9).map(color => this.themes.readableText(colors[0], color))
    }

    getPreviewFontFamily (): string {
        return getCSSFontFamily(this.config.store)
    }
}
