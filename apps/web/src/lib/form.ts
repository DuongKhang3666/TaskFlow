import { ErrorCode } from '@taskflow/shared';
import {
  type FieldError,
  type FieldErrors,
  type FieldValues,
  get,
  type Path,
  type Resolver,
  set,
  type UseFormSetError,
} from 'react-hook-form';
import type { z } from 'zod';
import {
  apiErrorMessage,
  encodeMessage,
  issueMessage,
  type TranslatableMessage,
} from '../i18n/error-messages';
import type { ToastApi } from '../components/ui/Toaster';
import { isApiError } from './api-error';

/**
 * react-hook-form + zod glue (spec 6.4, 10.5). The schemas come from `@taskflow/shared`, so the
 * client rejects exactly what the API would. Errors are stored as translation keys (not text), which
 * lets already-visible errors switch language together with the rest of the UI.
 */
export function zodFormResolver<TSchema extends z.ZodType>(
  schema: TSchema,
): Resolver<z.input<TSchema> & FieldValues, unknown, z.output<TSchema>> {
  return async (values) => {
    const result = await schema.safeParseAsync(values);
    if (result.success) {
      return { values: result.data, errors: {} };
    }
    const errors: FieldErrors<z.input<TSchema> & FieldValues> = {};
    for (const issue of result.error.issues) {
      const name = issue.path.length > 0 ? issue.path.join('.') : 'root';
      if (get(errors, name)) {
        continue; // keep the first issue per field
      }
      const fieldError: FieldError = {
        type: issue.code,
        message: encodeMessage(issueMessage(issue, get(values, name))),
      };
      set(errors, name, fieldError);
    }
    return { values: {}, errors };
  };
}

export interface ApplyApiErrorOptions<T extends FieldValues> {
  /** All form field names, used to attach `VALIDATION_ERROR` details to the right input. */
  fields: readonly Path<T>[];
  /** Codes that belong to one input, e.g. `EMAIL_TAKEN -> 'email'`. */
  fieldByCode?: Partial<Record<ErrorCode, Path<T>>>;
}

/**
 * Puts an API failure on the right field and returns the message for the form-level alert, or
 * `null` when the error was fully attached to inputs.
 */
export function applyApiError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  { fields, fieldByCode }: ApplyApiErrorOptions<T>,
): TranslatableMessage | null {
  if (!isApiError(error)) {
    return apiErrorMessage(error);
  }
  const target = fieldByCode?.[error.code];
  if (target) {
    setError(target, {
      type: 'server',
      message: encodeMessage(apiErrorMessage(error)),
    });
    return null;
  }
  if (error.code === ErrorCode.VALIDATION_ERROR && error.details) {
    let unmatched = false;
    for (const detail of error.details) {
      const field = fields.find((name) => name === detail.path);
      if (field) {
        setError(field, { type: 'server', message: encodeMessage({ key: 'validation.invalid' }) });
      } else {
        unmatched = true;
      }
    }
    return unmatched ? apiErrorMessage(error) : null;
  }
  return apiErrorMessage(error);
}

/**
 * `applyApiError` for dialogs: field-level problems go on the inputs, everything else becomes an
 * error toast (e.g. `FORBIDDEN`, `CANNOT_MODIFY_OWNER`).
 */
export function applyApiErrorOrToast<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  options: ApplyApiErrorOptions<T>,
  toast: ToastApi,
): void {
  if (applyApiError(error, setError, options) !== null) {
    toast.apiError(error);
  }
}
