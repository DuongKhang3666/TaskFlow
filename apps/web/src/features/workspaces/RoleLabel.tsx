import type { Role } from '@taskflow/shared';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

export const ROLE_LABEL_KEYS = {
  OWNER: 'member.roles.OWNER',
  ADMIN: 'member.roles.ADMIN',
  MEMBER: 'member.roles.MEMBER',
} as const satisfies Record<Role, MessageKey>;

export function RoleLabel({ role }: { role: Role }) {
  const t = useT();
  return <span className="whitespace-nowrap">{t(ROLE_LABEL_KEYS[role])}</span>;
}
