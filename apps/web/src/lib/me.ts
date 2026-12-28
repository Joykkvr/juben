import type { Me } from '@juben/contract'
import { createContext, useContext } from 'react'

/** 登录后的页面都在它里面，所以取的时候一定有值。 */
export const MeContext = createContext<Me | null>(null)
export const useSignedIn = (): Me => useContext(MeContext)!
