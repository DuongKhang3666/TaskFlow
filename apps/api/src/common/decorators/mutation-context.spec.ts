import type { AppRequest } from '../http/request-context';
import { mutationContextFromRequest } from './mutation-context';

function request(
  headers: Record<string, string>,
  user?: { id: string; email: string },
): AppRequest {
  return {
    requestId: 'r1',
    user,
    header: (name: string) => headers[name.toLowerCase()],
  } as unknown as AppRequest;
}

describe('mutationContextFromRequest', () => {
  const user = { id: 'u1', email: 'a@b.co' };

  it('reads a valid client mutation id', () => {
    const id = '3f1c2b9e-8a4d-4c6e-9b1a-2d3e4f5a6b7c';
    expect(mutationContextFromRequest(request({ 'x-client-mutation-id': id }, user))).toEqual({
      actorId: 'u1',
      clientMutationId: id,
      requestId: 'r1',
    });
  });

  it('ignores an invalid client mutation id', () => {
    expect(
      mutationContextFromRequest(request({ 'x-client-mutation-id': 'x' }, user)).clientMutationId,
    ).toBeNull();
  });

  it('requires an authenticated user', () => {
    expect(() => mutationContextFromRequest(request({}))).toThrow('Authentication required');
  });
});
