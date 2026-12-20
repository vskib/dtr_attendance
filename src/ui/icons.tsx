import {
  Camera as LCamera, Eye as LEye, EyeOff as LEyeOff, Check as LCheck, CircleCheck as LCircleCheck, Delete as LDelete, 
  LockKeyhole as LLockKeyhole, Plus as LPlus, Printer as LPrinter, QrCode as LQrCode, TriangleAlert as LTriangleAlert,
  Users as LUsers, CalendarCheck as LCalendarCheck, CalendarDays as LCalendarDays, FileText as LFileText, FileDown as LFileDown, ClipboardCheck as LClipboardCheck, UserCog as LUserCog, DatabaseBackup as LDatabaseBackup, LogIn as LLogIn, LogOut as LLogOut, ArrowLeft as LArrowLeft, IdCard as LIdCard, KeyRound as LKeyRound, LockKeyholeOpen as LLockOpen, ShieldCheck as LShieldCheck, Download as LDownload, Upload as LUpload,
  ChevronDown as LChevronDown,
  RefreshCw as LRefreshCw,
  Ellipsis as LEllipsis,
  Pencil as LPencil, Trash2 as LTrash,
  type LucideIcon,
} from 'lucide-react'

/** Lucide icons at the sizes the screens use. They are decoration, so screen readers skip them. */
const sized = (Icon: LucideIcon, fallback: number) =>
  function SizedIcon({ size = fallback }: { size?: number }) {
    return <Icon size={size} aria-hidden="true" />
  }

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
export const Users = sized(LUsers, 20)
export const CalendarCheck = sized(LCalendarCheck, 20)
export const CalendarDays = sized(LCalendarDays, 20)
export const FileText = sized(LFileText, 20)
export const FileDown = sized(LFileDown, 20)
export const ClipboardCheck = sized(LClipboardCheck, 20)
export const UserCog = sized(LUserCog, 20)
export const DatabaseBackup = sized(LDatabaseBackup, 20)
export const LogIn = sized(LLogIn, 20)
export const LogOut = sized(LLogOut, 20)
export const ArrowLeft = sized(LArrowLeft, 20)
export const IdCard = sized(LIdCard, 20)
export const KeyRound = sized(LKeyRound, 20)
export const LockOpen = sized(LLockOpen, 20)
export const ShieldCheck = sized(LShieldCheck, 20)
export const Download = sized(LDownload, 20)
export const Upload = sized(LUpload, 20)
export const ChevronDown = sized(LChevronDown, 16)
export const RefreshCw = sized(LRefreshCw, 22)
export const Ellipsis = sized(LEllipsis, 20)

/** The barangay seal, on white so it reads on the dark green. */
export function Logo({ size = 34 }: { size?: number }) {
  return <img src="/logo.png" width={size} height={size} alt="" style={{ objectFit: 'contain', borderRadius: '50%', background: '#fff' }} />
}
export const Pencil = sized(LPencil, 18)
export const Trash = sized(LTrash, 18)
