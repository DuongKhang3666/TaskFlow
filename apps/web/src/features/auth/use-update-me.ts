import type { UpdateMeInput, UserDto } from '@taskflow/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api-client';
import { patchSessionUser } from '../../lib/auth-session';

/** `PATCH /users/me`. The session holds the user, so the header follows at once (every tab). */
export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateMeInput) => api.patch<UserDto>('/users/me', input),
    onSuccess: (user, input) => {
      patchSessionUser(user);
      if (input.name !== undefined) {
        // Member lists and boards embed my name: read them again the next time they are shown.
        for (const scope of ['workspace', 'board', 'card']) {
          void queryClient.invalidateQueries({ queryKey: [scope], refetchType: 'none' });
        }
      }
    },
  });
}
