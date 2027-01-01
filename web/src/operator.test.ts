import server from '../../backend/cmd/scouting/main.go?raw';
import { expect, test } from 'vitest';
import { keeps } from './operator';

test('the privacy policy promises the times that the server keeps', () => {
  const setting = (name: string) => Number(server.match(new RegExp(`number\\("${name}", (\\d+)\\)`))?.[1]);
  expect(keeps).toEqual({
    guardianWait: setting('GUARDIAN_WAIT_DAYS'),
    held: setting('HELD_APPROVAL_DAYS'),
    declined: setting('KEEP_DECLINED_DAYS'),
    ended: setting('KEEP_ENDED_DAYS'),
    links: setting('KEEP_LINKS_DAYS'),
  });
});
