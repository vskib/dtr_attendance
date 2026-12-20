import { useEffect, useRef, useState } from 'react'
import QrScanner from 'qr-scanner'
import { Camera, QrCode } from './icons'
import { CAMERA_READY, CAMERA_STARTING, Say } from './words'

const MAX_READ_ERRORS = 20 // in a row: the reader itself is broken, not one bad picture

/** The scanned part of the picture: a centered square that covers the corner guides in every layout. */
function scanRegion(video: HTMLVideoElement): QrScanner.ScanRegion {
  const side = Math.round(Math.min(video.videoWidth, video.videoHeight) * 0.9)
  const scaled = Math.min(side, 600)
  return {
    x: Math.round((video.videoWidth - side) / 2),
    y: Math.round((video.videoHeight - side) / 2),
    width: side,
    height: side,
    downScaledWidth: scaled,
    downScaledHeight: scaled,
  }
}

function facesAway(track: MediaStreamTrack): boolean {
  return track.getSettings().facingMode === 'environment' || /rear|back|environment/i.test(track.label)
}

/**
 * Shows the live camera and reports each QR code it reads. The camera is on only while `active`.
 * `onFail` is called once when the camera cannot start, or stops on its own. Keep both callbacks stable.
 */
export function CameraScanner({ active, onToken, onFail }: { active: boolean; onToken: (text: string) => void; onFail: () => void }) {
  const holder = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!active || !holder.current) return
    // A new element for each run: qr-scanner clears the old one's stream a moment after it stops.
    const video = document.createElement('video')
    holder.current.append(video)
    let current = true
    let readErrors = 0
    let track: MediaStreamTrack | undefined

    // qr-scanner leaves the camera on when the video fails to play, and otherwise turns it off only after a moment.
    const releaseCamera = () => {
      const stream = video.srcObject as MediaStream | null
      stream?.getTracks().forEach((t) => t.stop())
      video.srcObject = null
    }
    const fail = () => {
      releaseCamera()
      if (current) onFail()
    }
    const scanner = new QrScanner(video, (result) => current && onToken(result.data), {
      preferredCamera: 'user', // falls back to any other camera
      calculateScanRegion: scanRegion,
      returnDetailedScanResult: true,
      onDecodeError: (error) => {
        readErrors = error === QrScanner.NO_QR_CODE_FOUND ? 0 : readErrors + 1
        if (readErrors === MAX_READ_ERRORS) fail()
      },
    })
    video.addEventListener('error', fail)
    scanner.start().then(() => {
      if (!current) return
      track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') return fail()
      track.addEventListener('ended', fail)
      video.style.transform = facesAway(track) ? '' : 'scaleX(-1)' // like a mirror, for the person in front of it
      setPlaying(true)
    }, fail)

    return () => {
      current = false
      setPlaying(false)
      track?.removeEventListener('ended', fail)
      scanner.destroy() // also stops a camera that is still opening
      releaseCamera()
      video.remove()
    }
  }, [active, onToken, onFail])

  return (
    <div className="viewer">
      <div ref={holder} className={playing ? 'live playing' : 'live'} />
      {!playing && (
        <div className="viewer-idle">
          <QrCode />
        </div>
      )}
      <div className="frame" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <b />
      </div>
      <p className="camera">
        <Camera />
        <span><Say w={playing ? CAMERA_READY : CAMERA_STARTING} /></span>
      </p>
    </div>
  )
}
