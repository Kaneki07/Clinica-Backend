import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type {
  AppointmentStatus,
  Recurrence,
} from '../lib/constants.js';
import {
  accountHasPermission,
  isAppointmentStatus,
  isRecurrence,
  isPrivilegedRole,
  STATUS_TRANSITIONS,
  weekdayKey,
} from '../lib/constants.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from '../lib/http-errors.js';
import { prisma } from '../lib/prisma.js';
import { toAppointmentDto } from '../lib/serializers.js';
import { getClinicSettings } from '../lib/settings.js';
import {
  isTime,
  parseDateOnly,
  recurrenceDates,
  todayDateOnly,
} from '../lib/validation.js';

interface ListQuery {
  date?: string;
  doctorId?: string;
  status?: string;
}

interface CreateAppointmentBody {
  patientId: string;
  doctorId: string;
  date: string;
  time: string;
  note?: string;
  specialty?: string;
  recurrence?: Recurrence;
  recurrenceCount?: number;
  recurrenceEnd?: string;
}

interface UpdateAppointmentBody {
  status?: AppointmentStatus;
  date?: string;
  time?: string;
  doctorId?: string;
  note?: string;
  specialty?: string;
  applyToSeries?: boolean;
}

interface DeleteQuery {
  scope?: 'single' | 'series';
}

const appointmentInclude = {
  patient: { select: { name: true, lastName: true, ci: true, ciType: true } },
  doctor: { select: { name: true, lastName: true, specialty: true } },
  createdByUser: { select: { name: true, lastName: true } },
} as const;

const listSchema = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      doctorId: { type: 'string' },
      status: {
        type: 'string',
        enum: ['pendiente', 'asistio', 'no_asistio'],
      },
    },
  },
} as const;

const createSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['patientId', 'doctorId', 'date', 'time'],
    properties: {
      patientId: { type: 'string' },
      doctorId: { type: 'string' },
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
      note: { type: 'string', maxLength: 500 },
      specialty: { type: 'string', maxLength: 80 },
      recurrence: {
        type: 'string',
        enum: ['none', 'daily', 'weekly', 'biweekly', 'monthly'],
      },
      recurrenceCount: { type: 'integer', minimum: 1, maximum: 52 },
      recurrenceEnd: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    },
  },
} as const;

const updateSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      status: {
        type: 'string',
        enum: ['pendiente', 'asistio', 'no_asistio'],
      },
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
      doctorId: { type: 'string' },
      note: { type: 'string', maxLength: 500 },
      specialty: { type: 'string', maxLength: 80 },
      applyToSeries: { type: 'boolean' },
    },
  },
} as const;

const orderSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['direction'],
    properties: {
      direction: { type: 'string', enum: ['up', 'down'] },
    },
  },
} as const;

async function assertDailyCapacity(date: Date, ignoreIds: string[] = []) {
  const settings = await getClinicSettings();
  const count = await prisma.appointment.count({
    where: {
      date,
      status: { notIn: ['no_asistio'] },
      ...(ignoreIds.length > 0 ? { id: { notIn: ignoreIds } } : {}),
    },
  });

  if (count >= settings.dailyPatientLimit) {
    throw conflict(
      `Se alcanzó el límite de ${settings.dailyPatientLimit} pacientes para ese día.`,
    );
  }
}

function assertSaturdayAuthorization(
  account: { role: string; permissions: string[] },
  date: Date,
) {
  if (weekdayKey(date) !== 'sat') return;
  if (accountHasPermission(account, 'appointments.saturday')) return;

  throw forbidden(
    'Los sábados solo se agendan con autorización del jefe del departamento.',
  );
}

function assertDoctorWorkDay(
  doctor: { name: string; lastName: string; workDays: string[] },
  date: Date,
) {
  if (doctor.workDays.length === 0) return;

  const day = weekdayKey(date);
  if (!doctor.workDays.includes(day)) {
    throw badRequest(
      `El doctor ${doctor.name} ${doctor.lastName} no atiende el día ${day}. Selecciona una fecha dentro de sus días de trabajo.`,
    );
  }
}

async function assertDoctorSlot(
  doctorId: string,
  date: Date,
  time: string,
  ignoreIds: string[] = [],
) {
  const duplicate = await prisma.appointment.findFirst({
    where: {
      doctorId,
      date,
      time,
      status: { notIn: ['no_asistio'] },
      ...(ignoreIds.length > 0 ? { id: { notIn: ignoreIds } } : {}),
    },
  });

  if (duplicate) {
    throw conflict('El doctor ya tiene una cita activa en esa fecha y hora.');
  }
}

