import { Modal } from '../../components/ui/Modal';
import { useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

interface Shortcut {
  /** Key caps; a group of alternatives is one entry per key. */
  keys: readonly string[];
  /** Keys pressed together ("Ctrl" + "Enter") instead of one or the other. */
  together?: boolean;
  description: MessageKey;
}

const GROUPS: ReadonlyArray<{ title: MessageKey; shortcuts: readonly Shortcut[] }> = [
  {
    title: 'shortcuts.board',
    shortcuts: [
      { keys: ['/'], description: 'shortcuts.filter' },
      { keys: ['n'], description: 'shortcuts.addCard' },
      { keys: ['?'], description: 'shortcuts.help' },
      { keys: ['Esc'], description: 'shortcuts.close' },
    ],
  },
  {
    title: 'shortcuts.drag',
    shortcuts: [
      { keys: ['Space', 'Enter'], description: 'shortcuts.dragPick' },
      { keys: ['←', '↑', '↓', '→'], description: 'shortcuts.dragMove' },
      { keys: ['Esc'], description: 'shortcuts.dragCancel' },
    ],
  },
  {
    title: 'shortcuts.writing',
    shortcuts: [
      { keys: ['Ctrl', 'Enter'], together: true, description: 'shortcuts.send' },
      { keys: ['@'], description: 'shortcuts.mention' },
    ],
  },
];

const PLUS = '+';

/** Keyboard help (US-UI-03), opened with `?` or from the board menu. */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Modal open={open} onClose={onClose} title={t('shortcuts.title')} size="md">
      <div className="flex flex-col gap-6 pb-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1 text-[15px] font-semibold text-ink">{t(group.title)}</h3>
            <dl>
              {group.shortcuts.map(({ keys, together, description }) => (
                <div
                  key={description}
                  className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-0"
                >
                  <dt className="text-[15px] text-muted">{t(description)}</dt>
                  <dd className="flex shrink-0 items-center gap-1">
                    {keys.map((key, index) => (
                      <span key={key} className="inline-flex items-center gap-1">
                        {together && index > 0 ? (
                          <span className="text-sm text-muted">{PLUS}</span>
                        ) : null}
                        <kbd className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-line-strong bg-sunken px-1.5 font-sans text-sm font-semibold text-ink">
                          {key}
                        </kbd>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
