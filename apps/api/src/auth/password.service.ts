import { randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

/** Spec 10.1 S1. Changing these only affects new hashes: verify() reads the stored parameters. */
export const SCRYPT_PARAMS = { N: 16_384, r: 8, p: 1 } as const;
export const SCRYPT_KEYLEN = 64;
export const SCRYPT_SALT_BYTES = 16;

/** Upper bounds accepted when parsing a stored hash, so a corrupt row cannot exhaust memory. */
const MAX_N = 1 << 20;
const MAX_R = 32;
const MAX_P = 16;

interface ParsedHash {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function deriveKey(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (error, key) => {
      if (error) {
        reject(error);
      } else {
        resolve(key);
      }
    });
  });
}

/** 128 * N * r bytes are needed; give scrypt some headroom above that. */
function scryptOptions(N: number, r: number, p: number): ScryptOptions {
  return { N, r, p, maxmem: 256 * N * r };
}

function isPowerOfTwo(value: number): boolean {
  return value > 1 && (value & (value - 1)) === 0;
}

function parseHash(stored: string): ParsedHash | null {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return null;
  }
  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    !isPowerOfTwo(N) ||
    N > MAX_N ||
    r < 1 ||
    r > MAX_R ||
    p < 1 ||
    p > MAX_P
  ) {
    return null;
  }
  const salt = Buffer.from(saltRaw, 'base64');
  const hash = Buffer.from(hashRaw, 'base64');
  if (salt.length === 0 || hash.length === 0) {
    return null;
  }
  return { N, r, p, salt, hash };
}

/**
 * scrypt password hashing (Node built-in, spec 10.1 S1).
 * Format: `scrypt$<N>$<r>$<p>$<saltB64>$<hashB64>`.
 */
@Injectable()
export class PasswordService {
  /** Used for the dummy computation when there is no hash to compare with. */
  private readonly dummySalt = randomBytes(SCRYPT_SALT_BYTES);

  async hash(password: string): Promise<string> {
    const { N, r, p } = SCRYPT_PARAMS;
    const salt = randomBytes(SCRYPT_SALT_BYTES);
    const key = await deriveKey(password, salt, SCRYPT_KEYLEN, scryptOptions(N, r, p));
    return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
  }

  /**
   * Constant-shape check: when `stored` is null (unknown e-mail or Google-only account) or
   * unreadable, one scrypt computation still runs so response time does not reveal it.
   */
  async verify(password: string, stored: string | null): Promise<boolean> {
    const parsed = stored === null ? null : parseHash(stored);
    if (!parsed) {
      await this.dummyVerify(password);
      return false;
    }
    const key = await deriveKey(
      password,
      parsed.salt,
      parsed.hash.length,
      scryptOptions(parsed.N, parsed.r, parsed.p),
    );
    return key.length === parsed.hash.length && timingSafeEqual(key, parsed.hash);
  }

  private async dummyVerify(password: string): Promise<void> {
    const { N, r, p } = SCRYPT_PARAMS;
    const key = await deriveKey(password, this.dummySalt, SCRYPT_KEYLEN, scryptOptions(N, r, p));
    // Same comparison work as a real check; the result is ignored on purpose.
    timingSafeEqual(key, Buffer.alloc(SCRYPT_KEYLEN));
  }
}
