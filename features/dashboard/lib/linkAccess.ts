import { getAdminMetaAction } from '@/features/dashboard/actions/getAdminMetaAction'
import { PLATFORM_PAGE_LIST } from './sidebarAccess'

type MetaList = { path: string; isHidden?: boolean | null; hideCreate?: boolean | null }

/**
 * Which dashboard links the signed-in role can open, decided with the same rules the pages use:
 * a platform page follows its backing list (platformGate), a list/item page needs the list visible,
 * a create page also needs create allowed. Desks use it to leave out buttons that would 404.
 */
export async function getLinkAccess() {
  const response = await getAdminMetaAction()
  const lists: MetaList[] = response.success ? response.data?.lists ?? [] : []
  const byPath = new Map(lists.map((list) => [list.path, list]))
  const hidden = (path: string) => byPath.get(path)?.isHidden === true

  return function canOpen(href: string): boolean {
    const path = href.split(/[?#]/)[0]
    if (!path.startsWith('/dashboard/')) return true
    const [first, second, third] = path.slice('/dashboard/'.length).split('/')
    if (!first) return true
    if (first === 'platform') {
      if (!second) return true
      return !hidden(second) && !hidden(PLATFORM_PAGE_LIST[second] ?? second)
    }
    const list = byPath.get(first)
    if (!list) return true // not a list route (signin, init, …); the page decides
    if (list.isHidden) return false
    if (second === 'create' && !third) return list.hideCreate !== true
    return true
  }
}

export type CanOpen = Awaited<ReturnType<typeof getLinkAccess>>
