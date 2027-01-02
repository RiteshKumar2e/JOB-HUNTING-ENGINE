import { Spinner } from '@astryxdesign/core/Spinner'
import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Landing from './site/Landing'

const account = (name: 'Login' | 'Register' | 'Forgot' | 'Reset' | 'Verify') => lazy(() => import('./site/Account').then(m => ({ default: m[name] })))
const Login = account('Login'), Register = account('Register'), Forgot = account('Forgot'), Reset = account('Reset'), Verify = account('Verify')
const AppArea = lazy(() => import('./AppArea'))
const Docs = lazy(() => import('./site/Pages').then(m => ({ default: m.Docs })))
const Privacy = lazy(() => import('./site/Pages').then(m => ({ default: m.Privacy })))
const Terms = lazy(() => import('./site/Pages').then(m => ({ default: m.Terms })))
const NotFound = lazy(() => import('./site/Pages').then(m => ({ default: m.NotFound })))

/** Public pages, and the private dashboard under /app. */
export default function App() {
  return <Suspense fallback={<div className="grid min-h-dvh place-items-center"><Spinner aria-label="Loading" /></div>}><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/login" element={<Login />} /><Route path="/register" element={<Register />} /><Route path="/forgot-password" element={<Forgot />} /><Route path="/reset-password" element={<Reset />} /><Route path="/verify" element={<Verify />} />
    <Route path="/features" element={<Navigate replace to="/#features" />} /><Route path="/how-it-works" element={<Navigate replace to="/#how" />} /><Route path="/faq" element={<Navigate replace to="/#questions" />} />
    <Route path="/docs" element={<Docs />} /><Route path="/privacy" element={<Privacy />} /><Route path="/terms" element={<Terms />} />
    <Route path="/app/*" element={<AppArea />} />
    <Route path="*" element={<NotFound />} />
  </Routes></Suspense>
}
