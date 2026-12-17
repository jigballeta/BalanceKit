const {test}=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const sim=require('../scenario')
const before=require('../examples/harbor.json')
const after=require('../examples/harbor-fixed.json')
test('candidate cannot suppress original tests',()=>{
  const misleading=structuredClone(before)
  misleading.checks=[{metric:'completion',min:0}]
  assert.equal(sim.run(misleading).pass,true)
  const diff=sim.compare(after,misleading)
  assert.equal(diff.regressions.length,2)
  assert.equal(diff.pass,false)
  assert.equal(diff.candidate.pass,false)
  assert.equal(sim.compare(before,before).pass,true)
  assert.equal(sim.compare(before,before).candidate.pass,false)
  assert.deepEqual(sim.optimize(before,{node:'ferry',field:'cost',min:600,max:1150,steps:12}).config,after)
})
test('reject unmatched player counts, seeds or removed nodes',()=>{
  assert.throws(()=>sim.compare(before,{...after,players:1}),/identical/)
  assert.throws(()=>sim.compare(before,{...after,seed:1}),/identical/)
  const removed=structuredClone(after)
  removed.nodes.splice(4,1)
  removed.nodes[3].next=removed.nodes[2].fail='beacon'
  removed.checks=[removed.checks[0]]
  assert.throws(()=>sim.compare(before,removed),/Missing test node/)
})
test('CLI detects introduced failures in both directions',()=>{
  const invoke=(...args)=>spawnSync(process.execPath,['cli.js','compare',...args],{cwd:require('node:path').join(__dirname,'..'),encoding:'utf8'})
  const a='examples/harbor.json',b='examples/harbor-fixed.json'
  assert.equal(invoke(a,b).status,0)
  assert.equal(invoke(b,a).status,1)
  assert.equal(invoke(b).status,2)
})

test('CLI compare summarizes only new failures and keeps JSON available',t=>{
  const root=path.join(__dirname,'..')
  const invoke=(...args)=>spawnSync(process.execPath,['cli.js',...args],{cwd:root,encoding:'utf8'})
  const a='examples/harbor.json',b='examples/harbor-fixed.json'
  for(const [baseline,candidate] of [[a,b],[a,a]]){
    const same=invoke('compare',baseline,candidate)
    assert.equal(same.status,0,same.stderr)
    assert.equal(same.stdout.trim(),'No balance regressions.')
  }

  const failing=invoke('compare',b,a)
  const check=invoke('check',a)
  assert.equal(failing.status,1,failing.stderr)
  assert.equal(failing.stdout.trim(),'2 balance regressions:\n'+check.stdout.trim())

  for(const [baseline,candidate,expected,status] of [[a,b,sim.compare(before,after),0],[b,a,sim.compare(after,before),1]]){
    const report=invoke('compare',baseline,candidate,'--json')
    assert.equal(report.status,status,report.stderr)
    assert.deepEqual(JSON.parse(report.stdout),expected)
  }

  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'balancekit-compare-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const baseline=structuredClone(after)
  baseline.checks.find(c=>c.metric==='p90'&&!c.node).max=1
  const baselineFile=path.join(tmp,'baseline.json')
  fs.writeFileSync(baselineFile,JSON.stringify(baseline))
  const mixed=invoke('compare',baselineFile,a)
  assert.equal(mixed.status,1,mixed.stderr)
  assert.equal(mixed.stdout.trim(),'1 balance regression:\n'+check.stdout.split('\n')[0])
})
