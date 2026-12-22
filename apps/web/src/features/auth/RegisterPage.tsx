import { LIMITS, type RegisterInput, registerSchema } from '@taskflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { MessageAlert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Input, PasswordInput } from '../../components/ui/Input';
import type { TranslatableMessage } from '../../i18n/error-messages';
import { useI18n } from '../../i18n/I18nProvider';
import { applyApiError, zodFormResolver } from '../../lib/form';
import { safeNextPath } from '../../lib/navigation';
import { AlternativeSignIn } from './AlternativeSignIn';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';

const FIELDS = ['name', 'email', 'password'] as const;

/** `/register` (guest only). Sends the guest's current locale so the account starts in it. */
export function RegisterPage() {
  const { t, locale } = useI18n();
  const { register: registerAccount } = useAuth();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const [formError, setFormError] = useState<TranslatableMessage | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof registerSchema>, unknown, RegisterInput>({
    resolver: zodFormResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await registerAccount({ ...values, locale });
    } catch (error) {
      setFormError(
        applyApiError(error, setError, {
          fields: FIELDS,
          fieldByCode: { EMAIL_TAKEN: 'email' },
        }),
      );
    }
  });

  return (
    <AuthLayout
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      footer={
        <>
          {t('auth.register.hasAccount')}{' '}
          <Link
            to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
            className="font-semibold text-brand-ink underline underline-offset-2 hover:no-underline"
          >
            {t('auth.register.loginLink')}
          </Link>
        </>
      }
    >
      <MessageAlert message={formError} />
      <form
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-[18px]"
      >
        <Input
          size="lg"
          label={t('auth.fields.name')}
          autoComplete="name"
          maxLength={LIMITS.userName}
          error={errors.name}
          {...register('name')}
        />
        <Input
          size="lg"
          label={t('auth.fields.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          maxLength={LIMITS.email}
          error={errors.email}
          {...register('email')}
        />
        <PasswordInput
          size="lg"
          label={t('auth.fields.password')}
          hint={t('auth.fields.passwordHint')}
          autoComplete="new-password"
          maxLength={LIMITS.passwordMax}
          error={errors.password}
          {...register('password')}
        />
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          {t('auth.register.submit')}
        </Button>
      </form>
      <AlternativeSignIn next={next} onError={setFormError} />
    </AuthLayout>
  );
}
