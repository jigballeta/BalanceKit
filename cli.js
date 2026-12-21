#!/usr/bin/env node
const argv=process.argv.slice(2)
const json=argv.includes('--json')
const [action,file,...args]=argv.filter(a=>a!=='--json')
try {
  const usage=[
    'Usage: balancekit [--json] <command> [arguments]',
    '',
    'Commands:',
    '  run <config.json>                                Simulate the project and print the result',
    '  check <config.json> [--seeds <count>]            Verify the project checks',
    '                                                   Check 2-200 consecutive seeds with --seeds',
    '  compare <baseline.json> <candidate.json>         Compare two scenarios',
    '  optimize <config.json> <node> <field> <min> <max> <steps>',
    '                                                   Try evenly spaced values for one node field',
    '  inspect <config.json> <player ID>                Show one simulated player in detail',
    '  loot <config.json> <node>                        Show the drop odds for a loot node',
    '  combat <config.json> <node> [builds.json]        Simulate character matchups at a combat node',
    '  find <config.json> [outcome] [profile] [node]    List players that match an outcome',
    '  export <config.json>                             Print the project as a portable export',
    '  mcp                                              Start the MCP server over stdio',
    '  example [name]                                   Print a built-in example, or list them',
    '  --json                                           Print the full JSON report from check, compare or optimize',
    '  --version                                        Print the version',
    '  --help, -h                                       Print this help',
    '',
    'Exit codes:',
    '  0  Success',
    '  1  A check, compare or optimize did not pass',
    '  2  Error: unknown command, bad input or unreadable file',
  ].join('\n')
  if(action==='--help'||action==='-h'){console.log(usage);process.exit(0)}
  if(action==='--version'){console.log(require('./package.json').version);process.exit(0)}
  // MCP Registry clients start the package's default command.
  if(action==='mcp')return require('./mcp')
    const read=path=>{
      let buf
      try{buf=require('node:fs').readFileSync(path)}
      catch(e){
        if(e.code==='ENOENT')throw Error(`Can't find ${path}`)
        throw e
      }
      const isUtf16Le=buf.length>=2&&buf[0]===0xff&&buf[1]===0xfe
      const text=buf.toString(isUtf16Le?'utf16le':'utf8').replace(/^\uFEFF/,'')
      try{return JSON.parse(text)}
      catch(e){
        if(e instanceof SyntaxError)throw Error(`${path}: ${e.message}`)
        throw e
      }
    }
  if(action==='example'){
    const fs=require('node:fs'),path=require('node:path')
    const dir=path.join(__dirname,'examples')
    // Only scenario projects (version 1) are examples; files such as
    // builds.json, quarry.json and tuned.json are not scenarios.
    const names=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).filter(f=>{
      try{return read(path.join(dir,f))?.version===1}catch{return false}
    }).map(f=>f.slice(0,-'.json'.length)).sort()
    if(!file){console.log(names.join('\n'));return}
    if(!names.includes(file))throw Error(`Unknown example "${file}". Available examples: ${names.join(', ')}`)
    console.log(JSON.stringify(read(path.join(dir,file+'.json')),null,2))
    return
  }
  if(!['run','check','compare','optimize','inspect','loot','combat','find','export'].includes(action)||!file)
    throw Error(usage)
  // check reads one file; anything after it other than --seeds <count> would be ignored.
  const extra=action==='check'?(args[0]==='--seeds'?args[2]:args[0]):undefined
  if(extra!==undefined)
    throw Error(`check doesn't expect "${extra}". Check one file at a time. The only options are --json and --seeds <count>.`)
  const input=read(file)
  const bk=input?.version===1?require('./scenario'):require('./core')
  if(action==='check'&&args.includes('--seeds')){
    const count=Number(args[1])
    if(args.length!==2||args[0]!=='--seeds'||!/^\d+$/.test(args[1])||!Number.isInteger(count)||count<2||count>200)
      throw Error('--seeds requires a whole number between 2 and 200')
    // Validate the original project and obtain the actual seed (Quarry has a default).
    const first=bk.run(input)
    const startSeed=first.seed??first.config.seed
    const failedSeeds=[]
    const byCheck=new Map()
    const {failures}=require('./scenario')
    for(let i=0;i<count;i++){
      const seed=(startSeed+i)>>>0
      const report=i===0?first:bk.run({...input,seed})
      if(report.pass)continue
      failedSeeds.push(seed)
      for(const {check,message} of failures(report)){
        // Scenario checks retain their input order. Quarry has one check per level.
        const key=report.checks?report.checks.indexOf(check):check.node
        const {value,pass,...rule}=check
        const distance=value==null?Infinity:Math.max((check.min??0)-value,value-(check.max??Infinity))
        const entry=byCheck.get(key)??{check:rule,count:0,distance:-1}
        entry.count++
        if(distance>entry.distance)Object.assign(entry,{distance,worstValue:value,worstSeed:seed,message})
        byCheck.set(key,entry)
      }
    }
    const summary={startSeed,total:count,passed:count-failedSeeds.length,failedSeeds,pass:!failedSeeds.length}
    if(byCheck.size)summary.failedChecks=Array.from(byCheck.values(),({check,count,worstValue,worstSeed})=>({check,count,worstValue,worstSeed}))
    if(json)console.log(JSON.stringify(summary,null,2))
    else{
      console.log(summary.passed+'/'+count+' seeds passed')
      if(failedSeeds.length)console.log('Failed seeds: '+failedSeeds.join(', '))
      for(const entry of byCheck.values())
        console.log(entry.count+'/'+count+' failed (worst seed '+entry.worstSeed+'): '+entry.message)
    }
    if(!summary.pass)process.exitCode=1
    return
  }
  const [node,field,min,max,steps]=args
  const grid={node,field,min:Number(min),max:Number(max),steps:Number(steps)}
  if(['loot','combat','find','compare'].includes(action)&&!bk.loot)throw Error(action+' requires a scenario project')
  if(action==='compare'&&!node)throw Error('Supply both baseline and candidate scenarios')
  const result=action==='compare'?bk.compare(input,read(node))
    :action==='export'?require('./exchange').encode(input)
    :action==='find'?bk.findPlayers(input,{outcome:node,profile:field,node:min})
    :action==='combat'?bk.combat(input,node,field?read(field):[])
    :action==='loot'?bk.loot(input,node)
    :action==='inspect'?bk.inspect(input,Number(args[0]))
    :action==='optimize'?bk.optimize(input,grid):bk.run(input)
  if(action==='check'&&!json){
    const failures=require('./scenario').failures(result)
    if(result.pass)console.log('All checks passed.')
    else for(const {message} of failures)console.log('FAIL '+message)
  }else if(action==='compare'&&!json){
    const regressions=require('./scenario').failures({checks:result.regressions})
    if(result.pass)console.log('No balance regressions.')
    else{
      console.log(regressions.length+' balance regression'+(regressions.length===1?'':'s')+':')
      for(const {message} of regressions)console.log('FAIL '+message)
    }
  }else if(action==='optimize'&&!json){
    const report=result.report??result.result??result
    const pass=(result.report??result).pass
    const search=result.report!==undefined
    const label=search?node+' '+field:'Surcharge'
    if(pass){
      console.log(label+': '+(search?result.value:result.before+' -> '+result.after))
      console.log('All checks passed.')
    }else{
      console.log(label+': no value passed')
      console.log(search?'Closest value: '+result.value:'Closest surcharge: '+result.after)
      const failed=require('./scenario').failures(report)
      for(const {message} of failed)console.log('FAIL '+message)
      const seeds=result.validation?.failedSeeds
      if(!failed.length&&seeds?.length)console.log(seeds.length+' of '+result.validation.seeds.length+' validation seeds failed.')
    }
  }else console.log(JSON.stringify(result,null,2))
  if(['check','compare','optimize'].includes(action)&&!(result.report??result).pass) process.exitCode=1
} catch(e) { console.error(e.message); process.exitCode=2 }
