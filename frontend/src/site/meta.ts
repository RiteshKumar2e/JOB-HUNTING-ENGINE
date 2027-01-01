import { useEffect } from 'react'

const tag = (name: string) => document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`) ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name }))

/** Names a page for the browser tab and for search engines. Pages with private content stay out of search. */
export function usePageMeta(title: string, description: string, isPrivate = false) {
  useEffect(() => {
    document.title = title
    tag('description').content = description
    tag('robots').content = isPrivate ? 'noindex' : 'index, follow'
  }, [title, description, isPrivate])
}
