import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker'
import { Injectable } from '@angular/core'
import { Theme } from './api'
import { fjordDark } from './themeColors'

/** @hidden */
@Injectable({ providedIn: 'root' })
export class NewTheme extends Theme {
    name = _('Follow the color scheme')
    css = require('./theme.new.scss')
    terminalBackground = fjordDark.background
    followsColorScheme = true
}
