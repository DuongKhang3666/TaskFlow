import type { vi } from './locales/vi';

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

/** Shape every locale must match (inferred from `vi`). */
export type Messages = Widen<typeof vi>;

type Join<K extends string, P extends string> = `${K}.${P}`;
type Leaves<T> = {
  [K in keyof T & string]: T[K] extends string ? K : Join<K, Leaves<T[K]>>;
}[keyof T & string];

/** Every dotted key, e.g. `placeholder.pages.board`. */
export type MessageKey = Leaves<Messages>;

/** Values interpolated into `{name}` placeholders. */
export type MessageParams = Record<string, string | number>;
