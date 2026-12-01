// The crop window of a profile photo, shared by teamfind (Profile) and realplan (Edit profile). Any picture the browser can open is taken (no size or type
// limit of its own): it is shown in a square window with the round avatar marked on it; the person drags it to place it (one finger or the mouse) and zooms:
// on a touch screen with a two-finger pinch around the point between the fingers (the slider is hidden there), elsewhere with the slider, the wheel or two buttons. Save draws the square into a 512 x 512 picture and compresses it (WebP, or JPEG where the browser cannot write WebP) until it is
// small, so the upload is a small data URL whatever the photo was. The server checks it again and keeps a small square (packages/cargo/avatar).
//
// `AvatarCrop` is the content (for an app that has its own dialog: teamfind); `AvatarCropDialog` puts it in a dialog of its own (realplan).
// `AvatarRemoveButton` is the × at the top right of the current photo; `AvatarRemoveConfirm` / `AvatarRemoveDialog` ask before it is removed.
// Styles: `@lab/ui/avatar-crop.css`. Test ids: avatar-crop, avatar-crop-view, avatar-crop-zoom(-in|-out), avatar-crop-save, avatar-crop-cancel, avatar-crop-error.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { tr } from './host'

const VIEW = 280 // the crop window, px
const OUT = 512 // the saved square, px
const MAX_ZOOM = 4
const MAX_BYTES = 300_000 // the data URL is made smaller until it fits

/** Opens a picture file as an image element (the browser turns it the way the camera held it). Rejects when it is not a picture the browser can draw. */
function openImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')) }
    img.src = url
  })
}

/** The square of the picture under the window as a small data URL: WebP if the browser writes it, else JPEG on white; the quality goes down until it fits. */
export function encodeSquare(img: HTMLImageElement, sx: number, sy: number, size: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = OUT
  canvas.height = OUT
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  const webp = canvas.toDataURL('image/webp').startsWith('data:image/webp')
  if (!webp) { g.fillStyle = '#fff'; g.fillRect(0, 0, OUT, OUT) }
  g.drawImage(img, sx, sy, size, size, 0, 0, OUT, OUT)
  const type = webp ? 'image/webp' : 'image/jpeg'
  let q = 0.86
  let url = canvas.toDataURL(type, q)
  while (url.length > MAX_BYTES && q > 0.4) { q -= 0.12; url = canvas.toDataURL(type, q) }
  return url
}

/** The class names of the buttons, so they look like the other buttons of the app (the defaults are the plain ones of avatar-crop.css). */
export interface AvatarCropClasses {
  button?: string
  primary?: string
  zoom?: string
}

export interface AvatarCropProps {
  file: File
  saving: boolean
  onCancel: () => void
  onSave: (dataUrl: string) => void
  classes?: AvatarCropClasses
}

