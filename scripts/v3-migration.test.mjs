// Standalone V3 upgrade regression. Run: node --test scripts/v3-migration.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const sql = name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
test('V3 migration is repeatable and preserves existing accounts and activity', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    db.exec(sql('0002_pilot_accounts.sql'));
    db.exec(sql('0003_pilot_activity.sql'));
    db.exec("INSERT INTO pilot_accounts(id,label,kind,created_at) VALUES('a','Test customer','customer',1)");
    db.exec("INSERT INTO pilot_activity(id,ts,day,visitor_day,event) VALUES('s',1,'2026-12-28','browser','sort.complete'),('m',1,'2026-12-28','browser','math.complete')");
    db.exec("INSERT INTO pilot_activity(id,ts,day,account_id,event) VALUES('l',1,'2026-12-28','a','account.login')");
    const upgrade = sql('0004_pilot_product_support.sql');
    db.exec(upgrade);
    db.exec("INSERT INTO pilot_feature_activity(event_id,day,event,feature,duration_ms) VALUES('s','2026-12-28','sort.complete','bubble',1000)");
    db.exec("INSERT INTO pilot_support(id,account_id,subject,message,created_at,updated_at) VALUES('t','a','Test','Message',1,1)");
    db.exec(upgrade);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_accounts').get().n,1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pilot_activity WHERE event='sort.complete'").get().n,1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pilot_activity WHERE event='math.complete'").get().n,1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM pilot_activity WHERE event='account.login'").get().n,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_feature_activity').get().n,1);
    assert.equal(db.prepare('SELECT state FROM pilot_support WHERE id=?').get('t').state,'open');
    assert.throws(() => db.exec("INSERT INTO pilot_feature_activity(event_id,day,event,feature) VALUES('s','2026-12-28','sort.complete','bubble')"));
    assert.throws(() => db.exec("INSERT INTO pilot_feature_activity(event_id,day,event,feature) VALUES('missing','2026-12-28','sort.complete','heap')"));
    assert.throws(() => db.exec("INSERT INTO pilot_support(id,account_id,subject,message,created_at,updated_at) VALUES('bad','missing','Test','Message',1,1)"));
    db.exec("DELETE FROM pilot_activity WHERE id='s'");
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_feature_activity').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pilot_support').get().n,1);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  } finally { db.close(); }
});
