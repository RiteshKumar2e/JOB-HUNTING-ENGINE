import './index.css'
import '@fontsource-variable/source-sans-3'
import '@fontsource-variable/source-serif-4'
import { LayerProvider } from '@astryxdesign/core/Layer'
import { LinkProvider } from '@astryxdesign/core/Link'
import { Theme } from '@astryxdesign/core/theme'
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, type AnchorHTMLAttributes, type Ref } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom'
import { ApiError } from './api'
import App from './App'
import { notify } from './components/notify'
import { jobhuntTheme } from './theme/jobhunt.js'

/** Lets every Astryx link move inside the app without reloading the page. */
function RouterLink({ href = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement> }) {
  return href.startsWith('/') ? <Link to={href} {...props} /> : <a href={href} {...props} />
}

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400) } },
  // A mutation with meta.done shows that text once it has worked.
  mutationCache: new MutationCache({ onSuccess: (_data, _vars, _ctx, mutation) => { if (mutation.meta?.done) notify(String(mutation.meta.done)) } }),
})
const router = createBrowserRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <Theme theme={jobhuntTheme} mode="light">
        <LinkProvider component={RouterLink}>
          <LayerProvider><RouterProvider router={router} /></LayerProvider>
        </LinkProvider>
      </Theme>
    </QueryClientProvider>
  </StrictMode>,
)
