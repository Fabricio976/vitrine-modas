'use client'

import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ revalidateOnFocus: true, dedupingInterval: 3000 }}>
      {children}
    </SWRConfig>
  )
}
