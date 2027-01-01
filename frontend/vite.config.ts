import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const PUBLIC = ['/', '/docs', '/privacy', '/terms']

/** robots.txt, sitemap.xml and the social tags need the site's full address, which only the environment knows. */
function site(url: string): Plugin {
  const files: Record<string, [string, string]> = {
    'robots.txt': ['text/plain', `User-agent: *\nDisallow: /app\nDisallow: /api\n\nSitemap: ${url}/sitemap.xml\n`],
    'sitemap.xml': ['application/xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PUBLIC.map(p => `  <url><loc>${url}${p}</loc></url>`).join('\n')}\n</urlset>\n`],
  }
  return {
    name: 'jobhunt-site',
    transformIndexHtml: html => html.replaceAll('%SITE%', url),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files[(req.url ?? '').slice(1)]
        if (!file) return next()
        res.setHeader('Content-Type', file[0]); res.end(file[1])
      })
    },
    generateBundle() { for (const [fileName, [, source]] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source }) },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // localhost is tried as IPv6 first, which costs 0.2 s on each new connection on Windows.
  const proxy = { '/api': { target: (env.VITE_API_URL || 'http://localhost:8000').replace('//localhost', '//127.0.0.1') } }
  return {
    plugins: [react(), tailwindcss(), site((env.VITE_SITE_URL || 'http://localhost:5173').replace(/\/$/, ''))],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 5173, strictPort: true, proxy },
  }
})
