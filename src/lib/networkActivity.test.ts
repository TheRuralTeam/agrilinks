import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginNetworkRequest,
  getNetworkActivitySnapshot,
  subscribeNetworkActivity,
} from './networkActivity'

describe('networkActivity', () => {
  beforeEach(() => {
    // A previous failed request must not leak into the next independent assertion.
    const snapshot = getNetworkActivitySnapshot()
    snapshot.activeRequests.forEach((request) => {
      const finish = beginNetworkRequest(`https://oqcrfqtlfqwrxxmsjpaf.supabase.co/rest/v1/`)
      finish({ ok: true, status: 200 })
    })
    vi.restoreAllMocks()
  })

  it('tracks the active Supabase service and removes a request after its response', () => {
    const finish = beginNetworkRequest('https://oqcrfqtlfqwrxxmsjpaf.supabase.co/rest/v1/products')

    const active = getNetworkActivitySnapshot().activeRequests
    expect(active).toHaveLength(1)
    expect(active[0].service).toBe('base de dados')
    expect(active[0].method).toBe('GET')

    finish({ ok: true, status: 200 })

    expect(getNetworkActivitySnapshot().activeRequests).toHaveLength(0)
    expect(getNetworkActivitySnapshot().lastSuccessAt).not.toBeNull()
  })

  it('keeps a service failure until that same service responds successfully', () => {
    const failDatabaseRequest = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/rest/v1/users',
    )
    failDatabaseRequest({ ok: false, status: 503 })

    expect(getNetworkActivitySnapshot().lastFailure).toMatchObject({
      service: 'base de dados',
      status: 503,
    })

    const authRequest = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/auth/v1/health',
    )
    authRequest({ ok: true, status: 200 })
    expect(getNetworkActivitySnapshot().lastFailure?.service).toBe('base de dados')

    const recoveredDatabaseRequest = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/rest/v1/users',
    )
    recoveredDatabaseRequest({ ok: true, status: 200 })
    expect(getNetworkActivitySnapshot().lastFailure).toBeNull()
  })

  it('publishes activity updates and allows listeners to unsubscribe', () => {
    const snapshots: number[] = []
    const unsubscribe = subscribeNetworkActivity((snapshot) => {
      snapshots.push(snapshot.activeRequests.length)
    })

    const finish = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/storage/v1/object',
    )
    finish({ ok: true, status: 200 })
    unsubscribe()

    const updateCountAfterUnsubscribe = snapshots.length
    const nextFinish = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/functions/v1/geocoding-search',
    )
    nextFinish({ ok: true, status: 200 })

    expect(snapshots).toEqual([0, 1, 0])
    expect(snapshots).toHaveLength(updateCountAfterUnsubscribe)
  })

  it('finishes a request only once', () => {
    const finish = beginNetworkRequest(
      'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/rest/v1/users',
    )

    finish({ ok: false, status: 503 })
    finish({ ok: true, status: 200 })

    expect(getNetworkActivitySnapshot().activeRequests).toHaveLength(0)
    expect(getNetworkActivitySnapshot().lastFailure?.status).toBe(503)
  })
})
