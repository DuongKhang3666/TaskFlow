import { randomBytes, scryptSync } from 'node:crypto';
import { PasswordService, SCRYPT_KEYLEN } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('uses the format scrypt$N$r$p$saltB64$hashB64 with N=16384, r=8, p=1', async () => {
    const stored = await service.hash('secret123');
    const parts = stored.split('$');
    expect(parts).toHaveLength(6);
    expect(parts.slice(0, 4)).toEqual(['scrypt', '16384', '8', '1']);
    expect(Buffer.from(parts[4] ?? '', 'base64')).toHaveLength(16);
    expect(Buffer.from(parts[5] ?? '', 'base64')).toHaveLength(SCRYPT_KEYLEN);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await service.hash('secret123');
    await expect(service.verify('secret123', stored)).resolves.toBe(true);
    await expect(service.verify('secret124', stored)).resolves.toBe(false);
    await expect(service.verify('', stored)).resolves.toBe(false);
  });

  it('produces a different hash for the same password (random salt)', async () => {
    const [a, b] = await Promise.all([service.hash('secret123'), service.hash('secret123')]);
    expect(a).not.toBe(b);
    await expect(service.verify('secret123', a)).resolves.toBe(true);
    await expect(service.verify('secret123', b)).resolves.toBe(true);
  });

  it('reads the cost parameters from the stored hash', async () => {
    const salt = randomBytes(16);
    const key = scryptSync('secret123', salt, 32, { N: 1024, r: 8, p: 1 });
    const stored = `scrypt$1024$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
    await expect(service.verify('secret123', stored)).resolves.toBe(true);
    await expect(service.verify('other1234', stored)).resolves.toBe(false);
  });

  it('returns false without throwing for a null hash (unknown e-mail / Google-only account)', async () => {
    await expect(service.verify('secret123', null)).resolves.toBe(false);
  });

  it('spends scrypt time on a null hash like on a real check', async () => {
    const stored = await service.hash('secret123');
    const time = async (fn: () => Promise<unknown>) => {
      const start = process.hrtime.bigint();
      await fn();
      return Number(process.hrtime.bigint() - start) / 1e6;
    };
    const real = await time(() => service.verify('wrong1234', stored));
    const dummy = await time(() => service.verify('wrong1234', null));
    // Generous bound: the dummy path must not be an instant return.
    expect(dummy).toBeGreaterThan(real / 5);
  });

  it.each([
    ['empty string', ''],
    ['other algorithm', 'bcrypt$2b$10$abc'],
    ['wrong field count', 'scrypt$16384$8$1$c2FsdA=='],
    ['N not a power of two', 'scrypt$1000$8$1$c2FsdA==$aGFzaA=='],
    ['N too large', `scrypt$${1 << 22}$8$1$c2FsdA==$aGFzaA==`],
    ['r out of range', 'scrypt$16384$0$1$c2FsdA==$aGFzaA=='],
    ['empty salt', 'scrypt$16384$8$1$$aGFzaA=='],
  ])('rejects a malformed stored hash (%s)', async (_label, stored) => {
    await expect(service.verify('secret123', stored)).resolves.toBe(false);
  });
});
