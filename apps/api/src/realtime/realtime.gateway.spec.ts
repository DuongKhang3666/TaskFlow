import { splitAckArgs } from './realtime.gateway';

describe('splitAckArgs', () => {
  const ack = jest.fn();
  const payload = { boardId: 'b1' };

  it('takes the payload and the trailing callback', () => {
    expect(splitAckArgs([payload, ack])).toEqual({ payload, ack });
  });

  it('treats a lone callback as the ack with a missing payload', () => {
    expect(splitAckArgs([ack])).toEqual({ payload: undefined, ack });
  });

  it('uses the last argument as the ack when extra arguments are sent', () => {
    expect(splitAckArgs([payload, 'extra', ack])).toEqual({ payload, ack });
  });

  it('has no ack when the client sent no callback', () => {
    expect(splitAckArgs([payload])).toEqual({ payload });
    expect(splitAckArgs([])).toEqual({ payload: undefined });
  });
});
