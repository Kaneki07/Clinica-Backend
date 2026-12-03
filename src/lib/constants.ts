export const ROLES = ['jefe', 'admin', 'doctor', 'recepcion'] as const;
export type Role = (typeof ROLES)[number];

export const CREATABLE_ROLES = ['jefe', 'admin', 'doctor', 'recepcion'] as const;
export type CreatableRole = (typeof CREATABLE_ROLES)[number];

export const APPOINTMENT_STATUSES = [
  'pendiente',
  'asistio',
  'no_asistio',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'asistencia',
  'cambio_orden',
  'general',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CI_TYPES = ['V', 'E', 'M', 'N', 'SC'] as const;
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
  'appointments.saturday',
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
  'appointments.saturday': 'Agendar citas los sábados',
  'users.manage': 'Administrar cuentas',
  'settings.manage': 'Cambiar configuración',
  'reception.checkin': 'Confirmar llegada de pacientes',
  'doctors.manage': 'Cambiar disponibilidad médica',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  jefe: [...PERMISSIONS],
  admin: [
    'patients.create',
    'patients.viewAll',
    'patients.delete',
    'appointments.create',
    'appointments.manage',
    'appointments.delete',
    'users.manage',
    'reception.checkin',
    'doctors.manage',
  ],
  doctor: ['patients.viewAll', 'appointments.manage', 'doctors.manage'],
  recepcion: ['patients.create', 'reception.checkin'],
};

export function isPermission(value: unknown): value is Permission {
  return (
    typeof value === 'string' &&
    (PERMISSIONS as readonly string[]).includes(value)
  );
}

/**
 * Devuelve los permisos efectivos de una cuenta. El jefe del departamento
 * siempre cuenta con todos los permisos; las cuentas de departamento (admin)
 * y el resto usan los permisos guardados.
 */
export function effectivePermissions(
  role: string,
  permissions: string[] | null | undefined,
): Permission[] {
  if (role === 'jefe') return [...PERMISSIONS];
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
  'asistio',
];

/**
 * Transiciones permitidas para mantener la coherencia de la agenda.
 */
export const STATUS_TRANSITIONS: Record<
  AppointmentStatus,
  AppointmentStatus[]
> = {
  pendiente: ['asistio', 'no_asistio'],
  asistio: ['no_asistio'],
  no_asistio: [],
};

export const ROLE_LABELS: Record<Role, string> = {
  jefe: 'Jefe del departamento',
  admin: 'Departamento',
  doctor: 'Doctor',
  recepcion: 'Recepción',
};

export const WORK_DAYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;
export type WorkDay = (typeof WORK_DAYS)[number];

export function isWorkDay(value: unknown): value is WorkDay {
  return (
    typeof value === 'string' && (WORK_DAYS as readonly string[]).includes(value)
  );
}

/** Convierte el día de la semana de una fecha (UTC) a la clave usada en workDays. */
export function weekdayKey(date: Date): WorkDay {
  return WORK_DAYS[(date.getUTCDay() + 6) % 7];
}

export function isPrivilegedRole(role: string): boolean {
  return role === 'jefe';
}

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
