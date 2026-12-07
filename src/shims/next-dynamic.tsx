// next/dynamic yerine React.lazy tabanlı minimal karşılık (ssr seçeneği yok sayılır).
import React, { Suspense, lazy, type ComponentType, type ReactNode } from 'react'

type Loader<P> = () => Promise<{ default: ComponentType<P> } | ComponentType<P>>
interface Options { ssr?: boolean; loading?: () => ReactNode }

export default function dynamic<P = any>(loader: Loader<P>, opts: Options = {}) {
  const Lazy = lazy(async () => {
    const mod: any = await loader()
    return { default: mod?.default ?? mod }
  })
  const Fallback = opts.loading
  function Dynamic(props: any) {
    return (
      <Suspense fallback={Fallback ? <Fallback /> : null}>
        <Lazy {...props} />
      </Suspense>
    )
  }
  return Dynamic as unknown as ComponentType<P>
}