export function AvatarCrop({ file, saving, onCancel, onSave, classes = {} }: AvatarCropProps) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 }) // the centre of the picture from the centre of the window, px of the window
  const drag = useRef<{ id: number; x: number; y: number; px: number; py: number } | null>(null)
  // the pointers down on the window (two of them = a pinch) and the start of the pinch: the distance, the zoom, the point between the fingers and the place of the picture
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; zoom: number; mx: number; my: number; px: number; py: number } | null>(null)
  const coarse = useCoarsePointer()
  const btn = classes.button ?? 'avc-btn'
  const primary = classes.primary ?? 'avc-btn avc-btn--primary'
  const zoomBtn = classes.zoom ?? 'avc-btn avc-btn--icon'

  useEffect(() => {
    let alive = true
    setImg(null)
    setFailed(false)
    setZoom(1)
    setPos({ x: 0, y: 0 })
    openImage(file).then((i) => alive && setImg(i), () => alive && setFailed(true))
    return () => { alive = false }
  }, [file])
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.src) }, [img])

  // the picture covers the window at zoom 1; it never leaves a gap at an edge
  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1
  const scale = base * zoom
  const w = img ? img.naturalWidth * scale : VIEW
  const h = img ? img.naturalHeight * scale : VIEW
  const sizeAt = (z: number) => (img ? { w: img.naturalWidth * base * z, h: img.naturalHeight * base * z } : { w: VIEW, h: VIEW })
  const clamp = (p: { x: number; y: number }, ww = w, hh = h) => ({ x: Math.max(-(ww - VIEW) / 2, Math.min((ww - VIEW) / 2, p.x)), y: Math.max(-(hh - VIEW) / 2, Math.min((hh - VIEW) / 2, p.y)) })
  const zoomTo = (z: number) => {
    const next = Math.max(1, Math.min(MAX_ZOOM, z))
    if (!img) return setZoom(next)
    const k = next / zoom // keep the point under the centre of the window where it is
    setZoom(next)
    setPos((p) => clamp({ x: p.x * k, y: p.y * k }, img.naturalWidth * base * next, img.naturalHeight * base * next))
  }

  // a point of the window (from its centre, px) of a pointer event
  const local = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer that is already gone */ }
    pointers.current.set(e.pointerId, local(e))
    const [p1, p2] = [...pointers.current.values()]
    if (p1 && p2) {
      drag.current = null
      pinch.current = { dist: Math.max(1, Math.hypot(p1.x - p2.x, p1.y - p2.y)), zoom, mx: (p1.x + p2.x) / 2, my: (p1.y + p2.y) / 2, px: pos.x, py: pos.y }
      return
    }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, local(e))
    const p = pinch.current
    if (p) {
      const [p1, p2] = [...pointers.current.values()]
      if (!p1 || !p2 || !img) return
      const next = Math.max(1, Math.min(MAX_ZOOM, (p.zoom * Math.hypot(p1.x - p2.x, p1.y - p2.y)) / p.dist))
      const k = next / p.zoom
      // the point of the picture that was between the fingers stays between them (and follows them when they move together)
      const size = sizeAt(next)
      setZoom(next)
      setPos(clamp({ x: (p1.x + p2.x) / 2 - (p.mx - p.px) * k, y: (p1.y + p2.y) / 2 - (p.my - p.py) * k }, size.w, size.h))
      return
    }
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }))
  }
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    pinch.current = null
    drag.current = null
    // the finger left on the window after a pinch drags on from where it is
    const rest = [...pointers.current.keys()][0]
    if (rest !== undefined) {
      const r = e.currentTarget.getBoundingClientRect()
      const q = pointers.current.get(rest)!
      drag.current = { id: rest, x: q.x + r.left + r.width / 2, y: q.y + r.top + r.height / 2, px: pos.x, py: pos.y }
    }
  }

  const save = () => {
    if (!img) return
    const size = VIEW / scale // the window in px of the picture
    const sx = (w - VIEW) / 2 / scale - pos.x / scale
    const sy = (h - VIEW) / 2 / scale - pos.y / scale
    onSave(encodeSquare(img, sx, sy, size))
  }

  return (
    <div className="avatar-crop" data-testid="avatar-crop">
      {failed ? (
        <p className="avatar-crop-error" data-testid="avatar-crop-error">{tr('This picture cannot be opened. Try a PNG, JPEG or WebP picture.')}</p>
      ) : (
        <>
          <p className="avatar-crop-hint">{coarse ? tr('Drag the photo to place it in the circle; pinch with two fingers to zoom.') : tr('Drag the photo to place it in the circle and zoom in if needed.')}</p>
          <div
            className="avatar-crop-view"
            data-testid="avatar-crop-view"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onWheel={(e) => zoomTo(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
          >
            {img && <img src={img.src} alt="" draggable={false} style={{ width: w, height: h, left: VIEW / 2 + pos.x - w / 2, top: VIEW / 2 + pos.y - h / 2 }} />}
            <span className="avatar-crop-ring" aria-hidden="true" />
          </div>
          <div className="avatar-crop-zoom" hidden={coarse}>
            <button type="button" className={zoomBtn} aria-label={tr('Zoom out')} data-testid="avatar-crop-zoom-out" onClick={() => zoomTo(zoom / 1.25)} disabled={zoom <= 1}>−</button>
            <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} aria-label={tr('Zoom')} data-testid="avatar-crop-zoom" onChange={(e) => zoomTo(Number(e.target.value))} />
            <button type="button" className={zoomBtn} aria-label={tr('Zoom in')} data-testid="avatar-crop-zoom-in" onClick={() => zoomTo(zoom * 1.25)} disabled={zoom >= MAX_ZOOM}>+</button>
          </div>
        </>
      )}
      <div className="avatar-crop-actions">
        <button type="button" className={btn} data-testid="avatar-crop-cancel" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="button" className={primary} data-testid="avatar-crop-save" disabled={!img || saving} onClick={save}>{saving ? tr('Saving…') : tr('Save')}</button>
      </div>
    </div>
  )
}

