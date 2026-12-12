import { type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { AppError } from '../errors/app-error';
import { zodIssuesToDetails } from '../filters/all-exceptions.filter';

/** Validates (and transforms) a body / query / params object with a shared zod schema. */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw AppError.validation(zodIssuesToDetails(result.error));
    }
    return result.data;
  }
}
