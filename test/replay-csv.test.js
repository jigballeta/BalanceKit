const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const bk=require('../core')
const root=path.resolve(__dirname,'..')
const src=fs.readFileSync(path.join(root,'app.js'),'utf8')
const functions=['selectedReplay','replayCsv','downloadReplay'].map(name=>{
  const fn=src.match(new RegExp('^function '+name+'\\([\\s\\S]*?^}','m'))
  assert.ok(fn,name)
  return fn[0]
}).join('\n')
function setup(config,value){
  const player={value}
  const link={click(){this.clicked=true}}
  let blob,revoked
  const current={config:bk.config(config)}
  const api=vm.runInNewContext(functions+'\n({selectedReplay,replayCsv,downloadReplay})',{
    bk,current,$:()=>player,Blob,
    document:{createElement:tag=>{assert.equal(tag,'a');return link}},
    URL:{createObjectURL:b=>{blob=b;return 'blob:replay'},revokeObjectURL:url=>{revoked=url}},
    setTimeout:fn=>fn()
  })
  return {api,player,link,current,blob:()=>blob,revoked:()=>revoked}
}
test('replay CSV preserves every numeric event and exact elapsed total',()=>{
  for(const config of [{},{players:47,seed:19,stages:5,wall:3}]){
    for(const id of [1,47]){
      const {api,current}=setup(config,id)
      const events=bk.inspect(current.config,id)
      const csv=api.replayCsv(events)
      const [header,...rows]=csv.trimEnd().split('\r\n')
      assert.equal(header,'Level,Cost,Coins/s,Wait (seconds),Elapsed (seconds)')
      const numbers=rows.map(row=>row.split(',').map(Number))
      assert.deepEqual(numbers,events.map(e=>[e.level,e.cost,e.rate,e.wait,e.elapsed]))
      assert.equal(numbers.reduce((total,row)=>total+row[3],0),events.at(-1).elapsed)
      assert.equal(numbers.at(-1)[4],events.at(-1).elapsed)
    }
  }
})
test('download uses the currently selected, clamped player and releases the URL',async()=>{
  const s=setup({players:47},1)
  for(const [input,expected] of [['12',12],['999',47],['0',1],['3.7',3],['',1]]){
    s.player.value=input
    s.api.downloadReplay()
    assert.equal(Number(s.player.value),expected)
    assert.equal(s.link.download,'quarry-player-'+expected+'-replay.csv')
    assert.equal(s.link.clicked,true)
    assert.equal(s.blob().type,'text/csv;charset=utf-8')
    assert.equal(await s.blob().text(),s.api.replayCsv(bk.inspect(s.current.config,expected)))
    assert.equal(s.revoked(),'blob:replay')
  }
})
test('replay export has a labelled native button and click handler',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8')
  assert.match(html,/<button type="button" id="replayCsv">Download player replay CSV<\/button>/)
  assert.ok(src.includes("$('replayCsv').onclick=downloadReplay"))
})

test('scenario CSV preserves the selected route, balances and exact total',()=>{
  const scenario=require('../examples/harbor.json')
  const trace=require('../scenario').inspect(scenario,47)
  const csv=require('../editor').replayCsv(scenario,trace)
  const [header,...rows]=csv.trimEnd().split(/\r?\n/)
  assert.equal(header,'Node,Result,Time (seconds),Elapsed (seconds),Shells,Glass')
  assert.deepEqual(rows.map(row=>row.split(',')),trace.events.map(e=>[
    e.id,e.reason||(e.success?'Complete':'Failed'),String(e.seconds),String(e.elapsed),
    String(e.wallet.Shells),String(e.wallet.Glass)
  ]))
  assert.equal(Number(rows.at(-1).split(',')[3]),trace.elapsed)
})