/** True on a touch screen (the main pointer is a finger): the zoom is a pinch there and the slider is hidden. */
function useCoarsePointer() {
  const query = '(pointer: coarse)'
  const [coarse, setCoarse] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const on = () => setCoarse(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return coarse
}

/** A dialog of its own (a portal on <body>, a dimmed backdrop; Escape or a click beside it closes it, unless it is busy). */
function OwnDialog({ title, busy, onClose, testid, children }: { title: string; busy: boolean; onClose: () => void; testid: string; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose, busy])
  return createPortal(
    <div className="avc-backdrop" data-testid={testid} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="avc-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="avc-head">
          <h2 className="avc-title">{title}</h2>
          <button type="button" className="avc-close" aria-label={tr('Close')} onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** `AvatarCrop` in a dialog of its own (realplan). */
export function AvatarCropDialog(props: AvatarCropProps & { title?: string }) {
  return (
    <OwnDialog title={props.title ?? tr('Crop the photo')} busy={props.saving} onClose={props.onCancel} testid="avatar-crop-dialog">
      <AvatarCrop {...props} />
    </OwnDialog>
  )
}

/** The small × at the top right of the current photo (show it only when there is a photo; its parent is `position: relative`, e.g. `.avatar-remove-wrap`). */
export function AvatarRemoveButton({ onClick, testid = 'avatar-remove', className }: { onClick: () => void; testid?: string; className?: string }) {
  return (
    <button type="button" className={`avatar-remove-x${className ? ` ${className}` : ''}`} aria-label={tr('Remove the photo')} title={tr('Remove the photo')} data-testid={testid} onClick={onClick}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
    </button>
  )
}

export interface AvatarRemoveProps {
  removing: boolean
  onCancel: () => void
  onConfirm: () => void
  classes?: { button?: string; danger?: string }
}

/** The question before the photo is removed (for an app that has its own dialog: teamfind): the text, Cancel and Remove. */
export function AvatarRemoveConfirm({ removing, onCancel, onConfirm, classes = {} }: AvatarRemoveProps) {
  return (
    <div className="avatar-remove-confirm" data-testid="avatar-remove-confirm">
      <p className="avatar-crop-hint">{tr('The photo is removed from your profile; your initials are shown instead.')}</p>
      <div className="avatar-crop-actions">
        <button type="button" className={classes.button ?? 'avc-btn'} data-testid="avatar-remove-cancel" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="button" className={classes.danger ?? 'avc-btn avc-btn--danger'} data-testid="avatar-remove-ok" disabled={removing} onClick={onConfirm}>{removing ? tr('Removing…') : tr('Remove')}</button>
      </div>
    </div>
  )
}

/** `AvatarRemoveConfirm` in a dialog of its own (realplan), titled "Remove photo?". */
export function AvatarRemoveDialog(props: AvatarRemoveProps) {
  return (
    <OwnDialog title={tr('Remove photo?')} busy={props.removing} onClose={props.onCancel} testid="avatar-remove-dialog">
      <AvatarRemoveConfirm {...props} />
    </OwnDialog>
  )
}
