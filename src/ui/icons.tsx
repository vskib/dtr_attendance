import {
  Camera as LCamera, Eye as LEye, EyeOff as LEyeOff, Check as LCheck, CircleCheck as LCircleCheck, Delete as LDelete, Landmark as LLandmark,
  LockKeyhole as LLockKeyhole, Plus as LPlus, Printer as LPrinter, QrCode as LQrCode, TriangleAlert as LTriangleAlert,
  type LucideIcon,
} from 'lucide-react'

/** Lucide icons at the sizes the screens use. They are decoration, so screen readers skip them. */
const sized = (Icon: LucideIcon, fallback: number) =>
  function SizedIcon({ size = fallback }: { size?: number }) {
    return <Icon size={size} aria-hidden="true" />
  }

export const Landmark = sized(LLandmark, 34)
export const TriangleAlert = sized(LTriangleAlert, 24)
export const Plus = sized(LPlus, 23)
export const LockKeyhole = sized(LLockKeyhole, 18)
export const Printer = sized(LPrinter, 22)
export const CircleCheck = sized(LCircleCheck, 24)
export const Check = sized(LCheck, 24)
export const Eye = sized(LEye, 22)
export const EyeOff = sized(LEyeOff, 22)
export const Camera = sized(LCamera, 26)
export const Delete = sized(LDelete, 22)
export const QrCode = sized(LQrCode, 24)
