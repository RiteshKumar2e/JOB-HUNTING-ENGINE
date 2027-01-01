import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral'

/**
 * JobHunt's design tokens: every colour, radius, shadow and font in the app comes from here.
 * After an edit run `npm run theme`, which rebuilds jobhunt.css and jobhunt.js.
 */
const ivory = '#faf7f0', white = '#ffffff', sand = '#f4efe5', line = '#e4ded3', lineStrong = '#cfc7ba', control = '#958d83'
const charcoal = '#26221f', grey = '#655e57', faint = '#a59d93'
const burgundy = '#7a1f2e', burgundyWash = '#f6eae9'
const green = '#2f6b43', greenWash = '#e6f0e6', amber = '#875508', amberWash = '#faefd6', red = '#a3271f', redWash = '#fbe7e3', slate = '#3f5b73', slateWash = '#e8eef3'

export const colorModes = ['light'] as const

export const jobhuntTheme = defineTheme({
  name: 'jobhunt',
  extends: neutralTheme,
  typography: {
    scale: { base: 15, ratio: 1.17 },
    body: { family: 'Source Sans 3 Variable', fallbacks: '"Segoe UI", system-ui, sans-serif' },
    heading: { family: 'Source Serif 4 Variable', fallbacks: 'Georgia, serif', weights: { 1: 'semibold', 2: 'semibold', 3: 'semibold', 4: 'semibold' } },
  },
  radius: { base: 3, multiplier: 1 },
  motion: { fast: 120, medium: 220, slow: 700, ratio: 0.75 },
  tokens: {
    '--color-background-body': ivory,
    '--color-background-surface': white,
    '--color-background-card': white,
    '--color-background-popover': white,
    '--color-background-muted': sand,
    '--color-background-inverted': charcoal,
    '--color-text-primary': charcoal,
    '--color-text-secondary': grey,
    '--color-text-disabled': faint,
    '--color-text-accent': burgundy,
    '--color-icon-primary': charcoal,
    '--color-icon-secondary': grey,
    '--color-icon-disabled': faint,
    '--color-icon-accent': burgundy,
    '--color-accent': burgundy,
    '--color-accent-muted': burgundyWash,
    '--color-on-accent': white,
    '--color-neutral': '#6b532b1c',
    '--color-overlay': '#26221f73',
    '--color-overlay-hover': '#26221f0a',
    '--color-overlay-pressed': '#26221f17',
    '--color-border': line,
    '--color-border-emphasized': lineStrong,
    '--color-border-control': control,
    '--color-track': line,
    '--color-skeleton': '#ebe5da',
    '--color-shadow': '#3d2f2014',
    '--color-background-green': greenWash, '--color-text-green': green, '--color-background-red': redWash, '--color-text-red': red,
    '--color-background-yellow': amberWash, '--color-text-yellow': amber, '--color-background-blue': slateWash, '--color-text-blue': slate,
    '--color-background-pink': burgundyWash, '--color-text-pink': burgundy, '--color-background-gray': sand, '--color-text-gray': grey,
    '--color-success': green, '--color-success-muted': greenWash, '--color-on-success': white, '--color-on-success-muted': green, '--color-text-success': green,
    '--color-warning': '#b9770e', '--color-warning-muted': amberWash, '--color-on-warning': charcoal, '--color-on-warning-muted': amber, '--color-text-warning': amber,
    '--color-error': red, '--color-error-muted': redWash, '--color-on-error': white, '--color-on-error-muted': red, '--color-text-error': red, '--color-background-error-inverted': red,
    '--color-info': slate, '--color-info-muted': slateWash, '--color-on-info': white, '--color-on-info-muted': slate, '--color-text-info': slate,
  },
  components: {
    'app-shell': { base: { backgroundColor: ivory } },
    'app-shell-sidenav': { base: { backgroundColor: sand } },
    'table-header-cell': { base: { color: 'var(--color-text-secondary)', fontWeight: '600' } },
    'table-cell': { base: { fontVariantNumeric: 'tabular-nums' } },
  },
})
