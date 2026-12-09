import { expect, it, vi } from 'vitest'
import { listPrivateJobs, queryPrivateJobs } from './private-jobs'
it('does not query private storage without a trusted jobs:read principal',async()=>{const db={prepare:vi.fn()};await expect(queryPrivateJobs(db,{subject:'',permissions:[]},{})).rejects.toThrow('权限');await expect(listPrivateJobs(db,{subject:'verified-agent-session',permissions:[]})).rejects.toThrow('权限');expect(db.prepare).not.toHaveBeenCalled()})
