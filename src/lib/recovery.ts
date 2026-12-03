import { randomInt } from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PASSWORD_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_';

function randomFrom(alphabet: string, length: number): string {
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result += alphabet[randomInt(0, alphabet.length)];
  }
  return result;
}

/** Código de recuperación legible, se muestra una sola vez. */
export function generateRecoveryCode(): string {
  return `${randomFrom(CODE_ALPHABET, 5)}-${randomFrom(CODE_ALPHABET, 5)}`;
}

export function normalizeRecoveryCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

/** Contraseña temporal usada cuando el jefe aprueba una solicitud. */
export function generateTemporaryPassword(): string {
  return `${randomFrom(PASSWORD_ALPHABET, 12)}`;
}
