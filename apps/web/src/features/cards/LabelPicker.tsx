import type { LabelColor, LabelDto } from '@taskflow/shared';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useT } from '../../i18n/I18nProvider';
import { createMutationId } from '../../lib/mutation-registry';
import { PencilIcon, PlusIcon } from '../boards/icons';
import type { BoardPermissions } from '../boards/types';
import { LabelChip } from './LabelChip';
import { LabelEditor } from './LabelEditor';
import { useCreateLabel, useDeleteLabel, useUpdateLabel } from './use-label-mutations';

type View = { kind: 'list' } | { kind: 'create' } | { kind: 'edit'; labelId: string };

const LIST: View = { kind: 'list' };

/**
 * Labels of the card (US-CARD-04): toggle board labels on the card, create / edit labels
 * (`label:write`, everyone) and delete them (`label:delete`, OWNER/ADMIN only, with a
 * confirmation; the label leaves every card of the board).
 */
export function LabelPicker({
  boardId,
  labels,
  labelIds,
  permissions,
  onToggle,
}: {
  boardId: string;
  labels: readonly LabelDto[];
  labelIds: readonly string[];
  permissions: BoardPermissions;
  onToggle: (labelId: string, attached: boolean) => void;
}) {
  const t = useT();
  const [view, setView] = useState<View>(LIST);
  const [deleting, setDeleting] = useState<LabelDto | null>(null);
  const createLabel = useCreateLabel(boardId);
  const { mutate: updateLabel } = useUpdateLabel(boardId);
  const { mutate: deleteLabel } = useDeleteLabel(boardId);

  const editing = view.kind === 'edit' ? labels.find((label) => label.id === view.labelId) : null;

  const onCreate = (values: { name: string; color: LabelColor }) => {
    createLabel.mutate(
      { input: values },
      {
        onSuccess: (label) => {
          setView(LIST);
          // Created from a card: put it on that card right away.
          if (permissions.canWriteCard) {
            onToggle(label.id, true);
          }
        },
      },
    );
  };

  const onUpdate = (label: LabelDto, values: { name: string; color: LabelColor }) => {
    const input = {
      ...(values.name !== label.name ? { name: values.name } : {}),
      ...(values.color !== label.color ? { color: values.color } : {}),
    };
    if (input.name !== undefined || input.color !== undefined) {
      updateLabel({ mutationId: createMutationId(), labelId: label.id, input });
    }
    setView(LIST);
  };

  if (view.kind === 'create') {
    return (
      <LabelEditor
        busy={createLabel.isPending}
        onSubmit={onCreate}
        onCancel={() => setView(LIST)}
      />
    );
  }
  if (editing) {
    return (
      <>
        <LabelEditor
          key={editing.id}
          label={editing}
          onSubmit={(values) => onUpdate(editing, values)}
          onCancel={() => setView(LIST)}
          onDelete={permissions.canDeleteLabel ? () => setDeleting(editing) : undefined}
        />
        <ConfirmDialog
          open={deleting !== null}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            if (deleting) {
              deleteLabel({ mutationId: createMutationId(), labelId: deleting.id });
            }
            setDeleting(null);
            setView(LIST);
          }}
          title={
            deleting && deleting.name !== ''
              ? t('label.deleteTitle', { name: deleting.name })
              : t('label.deleteTitleUnnamed')
          }
          message={t('label.deleteMessage')}
          confirmLabel={t('label.deleteConfirm')}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {labels.length === 0 ? (
        <p className="text-sm text-slate-600">{t('label.emptyBoard')}</p>
      ) : (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {labels.map((label) => {
            const name = label.name === '' ? t(`label.colors.${label.color}`) : label.name;
            return (
              <li key={label.id} className="flex items-center gap-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-slate-100 has-[:disabled]:cursor-not-allowed">
                  <input
                    type="checkbox"
                    checked={labelIds.includes(label.id)}
                    disabled={!permissions.canWriteCard}
                    onChange={(event) => onToggle(label.id, event.target.checked)}
                    className="size-4 shrink-0 accent-blue-600"
                  />
                  <LabelChip label={label} size="md" className="flex-1" />
                </label>
                {permissions.canWriteLabel ? (
                  <button
                    type="button"
                    onClick={() => setView({ kind: 'edit', labelId: label.id })}
                    aria-label={t('label.edit', { name })}
                    title={t('label.edit', { name })}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                  >
                    <PencilIcon width={14} height={14} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {permissions.canWriteLabel ? (
        <Button variant="secondary" size="sm" onClick={() => setView({ kind: 'create' })}>
          <PlusIcon width={14} height={14} />
          {t('label.createTitle')}
        </Button>
      ) : null}
    </div>
  );
}
