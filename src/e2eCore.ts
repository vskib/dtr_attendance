import { clockIn } from './core/attendance'
import { verifyDbChain } from './core/chain'
import { openDb } from './core/db'
import { registerPerson, reissueCard, resetPin } from './core/people'
import { changeDuty, setNote, setSchedule } from './core/schedule'
import { setSpecialDays } from './core/specialDays'

/** Core functions for the browser tests. main.tsx loads this file only in the e2e build. */
export const core = { db: openDb(), clockIn, registerPerson, reissueCard, resetPin, verifyDbChain, changeDuty, setNote, setSchedule, setSpecialDays }

Object.assign(window, { __core: core })
