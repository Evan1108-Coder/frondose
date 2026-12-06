import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandCatalog, runFrondoseCli } from '../scripts/frondose.mjs';

const samples = {
  '--port':['4174','65535'], '--limit':['1','200'], '--offset':['0','1','9007199254740991'],
  '--version':['1','9007199254740991'], '--revision':['0','9007199254740991'],
  '--workspace':['fixture'], '--id':['record-01'], '--area':['area-01'], '--project':['project-01'],
  '--automation':['schedule-01'], '--item-id':['step-01'], '--request-id':['retry-01'],
  '--before-id':['record-02'], '--item':['todo:record-01','route:record-01'],
  '--before':['todo:record-02','route:record-02'],
  '--expect-updated-at':['2026-12-06T00:00:00.000Z'], '--expect-revision':['f'.repeat(64)],
  '--key':['appearance.theme'], '--value':['dark'], '--search':['fjord notes','Ångström'],
  '--title':['A title','Ångström'], '--name':['A name'], '--content':['First paragraph\nSecond paragraph'],
  '--description':['A description'], '--goal':['A release goal'], '--lead':['A lead'], '--text':['One item'],
  '--path':['notes.md','notes/with spaces.md'], '--expect-binding':['binding-01'],
  '--expect-file-version':['b'.repeat(64)], '--query':['notes','Ångström'],
  '--date':['2026-12-12','2028-02-29'], '--start-date':['2026-12-01'],
  '--target-date':['2026-12-12'], '--due-date':['2026-12-12'], '--deadline':['2026-12-12'],
};
const variants = option => option.values || (option.name.startsWith('--clear-')
  || ['--json','--dry-run','--apply','--archived'].includes(option.name) ? [true] : samples[option.name]);
const argv = options => [...options].flatMap(([flag, value]) => value === true ? [flag] : [flag,value]);

for (const command of commandCatalog()) test(`advertised option variations: ${command.name}`, async () => {
  const prefix = command.name.split(' ');
  const required = new Map(command.options.filter(option=>option.required).map(option=>[option.name,variants(option)?.[0]]));
  const base = new Map(required);
  if (command.writes) base.set('--dry-run',true);
  if (command.name === 'document create') base.set('--area','area-01');
  if (command.name === 'todo move') base.set('--status','in-progress');
  if (command.name === 'todo update') base.set('--title','To Do edit');
  if (command.name === 'todo checklist-set') base.set('--text','Checklist edit');
  if (command.name === 'settings set') base.set('--value','dark');
  if (command.writes && prefix[0]==='file') base.set('--content','Fixture text');
  if (command.options.some(item=>item.name==='--expect-updated-at') && !/ (archive|restore)$/.test(command.name)) {
    const edit = ['workspace','area','project'].includes(prefix[0]) ? '--name' : '--title';
    base.set(edit, samples[edit][0]);
  }
  for (const option of command.options) {
    const values = variants(option);
    assert.ok(values?.length, `Add a fixture for ${command.name} ${option.name}`);
    for (const value of values) {
      const args = new Map(base).set(option.name,value);
      if (option.name === '--apply') args.delete('--dry-run');
      if (command.name === 'document create' && args.has('--project')) args.delete('--area');
      if (option.name === '--order') args.set('--sort','title');
      if (option.name === '--boolean') { args.delete('--value'); args.set('--key','appearance.reduceMotion'); }
      if (prefix[0]==='file' && option.name==='--clear-content') args.delete('--content');
      if (command.name === 'plan move' && option.name === '--date') args.set('--lane','tomorrow');
      if (command.name === 'plan move' && args.get('--lane') === 'tomorrow' && !args.has('--date')) args.set('--date','2026-12-12');
      let hits = 0;
      const runner = () => runFrondoseCli([...prefix,...argv(args)], { fetcher: (url, request) => {
        hits++;
        assert.equal(url.href,`http://127.0.0.1:${args.get('--port') || '4174'}/api/health`);
        assert.equal(request.method,'GET');
        return Response.json({error:{code:'fixture_boundary',message:'Validation reached the loopback health check.'}},{status:418});
      }});
      if (args.has('--dry-run')) {
        assert.equal((await runner()).validated_by_host,false);
        assert.equal(hits,0);
      } else {
        await assert.rejects(runner,{code:'fixture_boundary'});
        assert.equal(hits,1);
      }
    }
  }
  const rejectNetwork = {fetcher:()=>assert.fail('invalid arguments made a network request')};
  await assert.rejects(runFrondoseCli([...prefix,...argv(base),'--port','0'],rejectNetwork),/port/);
  await assert.rejects(runFrondoseCli([...prefix,...argv(base),'--not-a-real-flag'],rejectNetwork),/Unknown option/);
  if (command.writes) await assert.rejects(runFrondoseCli([...prefix,...argv(base),'--apply'],rejectNetwork),/either --apply or --dry-run/);
});
