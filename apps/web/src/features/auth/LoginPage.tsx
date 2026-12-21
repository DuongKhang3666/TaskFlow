import { type LoginInput, LIMITS, loginSchema } from '@taskflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { MessageAlert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Input, PasswordInput } from '../../components/ui/Input';
import { oauthErrorMessage, type TranslatableMessage } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { applyApiError, zodFormResolver } from '../../lib/form';
import { safeNextPath } from '../../lib/navigation';
import { AlternativeSignIn } from './AlternativeSignIn';
import { useAuth } from './AuthProvider';
import { AuthLayout } from './AuthLayout';

const FIELDS = ['email', 'password'] as const;

/** `/login` (guest only): email + password, optional Google / demo buttons, `?error=` from OAuth. */
export function LoginPage() {
  const t = useT();
  const { login } = useAuth();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const oauthError = oauthErrorMessage(params.get('error'));
  const [formError, setFormError] = useState<TranslatableMessage | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof loginSchema>, unknown, LoginInput>({
    resolver: zodFormResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values);
      // GuestOnly now sees an authenticated user and redirects to `next` or /w.
    } catch (error) {
      setFormError(applyApiError(error, setError, { fields: FIELDS }));
    }
  });

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={
        <>
          {t('auth.login.noAccount')}{' '}
          <Link
            to={next ? `/register?next=${encodeURIComponent(next)}` : '/register'}
            className="font-semibold text-brand-ink underline underline-offset-2 hover:no-underline"
          >
            {t('auth.login.registerLink')}
          </Link>
        </>
      }
    >
      <MessageAlert message={formError ?? oauthError} />
      <form
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-[18px]"
      >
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
          autoComplete="current-password"
          maxLength={LIMITS.passwordMax}
          error={errors.password}
          {...register('password')}
        />
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          {t('auth.login.submit')}
        </Button>
      </form>
      <AlternativeSignIn next={next} onError={setFormError} />
    </AuthLayout>
  );
}
