import test from 'node:test';
import assert from 'node:assert/strict';
import { migrationStatements } from './migrations';

test('migration statements keep trigger bodies whole', () => {
  const sql = `-- header comment
CREATE TABLE a (id INTEGER);
-- the trigger below
CREATE TRIGGER a_touch AFTER INSERT ON a BEGIN
 UPDATE a SET id=id WHERE id=NEW.id;
 UPDATE a SET id=id WHERE id=0;
END;
INSERT INTO a(id) VALUES(1);
`;
  const statements = migrationStatements(sql).map(statement => statement.trim());
  assert.equal(statements.length, 3);
  assert.match(statements[0]!, /CREATE TABLE a/);
  assert.match(statements[1]!, /^-- the trigger below\nCREATE TRIGGER a_touch[\s\S]*WHERE id=0;\nEND$/);
  assert.match(statements[2]!, /^INSERT INTO a/);
});

test('an unterminated trigger is rejected', () => {
  assert.throws(() => migrationStatements('CREATE TRIGGER t AFTER INSERT ON a BEGIN UPDATE a SET id=1;'), /Unterminated trigger/);
});
