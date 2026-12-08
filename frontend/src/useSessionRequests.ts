import { useCallback, useEffect, useRef } from 'react'
import { api as send, request as readJSON } from './api'

// A mounted session owns its requests. Abort on unmount, and reject late
// responses before their continuations can start work under a different login.
export function useSessionRequests() {
  const scope = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    scope.current = controller
    return () => controller.abort()
  }, [])

  const options = useCallback((init: RequestInit) => {
    const signal = scope.current!.signal
    signal.throwIfAborted()
    return { ...init, signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal }
  }, [])
  const request = useCallback(async <T = void,>(path: string, init: RequestInit = {}): Promise<T> => {
    const scoped = options(init)
    const result = await readJSON<T>(path, scoped)
    scoped.signal.throwIfAborted()
    return result
  }, [options])
  const api = useCallback(async (path: string, init: RequestInit = {}): Promise<Response> => {
    const scoped = options(init)
    const response = await send(path, scoped)
    scoped.signal.throwIfAborted()
    return response
  }, [options])
  return { request, api }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
