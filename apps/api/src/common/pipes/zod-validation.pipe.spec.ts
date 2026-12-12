import { createCardSchema } from '@taskflow/shared';
import { AppError } from '../errors/app-error';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(createCardSchema);

  it('returns the parsed (trimmed) value', () => {
    expect(pipe.transform({ title: '  Login page ' })).toEqual({ title: 'Login page' });
  });

  it('throws a VALIDATION_ERROR AppError with details', () => {
    expect(() => pipe.transform({ title: '' })).toThrow(AppError);
    try {
      pipe.transform({ title: '' });
    } catch (error) {
      expect((error as AppError).details?.[0]?.path).toBe('title');
    }
  });
});
