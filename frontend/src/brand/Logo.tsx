/** The brand, always drawn from the SVG files in public/brand, so there is one version of it. */
export const Logo = ({ height = 28, on = 'light' }: { height?: number; /** the surface it sits on */ on?: 'light' | 'dark' }) => <img src={`/brand/jobhunt-logo-${on}.svg`} alt="JobHunt" height={height} width={Math.round((height * 151) / 32)} className="block max-w-none" />

/** The symbol alone, for places that already say JobHunt beside it. */
export const Symbol = ({ size = 28 }: { size?: number }) => <img src="/brand/jobhunt-symbol.svg" alt="" height={size} width={size} className="block max-w-none" />
