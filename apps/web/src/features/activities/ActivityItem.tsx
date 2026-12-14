import type { ActivityDto } from '@taskflow/shared';
import { Fragment, memo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { ActivityIcon } from '../boards/icons';
import { useNow } from '../boards/now-context';
import { LabelChip } from '../cards/LabelChip';
import { type ActivityParam, describeActivity, splitTemplate } from './activity-text';

export interface ActivityItemProps {
  activity: ActivityDto;
  /** Where the card name links to (the card still exists and is not the one already open). */
  cardLink: string | null;
}

function isParam(
  name: string,
  params: Partial<Record<ActivityParam, string>>,
): name is ActivityParam {
  return name in params;
}

/**
 * One line of an activity feed (US-ACT-01 AC1/AC5): actor avatar, the sentence built from
 * `type + data` in the current language with the names emphasized (React text, never HTML), and
 * the relative time ("2 minutes ago") on the board clock, with the exact time as its title.
 */
export const ActivityItem = memo(function ActivityItem({ activity, cardLink }: ActivityItemProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const description = describeActivity(activity, t, format);
  const { params, labelColor } = description;

  const renderParam = (name: ActivityParam, value: string): ReactNode => {
    if (name === 'count') {
      return value;
    }
    if (name === 'actor') {
      return <span className="font-semibold text-slate-900">{value}</span>;
    }
    if (name === 'card' && cardLink !== null) {
      return (
        <Link
          to={cardLink}
          className="font-medium break-words text-slate-900 underline decoration-slate-400 underline-offset-2 hover:decoration-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {value}
        </Link>
      );
    }
    if (name === 'label' && labelColor !== null) {
      const labelName = activity.data.labelName;
      return (
        <LabelChip
          label={{ name: typeof labelName === 'string' ? labelName : '', color: labelColor }}
          size="md"
          className="mx-0.5 min-h-5 align-middle"
        />
      );
    }
    return <em className="font-medium break-words text-slate-900 not-italic">{value}</em>;
  };

  return (
    <li className="flex gap-3">
      {activity.actor ? (
        <Avatar name={activity.actor.name} src={activity.actor.avatarUrl} size="sm" />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
          <ActivityIcon />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm break-words text-slate-700">
          {splitTemplate(t(description.key)).map((part, index) => (
            <Fragment key={index}>
              {part.kind === 'text'
                ? part.value
                : isParam(part.name, params)
                  ? renderParam(part.name, params[part.name] ?? '')
                  : null}
            </Fragment>
          ))}
        </p>
        <time
          dateTime={activity.createdAt}
          title={format.dateTime(activity.createdAt)}
          className="text-xs text-slate-600"
        >
          {format.relativeTime(activity.createdAt, now)}
        </time>
      </div>
    </li>
  );
});
