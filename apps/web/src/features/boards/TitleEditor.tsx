import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Input, TextArea } from '../../components/ui/Input';
import { cn } from '../../lib/cn';
import { zodFormResolver } from '../../lib/form';

interface TitleValues {
  title: string;
}

/** A `{ title }` schema from `@taskflow/shared` (list / card / board title rules). */
export type TitleSchema = z.ZodType<TitleValues, TitleValues>;

export interface TitleEditorProps {
  initialValue: string;
  /** Accessible label of the field (already translated, visually hidden). */
  label: string;
  schema: TitleSchema;
  maxLength: number;
  /** Called with the trimmed, valid title when it changed. */
  onSubmit: (title: string) => void;
  /** Called when editing ends (saved, unchanged, invalid or cancelled). */
  onDone: () => void;
  multiline?: boolean;
  className?: string;
}

/**
 * Inline title field: Enter or blur saves, Escape cancels. An empty/invalid title simply cancels
 * (the old title stays), so there is no error state to show inside a list header or a card.
 */
export function TitleEditor({
  initialValue,
  label,
  schema,
  maxLength,
  onSubmit,
  onDone,
  multiline = false,
  className,
}: TitleEditorProps) {
  const finished = useRef(false);
  const { register, handleSubmit } = useForm<TitleValues, unknown, TitleValues>({
    resolver: zodFormResolver(schema),
    defaultValues: { title: initialValue },
  });

  const finish = (title?: string) => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    if (title !== undefined && title !== initialValue) {
      onSubmit(title);
    }
    onDone();
  };
  // Built lazily (inside handlers) so the render never hands the `finished` ref to handleSubmit.
  const save = (event?: FormEvent) =>
    handleSubmit(
      (values) => finish(values.title),
      () => finish(),
    )(event);

  const field = register('title');
  const shared = {
    ...field,
    label,
    hideLabel: true,
    maxLength,
    autoFocus: true,
    autoComplete: 'off',
    onFocus: (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
      event.currentTarget.select(),
    onBlur: (event: Parameters<typeof field.onBlur>[0]) => {
      void field.onBlur(event);
      void save();
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // Keep keys away from the drag sensors / dialogs around the field.
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        void save();
      }
    },
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void save(event)}
      className={cn('w-full', className)}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {multiline ? (
        <TextArea {...shared} rows={3} className="resize-none" />
      ) : (
        <Input {...shared} className="h-9" />
      )}
    </form>
  );
}

export interface EditableTitleProps extends Pick<
  TitleEditorProps,
  'label' | 'schema' | 'maxLength' | 'multiline'
> {
  value: string;
  canEdit: boolean;
  onSave: (title: string) => void;
  as?: 'h1' | 'h2' | 'h3';
  /** Tooltip of the read mode button (already translated). */
  hint: string;
  className?: string;
}

/** Title that turns into a `TitleEditor` when clicked (only when the user may edit it). */
export function EditableTitle({
  value,
  canEdit,
  onSave,
  as: Tag = 'h2',
  hint,
  className,
  ...editor
}: EditableTitleProps) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <TitleEditor
        {...editor}
        initialValue={value}
        onSubmit={onSave}
        onDone={() => setEditing(false)}
      />
    );
  }
  return (
    <Tag className={cn('min-w-0 break-words', className)}>
      {canEdit ? (
        <button
          type="button"
          title={hint}
          onClick={() => setEditing(true)}
          className="max-w-full cursor-text rounded px-1 text-left break-words hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {value}
        </button>
      ) : (
        <span className="px-1">{value}</span>
      )}
    </Tag>
  );
}
