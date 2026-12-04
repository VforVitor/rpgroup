import { describe, expect, it } from 'vitest';
import { findViolations, parseNameStatus } from './check-migrations.ts';

const DIR = 'supabase/migrations';
const MAIN = [`${DIR}/20261204120000_create_private_schema.sql`, `${DIR}/20261204121300_create_sessions.sql`];

describe('parseNameStatus', () => {
  it('lê adições, alterações e renomeações', () => {
    const output = [`A\t${DIR}/b.sql`, `M\t${DIR}/a.sql`, `R100\t${DIR}/old.sql\t${DIR}/new.sql`, ''].join('\n');
    expect(parseNameStatus(output)).toEqual([
      { status: 'A', path: `${DIR}/b.sql` },
      { status: 'M', path: `${DIR}/a.sql` },
      { status: 'R100', path: `${DIR}/new.sql`, oldPath: `${DIR}/old.sql` },
    ]);
  });
});

describe('findViolations', () => {
  it('aceita migrações novas, depois da última da main', () => {
    const changes = [{ status: 'A', path: `${DIR}/20261205090000_create_characters.sql` }];
    expect(findViolations(changes, MAIN)).toEqual([]);
  });

  it('aceita qualquer migração nova quando a main ainda não tem nenhuma', () => {
    expect(findViolations([{ status: 'A', path: `${DIR}/20261204120000_create_private_schema.sql` }], [])).toEqual([]);
  });

  it.each([
    ['alterada', 'M'],
    ['removida', 'D'],
    ['com o tipo trocado', 'T'],
  ])('recusa uma migração da main %s', (_label, status) => {
    const changes = [{ status, path: `${DIR}/20261204120000_create_private_schema.sql` }];
    expect(findViolations(changes, MAIN)).toEqual([expect.stringContaining('20261204120000_create_private_schema.sql')]);
  });

  it('recusa renomear uma migração da main', () => {
    const changes = [
      {
        status: 'R100',
        path: `${DIR}/20261206000000_create_private_schema.sql`,
        oldPath: `${DIR}/20261204120000_create_private_schema.sql`,
      },
    ];
    expect(findViolations(changes, MAIN)).toEqual([expect.stringContaining('20261204120000_create_private_schema.sql')]);
  });

  it('recusa uma migração nova com timestamp anterior ao da main', () => {
    const changes = [{ status: 'A', path: `${DIR}/20261204121000_add_something.sql` }];
    expect(findViolations(changes, MAIN)).toEqual([expect.stringContaining('fora de ordem')]);
  });

  it.each(['create_things.sql', '2026120412_short.sql', '20261205090000_CamelCase.sql', '20261205090000_x.txt'])(
    'recusa o nome fora do padrão %s',
    (name) => {
      expect(findViolations([{ status: 'A', path: `${DIR}/${name}` }], MAIN)).toEqual([
        expect.stringContaining('fora do padrão'),
      ]);
    },
  );
});