export async function appointmentsRoutes(app: FastifyInstance) {
  app.get<{ Querystring: ListQuery }>(
    '/appointments',
    {
      preHandler: [app.authenticate],
      schema: listSchema,
    },
    async (request) => {
      const { status } = request.query;
      const user = request.currentUser;
      const isReception = user.role === 'recepcion';
      const isDoctor = user.role === 'doctor';
      const date = isReception || isDoctor
        ? todayDateOnly()
        : request.query.date || undefined;
      const doctorId = isDoctor
        ? user.id
        : request.query.doctorId || undefined;

      const appointments = await prisma.appointment.findMany({
        where: {
          ...(date ? { date: parseDateOnly(date) } : {}),
          ...(doctorId ? { doctorId } : {}),
          ...(status && isAppointmentStatus(status) ? { status } : {}),
        },
        include: appointmentInclude,
        orderBy: [{ date: 'asc' }, { time: 'asc' }, { order: 'asc' }],
      });

      return appointments.map(toAppointmentDto);
    },
  );

  app.post<{ Body: CreateAppointmentBody }>(
    '/appointments',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('appointments.create'),
      ],
      schema: createSchema,
    },
    async (request, reply) => {
      const body = request.body;

      if (!isTime(body.time)) {
        throw badRequest('La hora debe tener el formato HH:mm.');
      }

      const date = parseDateOnly(body.date);
      const patient = await prisma.patient.findUnique({
        where: { id: body.patientId },
      });

      if (!patient) {
        throw notFound('El paciente indicado no existe.');
      }

      const doctor = await prisma.user.findUnique({
        where: { id: body.doctorId },
      });

      if (!doctor || doctor.role !== 'doctor') {
        throw notFound('El doctor indicado no existe.');
      }

      if (!doctor.active) {
        throw badRequest('El doctor seleccionado no está activo.');
      }

      const recurrence: Recurrence =
        body.recurrence && isRecurrence(body.recurrence)
          ? body.recurrence
          : 'none';
      const recurrenceEnd = body.recurrenceEnd
        ? parseDateOnly(body.recurrenceEnd)
        : null;

      if (recurrenceEnd && recurrenceEnd.getTime() < date.getTime()) {
        throw badRequest(
          'La fecha de fin de la periodicidad no puede ser anterior al inicio.',
        );
      }

      const dates = recurrenceDates(
        date,
        recurrence,
        body.recurrenceCount ?? (recurrenceEnd ? 52 : 1),
        recurrenceEnd,
      );

      const canOverrideWorkDays = isPrivilegedRole(request.currentUser.role);

      for (const currentDate of dates) {
        assertSaturdayAuthorization(request.currentUser, currentDate);
        if (!canOverrideWorkDays) {
          assertDoctorWorkDay(doctor, currentDate);
        }
        await assertDoctorSlot(doctor.id, currentDate, body.time);
        await assertDailyCapacity(currentDate);
      }

      const seriesId = dates.length > 1 ? randomUUID() : null;
      const specialty =
        body.specialty?.trim() || doctor.specialty || 'Medicina General';
      const created = [];

      for (const currentDate of dates) {
        const aggregate = await prisma.appointment.aggregate({
          where: { doctorId: doctor.id, date: currentDate },
          _max: { order: true },
        });

        const appointment = await prisma.appointment.create({
          data: {
            patientId: patient.id,
            doctorId: doctor.id,
            specialty,
            date: currentDate,
            time: body.time,
            note: body.note?.trim() || undefined,
            status: 'pendiente',
            order: (aggregate._max.order ?? 0) + 1,
            recurrence,
            recurrenceEnd,
            seriesId,
            createdBy: request.currentUser.id,
          },
          include: appointmentInclude,
        });

        created.push(appointment);
      }

      return reply.code(201).send({
        ...toAppointmentDto(created[0]),
        seriesCount: created.length,
      });
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateAppointmentBody }>(
    '/appointments/:id',
    {
      preHandler: [app.authenticate],
      schema: updateSchema,
    },
    async (request, reply) => {
      const appointment = await prisma.appointment.findUnique({
        where: { id: request.params.id },
      });

      if (!appointment) {
        throw notFound('La cita indicada no existe.');
      }

      const body = request.body;
      const role = request.currentUser.role;
      const hasScheduleChanges =
        body.date !== undefined ||
        body.time !== undefined ||
        body.doctorId !== undefined ||
        body.note !== undefined ||
        body.specialty !== undefined;

      if (body.status !== undefined) {
        if (!isAppointmentStatus(body.status)) {
          throw badRequest('El estado indicado no es válido.');
        }

        if (role === 'doctor' || role === 'recepcion') {
          throw forbidden(
            'Solo el departamento gestiona el estado de las citas.',
          );
        }

        if (!accountHasPermission(request.currentUser, 'appointments.manage')) {
          throw forbidden(
            'Tu cuenta no tiene permiso para gestionar las citas.',
          );
        }

        const nextStatus = body.status;
        const currentStatus = appointment.status as AppointmentStatus;

        if (!STATUS_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
          throw badRequest(
            `No se puede cambiar una cita de "${currentStatus}" a "${nextStatus}".`,
          );
        }
      }

      if (hasScheduleChanges && (role === 'doctor' || role === 'recepcion')) {
        throw forbidden(
          'Solo el departamento puede reprogramar citas.',
        );
      }

      if (
        hasScheduleChanges &&
        !accountHasPermission(request.currentUser, 'appointments.manage')
      ) {
        throw forbidden(
          'Tu cuenta no tiene permiso para ajustar una cita.',
        );
      }

      if (hasScheduleChanges) {
        if (body.time !== undefined && !isTime(body.time)) {
          throw badRequest('La hora debe tener el formato HH:mm.');
        }

        const nextDate =
          body.date !== undefined ? parseDateOnly(body.date) : appointment.date;
        const nextTime = body.time ?? appointment.time;
        const nextDoctorId = body.doctorId ?? appointment.doctorId;

        const nextDoctor = await prisma.user.findUnique({
          where: { id: nextDoctorId },
        });
        if (!nextDoctor || nextDoctor.role !== 'doctor' || !nextDoctor.active) {
          throw notFound('El doctor indicado no existe o está inactivo.');
        }

        const canOverrideWorkDays = isPrivilegedRole(role);

        if (body.applyToSeries && appointment.seriesId) {
          const series = await prisma.appointment.findMany({
            where: { seriesId: appointment.seriesId },
            orderBy: { date: 'asc' },
          });

          const dayDelta = Math.round(
            (nextDate.getTime() - appointment.date.getTime()) /
              (24 * 60 * 60 * 1000),
          );

          for (const item of series) {
            const shifted = new Date(item.date.getTime());
            shifted.setUTCDate(shifted.getUTCDate() + dayDelta);

            assertSaturdayAuthorization(request.currentUser, shifted);
            if (!canOverrideWorkDays) {
              assertDoctorWorkDay(nextDoctor, shifted);
            }
            await assertDoctorSlot(
              nextDoctorId,
              shifted,
              nextTime,
              series.map((entry) => entry.id),
            );
            await assertDailyCapacity(
              shifted,
              series.map((entry) => entry.id),
            );
          }

          await prisma.$transaction(
            series.map((item) => {
              const shifted = new Date(item.date.getTime());
              shifted.setUTCDate(shifted.getUTCDate() + dayDelta);
              return prisma.appointment.update({
                where: { id: item.id },
                data: {
                  date: shifted,
                  time: nextTime,
                  ...(body.doctorId !== undefined
                    ? { doctorId: nextDoctorId }
                    : {}),
                  ...(body.specialty !== undefined
                    ? { specialty: body.specialty.trim() }
                    : {}),
                },
              });
            }),
          );
        } else {
          assertSaturdayAuthorization(request.currentUser, nextDate);
          if (!canOverrideWorkDays) {
            assertDoctorWorkDay(nextDoctor, nextDate);
          }
          await assertDoctorSlot(
            nextDoctorId,
            nextDate,
            nextTime,
            [appointment.id],
          );
          await assertDailyCapacity(nextDate, [appointment.id]);

          await prisma.appointment.update({
            where: { id: appointment.id },
            data: {
              date: nextDate,
              time: nextTime,
              ...(body.doctorId !== undefined
                ? { doctorId: nextDoctorId }
                : {}),
              ...(body.note !== undefined
                ? { note: body.note.trim() || null }
                : {}),
              ...(body.specialty !== undefined
                ? { specialty: body.specialty.trim() }
                : {}),
            },
          });
        }
      }

      if (body.status !== undefined) {
        await prisma.appointment.update({
          where: { id: appointment.id },
          data: { status: body.status },
        });
      }

      return reply.code(204).send();
    },
  );

  app.patch<{ Params: { id: string }; Body: { direction: 'up' | 'down' } }>(
    '/appointments/:id/order',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('appointments.manage'),
      ],
      schema: orderSchema,
    },
    async (request, reply) => {
      const appointment = await prisma.appointment.findUnique({
        where: { id: request.params.id },
      });

      if (!appointment) {
        throw notFound('La cita indicada no existe.');
      }

      const queue = await prisma.appointment.findMany({
        where: {
          doctorId: appointment.doctorId,
          date: appointment.date,
        },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      });

      const index = queue.findIndex((item) => item.id === appointment.id);
      const neighborIndex =
        request.body.direction === 'up' ? index - 1 : index + 1;
      const neighbor = queue[neighborIndex];

      if (index === -1 || !neighbor) {
        return reply.code(204).send();
      }

      await prisma.$transaction([
        prisma.appointment.update({
          where: { id: appointment.id },
          data: { order: neighbor.order },
        }),
        prisma.appointment.update({
          where: { id: neighbor.id },
          data: { order: appointment.order },
        }),
      ]);

      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { id: string }; Querystring: DeleteQuery }>(
    '/appointments/:id',
    {
      preHandler: [
        app.authenticate,
        app.requirePermission('appointments.delete'),
      ],
    },
    async (request, reply) => {
      const appointment = await prisma.appointment.findUnique({
        where: { id: request.params.id },
      });

      if (!appointment) {
        throw notFound('La cita indicada no existe.');
      }

      if (request.query.scope === 'series' && appointment.seriesId) {
        await prisma.appointment.deleteMany({
          where: { seriesId: appointment.seriesId },
        });
      } else {
        await prisma.appointment.delete({ where: { id: appointment.id } });
      }

      return reply.code(204).send();
    },
  );
}
