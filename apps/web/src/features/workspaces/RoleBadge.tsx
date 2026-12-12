import type { Role } from '@taskflow/shared';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

export const ROLE_LABEL_KEYS = {
  OWNER: 'member.roles.OWNER',
  ADMIN: 'member.roles.ADMIN',
  MEMBER: 'member.roles.MEMBER',
} as const satisfies Record<Role, MessageKey>;

const ROLE_TONES: Record<Role, BadgeTone> = { OWNER: 'purple', ADMIN: 'blue', MEMBER: 'neutral' };

export function RoleBadge({ role }: { role: Role }) {
  const t = useT();
  return <Badge tone={ROLE_TONES[role]}>{t(ROLE_LABEL_KEYS[role])}</Badge>;
}
