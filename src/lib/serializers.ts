import type {
  Appointment,
  DoctorStatus,
  Notification,
  Patient,
  User,
} from '@prisma/client';
import {
  effectivePermissions,
  type Permission,
} from './constants.js';

export interface UserDto {
  id: string;
  ci: string;
  name: string;
  lastName: string;
  email: string;
  role: string;
  specialty?: string;
  area?: string;
  phone?: string;
  active: boolean;
  permissions: Permission[];
  patientLimit?: number;
  workDays: string[];
  mustChangePassword: boolean;
  recoveryCode?: string;
  createdAt: string;
}

export function toUserDto(
  user: User,
  options: { includeCredentials?: boolean; recoveryCode?: string } = {},
): UserDto {
  const {
    passwordHash: _passwordHash,
    recoveryCodeHash: _recoveryCodeHash,
    sessionVersion: _sessionVersion,
    ...rest
  } = user;
  return {
    ...rest,
    specialty: rest.specialty ?? undefined,
    area: rest.area ?? undefined,
    phone: rest.phone ?? undefined,
    permissions: effectivePermissions(user.role, user.permissions),
    patientLimit: rest.patientLimit ?? undefined,
    workDays: rest.workDays ?? [],
    ...(options.includeCredentials && options.recoveryCode
      ? { recoveryCode: options.recoveryCode }
      : {}),
    createdAt: rest.createdAt.toISOString(),
  };
}

type PatientWithRegistrar = Patient & {
  registeredByUser?: { name: string; lastName: string } | null;
};

export function toPatientDto(patient: PatientWithRegistrar) {
  const { registeredByUser, ...rest } = patient;
  return {
    ...rest,
    birthDate: patient.birthDate
      ? patient.birthDate.toISOString().slice(0, 10)
      : null,
    ciType: patient.ciType ?? (patient.ci ? undefined : 'SC'),
    guardianName: patient.guardianName ?? undefined,
    guardianCi: patient.guardianCi ?? undefined,
    phone: patient.phone ?? undefined,
    registeredById: patient.registeredBy ?? undefined,
    registeredByName: registeredByUser
      ? `${registeredByUser.name} ${registeredByUser.lastName}`.trim()
      : undefined,
    createdAt: patient.createdAt.toISOString(),
  };
}

type AppointmentWithRelations = Appointment & {
  patient?: {
    name: string;
    lastName: string;
    ci: string | null;
    ciType: string | null;
  } | null;
  doctor?: { name: string; lastName: string; specialty: string | null } | null;
  createdByUser?: { name: string; lastName: string } | null;
};

export function toAppointmentDto(appointment: AppointmentWithRelations) {
  const { patient, doctor, createdByUser, ...rest } = appointment;
  return {
    ...rest,
    date: appointment.date.toISOString().slice(0, 10),
    recurrenceEnd: appointment.recurrenceEnd
      ? appointment.recurrenceEnd.toISOString().slice(0, 10)
      : undefined,
    seriesId: appointment.seriesId ?? undefined,
    note: appointment.note ?? undefined,
    patientName: patient?.name,
    patientLastName: patient?.lastName,
    patientCi: patient?.ci ?? undefined,
    patientCiType: patient?.ciType ?? (patient?.ci ? undefined : 'SC'),
    doctorName: doctor?.name,
    doctorLastName: doctor?.lastName,
    doctorSpecialty: doctor?.specialty ?? undefined,
    createdByName: createdByUser
      ? `${createdByUser.name} ${createdByUser.lastName}`.trim()
      : undefined,
    createdAt: appointment.createdAt.toISOString(),
    updatedAt: appointment.updatedAt.toISOString(),
  };
}

export function toNotificationDto(notification: Notification) {
  return {
    ...notification,
    appointmentId: notification.appointmentId ?? undefined,
    createdAt: notification.createdAt.toISOString(),
  };
}

export function toDoctorStatusDto(status: DoctorStatus) {
  return {
    ...status,
    updatedAt: status.updatedAt.toISOString(),
  };
}
