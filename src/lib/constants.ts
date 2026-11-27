export const ROLES = ['admin', 'doctor', 'recepcion'] as const;
export type Role = (typeof ROLES)[number];

export const CREATABLE_ROLES = ['admin', 'doctor', 'recepcion'] as const;
export type CreatableRole = (typeof CREATABLE_ROLES)[number];

export const APPOINTMENT_STATUSES = [
  'pendiente',
  'confirmada',
  'en_sala',
  'atendida',
  'cancelada',
  'no_asistio',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'asistencia',
  'cambio_orden',
  'general',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CI_TYPES = ['V', 'E', 'J', 'P', 'NP'] as const;
export type CiType = (typeof CI_TYPES)[number];

export const RECURRENCES = [
  'none',
  'daily',
  'weekly',
  'biweekly',
  'monthly',
] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const PERMISSIONS = [
  'patients.create',
  'patients.viewAll',
  'patients.delete',
  'appointments.create',
  'appointments.manage',
  'appointments.delete',
  'users.manage',
  'settings.manage',
  'reception.checkin',
  'doctors.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  'patients.create': 'Registrar pacientes',
  'patients.viewAll': 'Ver todos los pacientes',
  'patients.delete': 'Eliminar pacientes',
  'appointments.create': 'Registrar citas',
  'appointments.manage': 'Gestionar la cola de citas',
  'appointments.delete': 'Eliminar citas',
  'users.manage': 'Administrar cuentas',
  'settings.manage': 'Cambiar configuración',
  'reception.checkin': 'Confirmar llegada de pacientes',
  'doctors.manage': 'Cambiar disponibilidad médica',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: [...PERMISSIONS],
  doctor: ['patients.viewAll', 'appointments.manage', 'doctors.manage'],
  recepcion: ['patients.create', 'appointments.manage', 'reception.checkin'],
};

export function isPermission(value: unknown): value is Permission {
  return (
    typeof value === 'string' &&
    (PERMISSIONS as readonly string[]).includes(value)
  );
}

/**
 * Devuelve los permisos efectivos de una cuenta. Los administradores siempre
 * cuentan con todos los permisos y el resto usa los permisos guardados.
 */
export function effectivePermissions(
  role: string,
  permissions: string[] | null | undefined,
): Permission[] {
  if (role === 'admin') return [...PERMISSIONS];
  return (permissions ?? []).filter(isPermission);
}

export function accountHasPermission(
  account: { role: string; permissions?: string[] | null },
  permission: Permission,
): boolean {
  return effectivePermissions(account.role, account.permissions).includes(
    permission,
  );
}

export const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'pendiente',
  'confirmada',
  'en_sala',
];

/**
 * Transiciones permitidas para mantener la coherencia de la agenda.
 */
export const STATUS_TRANSITIONS: Record<
  AppointmentStatus,
  AppointmentStatus[]
> = {
  pendiente: ['confirmada', 'cancelada', 'no_asistio'],
  confirmada: ['en_sala', 'cancelada', 'no_asistio'],
  en_sala: ['atendida', 'cancelada', 'no_asistio'],
  atendida: [],
  cancelada: [],
  no_asistio: [],
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administración',
  doctor: 'Doctor',
  recepcion: 'Recepción',
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function isAppointmentStatus(
  value: unknown,
): value is AppointmentStatus {
  return (
    typeof value === 'string' &&
    (APPOINTMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isNotificationType(
  value: unknown,
): value is NotificationType {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_TYPES as readonly string[]).includes(value)
  );
}

export function isCiType(value: unknown): value is CiType {
  return typeof value === 'string' && (CI_TYPES as readonly string[]).includes(value);
}

export function isRecurrence(value: unknown): value is Recurrence {
  return (
    typeof value === 'string' &&
    (RECURRENCES as readonly string[]).includes(value)
  );
}
