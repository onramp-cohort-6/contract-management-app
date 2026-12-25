import { useEffect, useState } from 'react'

// Only the rolling expiry filter needs a new query at midnight.
export function useExpiryWindow(enabled: boolean) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    let timer: number
    function update() {
      window.clearTimeout(timer)
      const current = new Date()
      setNow(current)
      const midnight = Date.UTC(
        current.getUTCFullYear(),
        current.getUTCMonth(),
        current.getUTCDate() + 1,
      )
      timer = window.setTimeout(update, midnight - current.getTime())
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      window.clearTimeout(timer)
    }
  }, [enabled])
  return enabled ? now : new Date()
}
