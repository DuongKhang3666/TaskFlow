import { LIMITS, type UpdateMeInput, updateMeSchema } from '@taskflow/shared';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { Page, PageTitle, SettingsSection } from '../../components/ui/Page';
import { Switch } from '../../components/ui/Switch';
import { ThemeSwitcher } from '../../components/ui/ThemeSwitcher';
import { useToast } from '../../components/ui/Toaster';
import { useT } from '../../i18n/I18nProvider';
import { useAppConfig } from '../../lib/app-config';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { useDocumentTitle } from '../../lib/use-document-title';
import { useCurrentUser } from './AuthProvider';
import { useUpdateMe } from './use-update-me';

const FIELDS = ['name'] as const;

/** `/account` (US-UI-03): display name, theme, language, e-mail notifications, sign-in method. */
export function AccountPage() {
  const t = useT();
  const user = useCurrentUser();
  const { config } = useAppConfig();
  useDocumentTitle(t('account.title'));

  const method = !user.googleLinked
    ? 'account.methods.password'
    : user.hasPassword
      ? 'account.methods.both'
      : 'account.methods.google';

  return (
    <Page>
      <PageTitle>{t('account.title')}</PageTitle>
      <div>
        <SettingsSection
          id="profile-heading"
          title={t('account.profile')}
          description={t('account.profileHint')}
        >
          <NameForm />
        </SettingsSection>
        <SettingsSection
          id="display-heading"
          title={t('account.display')}
          description={t('account.displayHint')}
        >
          <div className="flex flex-col gap-5">
            <div>
              <h3 className="text-sm font-semibold text-ink">{t('common.theme')}</h3>
              <ThemeSwitcher />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">{t('common.language')}</h3>
              <LanguageSwitcher />
            </div>
          </div>
        </SettingsSection>
        {config?.mailEnabled ? (
          <SettingsSection id="email-heading" title={t('account.notifications')}>
            <EmailSwitch />
          </SettingsSection>
        ) : null}
        <SettingsSection id="signin-heading" title={t('account.signIn')}>
          <dl className="flex flex-col gap-4 text-[15px]">
            <div>
              <dt className="text-sm font-semibold text-ink">{t('account.email')}</dt>
              <dd className="mt-0.5 break-all text-muted">{user.email}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-ink">{t('account.method')}</dt>
              <dd className="mt-0.5 text-muted">{t(method)}</dd>
            </div>
          </dl>
        </SettingsSection>
      </div>
    </Page>
  );
}

function NameForm() {
  const t = useT();
  const toast = useToast();
  const user = useCurrentUser();
  const update = useUpdateMe();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.input<typeof updateMeSchema>, unknown, UpdateMeInput>({
    resolver: zodFormResolver(updateMeSchema),
    defaultValues: { name: user.name },
  });

  // Follow a rename made in another tab unless the user is typing.
  useEffect(() => {
    if (!isDirty) {
      reset({ name: user.name });
    }
  }, [isDirty, reset, user.name]);

  const onSubmit = handleSubmit(async ({ name }) => {
    try {
      const saved = await update.mutateAsync({ name });
      reset({ name: saved.name });
      toast.success('account.nameSaved');
    } catch (error) {
      applyApiErrorOrToast(error, setError, { fields: FIELDS }, toast);
    }
  });

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex items-start gap-5">
      <Avatar name={user.name} src={user.avatarUrl} size="lg" className="mt-3" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-5">
        <div className="w-full">
          <Input
            label={t('account.nameLabel')}
            autoComplete="name"
            maxLength={LIMITS.userName}
            error={errors.name}
            {...register('name')}
          />
        </div>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function EmailSwitch() {
  const t = useT();
  const toast = useToast();
  const user = useCurrentUser();
  const update = useUpdateMe();
  // Optimistic: show the requested value while saving; an error falls back to the account's value.
  const checked =
    (update.isPending ? update.variables.emailNotifications : undefined) ?? user.emailNotifications;
  return (
    <Switch
      label={t('account.emailSwitch')}
      hint={t('account.emailSwitchHint')}
      checked={checked}
      onChange={(emailNotifications) =>
        update.mutate({ emailNotifications }, { onError: (error) => toast.apiError(error) })
      }
    />
  );
}
