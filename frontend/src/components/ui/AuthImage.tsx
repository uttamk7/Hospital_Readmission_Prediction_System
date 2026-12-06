import { useEffect, useState } from 'react'
import { fetchBlob } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Skeleton } from './States'

/** Protected PNGs need the bearer token, so fetch as a blob and use an object URL. */
export function AuthImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let revoked = false
    let objectUrl: string | null = null
    fetchBlob(path)
      .then((b) => {
        if (revoked) return
        objectUrl = URL.createObjectURL(b)
        setUrl(objectUrl)
      })
      .catch(() => !revoked && setFailed(true))
    return () => {
      revoked = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [path])

  if (failed) return <div className={cn('grid place-items-center rounded-md border border-line bg-sunken p-8 text-sm text-muted', className)}>Figure unavailable</div>
  if (!url) return <Skeleton className={cn('aspect-[4/3] w-full', className)} />
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block rounded-md border border-line bg-white p-2">
      <img src={url} alt={alt} className={cn('w-full object-contain', className)} loading="lazy" />
    </a>
  )
}
