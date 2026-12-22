import type { BoardMemberDto } from '@taskflow/shared';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMentionForm } from './use-mention-form';

const member = (userId: string, name: string): BoardMemberDto => ({
  userId,
  name,
  avatarUrl: null,
  role: 'MEMBER',
});
const me = member('me', 'An');
const chi1 = member('chi-1', 'Chi Le');
const chi2 = member('chi-2', 'Chi Le');
const pickOf = ({ userId, name }: BoardMemberDto) => ({ id: userId, name });

type Form = ReturnType<typeof useMentionForm>;
let root: Root;
let form: Form;

function Probe({ members }: { members: readonly BoardMemberDto[] }) {
  const value = useMentionForm(members, 'me');
  return <span ref={() => void (form = value)} />;
}

const render = (members: readonly BoardMemberDto[]) =>
  act(() => root.render(<Probe members={members} />));
const sent = (body: string) => form.toDraft(body).mentions.map((user) => user.id);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
  render([me, chi1, chi2]);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('useMentionForm with two members of the same name', () => {
  it('a pick of the comment sent before does not decide about the next one', () => {
    form.onPick(pickOf(chi1));
    expect(sent('@Chi Le xem')).toEqual(['chi-1']);
    form.takePicks();
    form.onPick(pickOf(chi2));
    expect(sent('@Chi Le xem')).toEqual(['chi-2']);
    form.takePicks();
    expect(sent('@Chi Le xem')).toEqual([]); // typed by hand: nobody can tell who is meant
  });

  it('pick, delete, pick the other: only the other one', () => {
    form.onPick(pickOf(chi1));
    form.onPick(pickOf(chi2));
    expect(sent('@Chi Le')).toEqual(['chi-2']);
  });

  it('a text handed back by the server keeps its picks', () => {
    form.onPick(pickOf(chi1));
    const picks = form.takePicks();
    form.restorePicks(picks);
    expect(sent('@Chi Le')).toEqual(['chi-1']);
  });
});

describe('useMentionForm and yourself', () => {
  it('neither offers nor sends you', () => {
    expect(form.candidates.map((user) => user.userId)).toEqual(['chi-1', 'chi-2']);
    expect(sent('@An')).toEqual([]);
  });

  it('a hand-typed name you share with someone does not notify them', () => {
    render([me, member('an-2', 'An')]);
    expect(sent('@An')).toEqual([]);
    form.onPick({ id: 'an-2', name: 'An' });
    expect(sent('@An')).toEqual(['an-2']);
  });
});
