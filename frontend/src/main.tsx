import './index.css'
import '@fontsource-variable/source-sans-3'
import '@fontsource-variable/source-serif-4'
import { LinkProvider } from '@astryxdesign/core/Link'
import { Theme } from '@astryxdesign/core/theme'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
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

const client: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400) } },
  // A session that ended elsewhere: ask again who is signed in, which leads to the sign-in page.
  queryCache: new QueryCache({ onError: e => { if (e instanceof ApiError && e.code === 'SIGN_IN') client.invalidateQueries({ queryKey: ['auth'] }) } }),
  // A mutation with meta.done shows that text once it has worked.
  mutationCache: new MutationCache({ onSuccess: (_data, _vars, _ctx, mutation) => { if (mutation.meta?.done) notify(String(mutation.meta.done)) } }),
})
const router = createBrowserRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <Theme theme={jobhuntTheme} mode="light">
        <LinkProvider component={RouterLink}>
          <RouterProvider router={router} />
        </LinkProvider>
      </Theme>
    </QueryClientProvider>
  </StrictMode>,
)
